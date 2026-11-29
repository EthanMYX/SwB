from __future__ import annotations

import asyncio
import json
import platform
import random
import re
import socket
import sys
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path
from typing import Any

import httpx

from .. import USER_AGENT, __version__
from . import PROTOCOL, REPAIR_CAPABILITIES, REPORTED_PROBLEMS, UPDATE_REQUIRED
from .caps.base import Capability, CapabilityError, CompanionContext, JobContext
from .harness import harness
from .macos_app import UpdateStatus
from .memory import MEMORY_SYNC_EVENT
from .runtime import Runtime, running
from .state import CompanionError, CompanionState, valid_pair

DISCONNECTED = "This device was disconnected."


class Disconnected(Exception):
    pass


class PairAgain(CompanionError):
    pass


class Health:
    def __init__(self, runtime: Runtime) -> None:
        self.runtime = runtime
        self.changed = asyncio.Event()
        self.active: dict[str, set[str]] = {}
        self.failed: set[str] = set()
        self.reported: set[str] = set()
        self.recovered: set[str] = set()

    def seed(self, problems: list[Any]) -> None:
        self.reported = {key for key in problems if isinstance(key, str) and key in REPORTED_PROBLEMS}
        self.changed.set()
        self._show()

    def _show(self) -> None:
        self.runtime.problems(sorted(set(self.active) | (self.reported - self.recovered)))

    def change(self, problem: str, failed: bool, *, source: str = "") -> None:
        if failed:
            sources = self.active.get(problem)
            if sources is not None:
                sources.add(source)
                return
            self.active[problem] = {source}
            if problem not in self.reported:
                self.failed.add(problem)
            self.recovered.discard(problem)
        else:
            if sources := self.active.get(problem):
                sources.discard(source)
                if not sources:
                    del self.active[problem]
            if problem in self.active:
                return
            if problem in self.recovered or (problem not in self.failed and problem not in self.reported):
                return
            self.recovered.add(problem)
        self.changed.set()
        self._show()

    async def sync(self, client: httpx.AsyncClient) -> None:
        while True:
            await self.changed.wait()
            self.changed.clear()
            try:
                for problem in sorted(self.failed):
                    await _post(client, "health", {"problem": problem, "failed": True})
                    self.failed.discard(problem)
                    self.reported.add(problem)
                for problem in sorted(self.recovered & self.reported):
                    if problem not in self.active:
                        await _post(client, "health", {"problem": problem, "failed": False})
                        self.reported.discard(problem)
                        if problem in self.active:
                            self.failed.add(problem)
                        self.recovered.discard(problem)
            except httpx.HTTPError:
                await asyncio.sleep(5)
                self.changed.set()


def _client(url: str, key: str | None = None) -> httpx.AsyncClient:
    headers = {"User-Agent": USER_AGENT}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    return httpx.AsyncClient(
        base_url=url + "/companion/",
        headers=headers,
        timeout=15,
        trust_env=False,
        follow_redirects=False,
    )


def _hello(caps: dict[str, Capability], name: str | None) -> dict[str, Any]:
    return {
        "name": name if name is not None else (socket.gethostname()[:120] or "Companion"),
        "platform": platform.system().lower()[:64] or "unknown",
        "capabilities": [cap.manifest() for cap in caps.values()],
    }


async def pair(
    url: str, code: str, caps: dict[str, Capability], enabled: tuple[str, ...], drop_dir: Path, *, name: str | None = None,
) -> CompanionState:
    try:
        async with _client(url) as client:
            response = await client.post("pair", json={"code": code, **_hello(caps, name)})
        if response.status_code in (400, 401, 403, 404, 410):
            raise CompanionError("Check the SwB URL and pairing code.")
        response.raise_for_status()
        data = response.json()
        companion_id, key = data["companion_id"], data["device_key"]
        if not valid_pair(companion_id, key):
            raise ValueError
    except CompanionError:
        raise
    except (httpx.HTTPError, httpx.InvalidURL, ValueError, TypeError, KeyError, RecursionError):
        raise CompanionError("Check the connection to your SwB server.") from None
    return CompanionState(url, companion_id, key, enabled, str(drop_dir), name=name)


async def _post(client: httpx.AsyncClient, endpoint: str, data: dict[str, Any]) -> httpx.Response:
    response = await client.post(endpoint, json=data)
    if response.status_code == 401:
        raise Disconnected
    response.raise_for_status()
    return response


async def _post_json(
    client: httpx.AsyncClient, endpoint: str, body: dict[str, Any], error: str,
) -> dict[str, Any]:
    try:
        response = await _post(client, endpoint, body)
        data = response.json()
        if isinstance(data, dict):
            return data
    except (httpx.HTTPError, ValueError, TypeError, RecursionError):
        pass
    raise CapabilityError(error)


async def disconnect(state: CompanionState, path: Path) -> None:
    try:
        async with _client(state.url, state.device_key) as client:
            await _post(client, "revoke", {})
    except Disconnected:
        pass
    except httpx.HTTPError:
        raise CompanionError("Check the connection to SwB and try disconnecting again.") from None
    state.clear(path)
    print(DISCONNECTED, flush=True)


async def clear_if_revoked(state: CompanionState, path: Path) -> bool:
    try:
        async with _client(state.url, state.device_key) as client:
            response = await client.get("hello")
        body = response.json() if response.status_code == 401 else None
    except (httpx.HTTPError, ValueError, RecursionError):
        return False
    if not isinstance(body, dict) or body.get("error") != "invalid_token" or not state.clear(path):
        return False
    print(DISCONNECTED, flush=True)
    return True


async def report_update(state: CompanionState, status: UpdateStatus) -> None:
    async with _client(state.url, state.device_key) as client:
        for delay in (0, 30, 120):
            if delay:
                await asyncio.sleep(delay)
            try:
                await _post(client, "update-status", status)
                return
            except Disconnected:
                return
            except httpx.HTTPStatusError as error:
                if error.response.status_code < 500 and error.response.status_code not in (408, 429):
                    break
            except httpx.HTTPError:
                pass
    print("SwB could not send the Companion app update result.", flush=True)


async def _events(response: httpx.Response) -> AsyncIterator[tuple[str, str]]:
    event = ""
    data = []
    async for line in response.aiter_lines():
        if not line:
            if event:
                yield event, "\n".join(data)
            event = ""
            data.clear()
            continue
        field, _, value = line.partition(":")
        if field == "event":
            event = value.removeprefix(" ")
        elif field == "data":
            data.append(value.removeprefix(" "))


def _job(data: str) -> tuple[str, str, str, dict[str, Any]] | None:
    try:
        value = json.loads(data)
        job_id, capability, action, args = (value["job_id"], value["capability"], value["action"], value["args"])
        if (isinstance(job_id, str) and re.fullmatch(r"cj_[0-9a-f]{32}", job_id)
                and isinstance(capability, str) and isinstance(action, str) and isinstance(args, dict)):
            return job_id, capability, action, args
    except (TypeError, ValueError, KeyError, RecursionError):
        pass
    return None


async def _execute(
    client: httpx.AsyncClient, caps: dict[str, Capability], job_id: str, capability: str, action: str, args: dict[str, Any],
    health: Health, defer_result: Callable[[Awaitable[None]], asyncio.Task[None]],
) -> None:
    async def progress(data: dict[str, Any]) -> None:
        try:
            await _post(client, "results", {"job_id": job_id, "progress": data})
        except httpx.HTTPError:
            health.change("progress_post", True)
            if (capability, action) == ("imessage", "watch"):
                raise CapabilityError("SwB could not accept iMessage progress.") from None
        else:
            health.change("progress_post", False)

    async def claim(kind: str, payload: dict[str, Any]) -> dict[str, Any]:
        return await _post_json(client, "claims", {"job_id": job_id, "kind": kind, "payload": payload},
                                "SwB could not accept the device claim.")

    cap = caps.get(capability)
    if cap is None or action not in cap.actions:
        result = {"ok": False, "error": "This capability or action is unavailable."}
    else:
        try:
            context = JobContext(job_id, progress, claim)
            result = {"ok": True, "result": await cap.invoke(action, args, context)}
            json.dumps(result, allow_nan=False)
        except Disconnected:
            raise
        except CapabilityError as error:
            result = {"ok": False, "error": str(error)}
        except Exception:
            result = {"ok": False, "error": "The device action failed."}
    await asyncio.shield(defer_result(_post_result(client, job_id, result, health)))


async def _post_result(client: httpx.AsyncClient, job_id: str, result: dict[str, Any], health: Health) -> None:
    for delay in (0, 0.25, 1, 3, 10):
        if delay:
            await asyncio.sleep(delay)
        try:
            await _post(client, "results", {"job_id": job_id, **result})
        except httpx.HTTPStatusError as error:
            if error.response.status_code < 500 and error.response.status_code not in (408, 429):
                return
        except httpx.HTTPError:
            pass
        else:
            health.change("result_post", False)
            return
    health.change("result_post", True)


async def _run_capability(client: httpx.AsyncClient, companion_id: str, cap: Capability, health: Health | None = None) -> None:
    delay = 1
    loop = asyncio.get_running_loop()

    def report(problem: str, failed: bool) -> None:
        if health is not None:
            health.change(problem, failed, source=cap.id if problem == "capability_loop" else "")

    async def emit(kind: str, payload: dict[str, Any]) -> dict[str, Any]:
        endpoint = f"emit?kind={MEMORY_SYNC_EVENT}" if kind == MEMORY_SYNC_EVENT else "emit"
        result = await _post_json(client, endpoint, {"capability": cap.id, "kind": kind, "payload": payload},
                                  "SwB could not accept the device event.")
        report("capability_loop", False)
        return result

    ctx = CompanionContext(companion_id, emit, report)
    while True:
        started = loop.time()
        try:
            await cap.run(ctx)
        except Disconnected:
            raise
        except Exception:
            report("capability_loop", True)
            if loop.time() - started >= 30:
                delay = 1
            await asyncio.sleep(delay)
            delay = min(delay * 2, 60)
        else:
            report("capability_loop", False)
            return


async def run(state: CompanionState, path: Path, caps: dict[str, Capability]) -> None:
    with running(path, state.companion_id) as runtime:
        await _run(state, path, caps, runtime)


async def _run(state: CompanionState, path: Path, caps: dict[str, Capability], runtime: Runtime) -> None:
    slots = asyncio.Semaphore(4)
    disconnected = False
    pair_again = False
    health = Health(runtime)
    seen: dict[str, None] = {}
    async with _client(state.url, state.device_key) as client:
        try:
            async with asyncio.TaskGroup() as results:
                pair_again = await _connected(state, client, caps, slots, health, seen, results)
        except* Disconnected:
            disconnected = True
    if pair_again:
        raise PairAgain(REPAIR_CAPABILITIES)
    if disconnected:
        state.clear(path)
        print(DISCONNECTED, flush=True)


async def _connected(
    state: CompanionState, client: httpx.AsyncClient, caps: dict[str, Capability], slots: asyncio.Semaphore, health: Health,
    seen: dict[str, None], results: asyncio.TaskGroup,
) -> bool:
    delay = 1.0
    runtime = health.runtime
    while True:
        active: dict[str, asyncio.Task[None]] = {}
        hooks = []

        async def execute(job_id: str, capability: str, action: str, args: dict[str, Any]) -> None:
            try:
                async with slots:
                    await _execute(client, caps, job_id, capability, action, args, health, results.create_task)
            finally:
                active.pop(job_id, None)

        async with asyncio.TaskGroup() as tasks:
            try:
                response = await client.post("hello", json={"version": __version__, "protocol": PROTOCOL, "health_reports": True,
                                                            **_hello(caps, state.name)})
                if response.status_code == 401:
                    raise Disconnected
                if response.status_code == 403:
                    return True
                try:
                    hello = response.json()
                except (ValueError, RecursionError):
                    hello = None
                if ((response.is_success or response.status_code == 426) and isinstance(hello, dict)
                        and type(minimum := hello.get("min_protocol")) is int and minimum > PROTOCOL):
                    print(UPDATE_REQUIRED, file=sys.stderr, flush=True)
                    return False
                response.raise_for_status()
                async with client.stream("GET", "events", headers={"Accept": "text/event-stream"},
                                         timeout=httpx.Timeout(15, read=75)) as response:
                    if response.status_code == 401:
                        raise Disconnected
                    response.raise_for_status()
                    if response.headers.get("content-type", "").partition(";")[0] != "text/event-stream":
                        raise httpx.StreamError("Unexpected event stream.")
                    runtime.connection("Connected")
                    harness().reset_reports()
                    hooks = [tasks.create_task(_run_capability(client, state.companion_id, cap, health))
                             for cap in caps.values()]
                    if isinstance(hello, dict) and isinstance(problems := hello.get("problems"), list):
                        health.seed(problems)
                        hooks.append(tasks.create_task(health.sync(client)))
                    first_ping = True
                    async for event, data in _events(response):
                        if event == "revoked":
                            raise Disconnected
                        if event == "job" or (event == "ping" and not first_ping):
                            delay = 1.0
                        if event == "ping":
                            first_ping = False
                        if event == "job" and (job := _job(data)) and job[0] not in seen and job[0] not in active:
                            if len(seen) >= 1024:
                                del seen[next(iter(seen))]
                            seen[job[0]] = None
                            active[job[0]] = tasks.create_task(execute(*job))
            except (httpx.HTTPError, httpx.StreamError):
                pass
            finally:
                for task in (*hooks, *active.values()):
                    task.cancel()
        runtime.connection("Reconnecting")
        await asyncio.sleep(max(1, min(60, random.uniform(0.8, 1.2) * delay)))
        delay = min(delay * 2, 60.0)
