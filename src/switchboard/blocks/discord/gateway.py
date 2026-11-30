"""Discord Gateway v10 connection and session lifecycle."""

from __future__ import annotations

import asyncio
import json
import logging
import math
import random
import re
import sys
from collections import deque
from collections.abc import AsyncIterator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager, suppress
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any
from urllib.parse import urlsplit, urlunsplit

import aiohttp

from ...notice_title import NoticeTitle
from .rest import DiscordHTTPError

if TYPE_CHECKING:
    from . import DiscordBlock

log = logging.getLogger("switchboard.discord.gateway")

_DISPATCH = 0
_HEARTBEAT = 1
_IDENTIFY = 2
_RESUME = 6
_RECONNECT = 7
_INVALID_SESSION = 9
_HELLO = 10
_HEARTBEAT_ACK = 11

_GATEWAY_HOST = re.compile(r"gateway(?:-[a-z0-9]+)*\.discord\.gg")
_FATAL_CODES = frozenset({4004, 4010, 4011, 4012, 4013, 4014})
_DISPATCH_RETRY_DELAYS = (0.25, 1.0)


@dataclass
class _Session:
    id: str | None = None
    resume_url: str | None = None
    received_seq: int | None = None
    processed_seq: int | None = None
    first_processed: asyncio.Event = field(default_factory=asyncio.Event)


type _Dispatch = tuple[_Session, int | None, str | None, dict[str, Any] | None]


class _Reconnect(Exception):
    def __init__(self, *, code: int | None = None, delay: float | None = None, reset: bool = False):
        self.code = code
        self.delay = delay
        self.reset = reset


def _gateway_url(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    try:
        url = urlsplit(value)
        host = url.hostname
        if (
            url.scheme != "wss"
            or not host
            or not _GATEWAY_HOST.fullmatch(host)
            or url.username is not None
            or url.port not in (None, 443)
            or url.fragment
        ):
            return None
    except ValueError:
        return None
    return urlunsplit(("wss", host, url.path or "/", "v=10&encoding=json", ""))


async def _reject_redirect(*args: Any) -> None:
    raise aiohttp.ClientConnectionError("Discord Gateway redirects are not allowed")


@asynccontextmanager
async def _connect(url: str) -> AsyncIterator[aiohttp.ClientWebSocketResponse]:
    trace = aiohttp.TraceConfig()
    trace.on_request_redirect.append(_reject_redirect)
    async with (
        aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15), trace_configs=[trace]) as session,
        session.ws_connect(url) as socket,
    ):
        yield socket


async def _receive(socket: Any) -> dict[str, Any]:
    message = await socket.receive()
    if message.type in (aiohttp.WSMsgType.CLOSE, aiohttp.WSMsgType.CLOSING, aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
        code = message.data if message.type == aiohttp.WSMsgType.CLOSE else None
        if not isinstance(code, int):
            code = getattr(socket, "close_code", None)
        raise _Reconnect(code=code if isinstance(code, int) else None)
    if message.type != aiohttp.WSMsgType.TEXT:
        return {}
    try:
        payload = json.loads(message.data)
    except (TypeError, ValueError):
        return {}
    if not isinstance(payload, dict):
        return {}
    op = payload.get("op")
    if op == _RECONNECT:
        raise _Reconnect(delay=0)
    if op == _INVALID_SESSION:
        raise _Reconnect(delay=random.uniform(1, 5), reset=payload.get("d") is not True)
    return payload


class Gateway:
    def __init__(
        self,
        block: DiscordBlock,
        connect: Callable[[str], AbstractAsyncContextManager[Any]] | None = None,
    ):
        self.block = block
        self.connect = connect if connect is not None else _connect
        self.ready = False
        self.fatal_code: int | None = None
        self._session = _Session()

    def _clear_session(self) -> None:
        self._session = _Session()

    async def run(self, token: str) -> None:
        queue: asyncio.Queue[_Dispatch] = asyncio.Queue(maxsize=1024)
        worker = asyncio.create_task(self._dispatch(queue), name="discord-gateway-dispatch")
        try:
            url = None
            backoff = 1.0
            while self.fatal_code is None:
                delay = None
                try:
                    if url is None:
                        try:
                            discovery = await self.block._request("GET", "/gateway/bot", token)
                        except DiscordHTTPError as exc:
                            if exc.status == 401:
                                self.block._gateway_health.failure()
                                self.fatal_code = 4004
                                return
                            raise
                        url = _gateway_url(discovery.get("url")) if isinstance(discovery, dict) else None
                        if url is None:
                            log.warning("Discord Gateway discovery did not return a valid endpoint")
                            raise _Reconnect()
                    session = self._session
                    if session.id is not None and session.received_seq is not None and session.processed_seq is None:
                        try:
                            async with asyncio.timeout(15):
                                await session.first_processed.wait()
                        except TimeoutError:
                            self._clear_session()
                    async with self.connect(self._session.resume_url or url) as socket:
                        try:
                            await self._listen(socket, token, queue)
                        finally:
                            if self.ready:
                                backoff = 1.0
                            self.ready = False
                            with suppress(Exception):
                                async with asyncio.timeout(2):
                                    await socket.close(code=4000)
                except _Reconnect as exc:
                    self.block._gateway_health.failure()
                    if exc.code in _FATAL_CODES:
                        if exc.code == 4004:
                            self.block._credential_result(token, False)
                        self.fatal_code = exc.code
                        return
                    if exc.reset or exc.code in (4007, 4009):
                        self._clear_session()
                    delay = exc.delay
                except Exception:
                    self.block._gateway_health.failure()
                    log.warning("Discord Gateway connection failed; retrying")
                if delay is None:
                    delay = random.uniform(backoff / 2, backoff)
                    backoff = min(60.0, backoff * 2)
                await asyncio.sleep(delay)
        finally:
            self.ready = False
            worker.cancel()
            await asyncio.gather(worker, return_exceptions=True)

    async def _listen(
        self,
        socket: Any,
        token: str,
        queue: asyncio.Queue[_Dispatch],
    ) -> None:
        async with asyncio.timeout(15):
            hello = await _receive(socket)
        data = hello.get("d")
        interval_ms = data.get("heartbeat_interval") if isinstance(data, dict) else None
        if (
            hello.get("op") != _HELLO
            or type(interval_ms) not in (int, float)
            or not math.isfinite(interval_ms)
            or interval_ms <= 0
        ):
            raise _Reconnect()

        loop = asyncio.get_running_loop()
        interval = interval_ms / 1000
        next_heartbeat = loop.time() + random.random() * interval
        ready_deadline = loop.time() + 30
        pending: deque[float] = deque()
        session = self._session

        async def heartbeat() -> float:
            deadline = loop.time() + interval
            pending.append(deadline)
            async with asyncio.timeout(10):
                await socket.send_json({"op": _HEARTBEAT, "d": session.received_seq})
            return deadline

        async with asyncio.timeout(10):
            if session.id is not None and session.processed_seq is not None:
                await socket.send_json({
                    "op": _RESUME,
                    "d": {"token": token, "session_id": session.id, "seq": session.processed_seq},
                })
            else:
                self._clear_session()
                session = self._session
                await socket.send_json({
                    "op": _IDENTIFY,
                    "d": {
                        "token": token,
                        "intents": self.block.intents,
                        "properties": {"os": sys.platform, "browser": "swb", "device": "swb"},
                    },
                })

        while True:
            now = loop.time()
            if (not self.ready and ready_deadline <= now) or (pending and pending[0] <= now):
                raise _Reconnect()
            if next_heartbeat <= now:
                next_heartbeat = await heartbeat()
                continue

            deadline = min(next_heartbeat, pending[0]) if pending else next_heartbeat
            if not self.ready:
                deadline = min(deadline, ready_deadline)
            receive_timeout = asyncio.timeout_at(deadline)
            try:
                async with receive_timeout:
                    payload = await _receive(socket)
            except TimeoutError:
                if not receive_timeout.expired():
                    raise
                continue
            op = payload.get("op")
            data = payload.get("d")
            if op == _HEARTBEAT:
                await heartbeat()
            elif op == _HEARTBEAT_ACK:
                if pending:
                    pending.popleft()
                    if self.ready:
                        self.block._gateway_health.success()
            elif op == _DISPATCH:
                event = payload.get("t")
                seq = payload.get("s")
                seq = seq if type(seq) is int else None
                if seq is not None and session.received_seq is not None and seq <= session.received_seq:
                    continue
                valid = isinstance(event, str) and isinstance(data, dict)
                if not valid and seq is None:
                    continue
                try:
                    queue.put_nowait((session, seq, event if valid else None, data if valid else None))
                except asyncio.QueueFull:
                    log.warning("Discord Gateway dispatch queue is full; reconnecting to replay events")
                    raise _Reconnect() from None
                if seq is not None:
                    session.received_seq = seq
                if not valid:
                    continue
                if event == "READY":
                    session_id = data.get("session_id")
                    session.id = session_id if isinstance(session_id, str) and session_id else None
                    session.resume_url = _gateway_url(data.get("resume_gateway_url")) if session.id else None
                if event in ("READY", "RESUMED"):
                    self.block._credential_result(token, True)
                    self.ready = True
                    self.block._gateway_health.success()

    async def _dispatch(self, queue: asyncio.Queue[_Dispatch]) -> None:
        name = self.block.name
        notice_key = f"discord:{name}:dispatch"
        notice_cleared = False
        while True:
            session, seq, event, data = await queue.get()
            try:
                if event is not None and data is not None:
                    for attempt, delay in enumerate((*_DISPATCH_RETRY_DELAYS, None), 1):
                        try:
                            await self.block.dispatch(event, data)
                        except Exception:
                            if attempt == 1:
                                notice_cleared = False
                                self._notice_dispatch_failure(notice_key, seq, event, data)
                            if delay is None:
                                log.warning("Discord Gateway dispatch exhausted %s attempts for block %s at sequence %s", attempt, name, seq)
                                break
                            await asyncio.sleep(delay)
                        else:
                            if not notice_cleared:
                                try:
                                    self.block.core.owner_notice_clear(notice_key)
                                except Exception:
                                    log.warning("Discord Gateway dispatch failure notice could not be cleared for block %s at sequence %s", name, seq)
                                else:
                                    notice_cleared = True
                            break
                if seq is not None:
                    session.processed_seq = seq
                    session.first_processed.set()
            finally:
                queue.task_done()

    def _notice_dispatch_failure(self, key: str, seq: int | None, event: str, data: dict[str, Any]) -> None:
        name = self.block.name
        attempts = len(_DISPATCH_RETRY_DELAYS) + 1
        message_id = data.get("id") if event == "MESSAGE_CREATE" else None
        text = f"Discord gateway dispatch for {name} failed on attempt 1 of {attempts}. Delivery may be incomplete."
        if seq is not None:
            text += f" Gateway sequence {seq}."
        if isinstance(message_id, str) and re.fullmatch(r"[0-9]{1,20}", message_id):
            text += f" Discord message {message_id}."
        try:
            self.block.core.owner_notice(key, NoticeTitle("discordDispatchFailed", "Discord dispatch failed"), text)
        except Exception:
            log.warning("Discord Gateway dispatch failure notice could not be stored for block %s at sequence %s", name, seq)
