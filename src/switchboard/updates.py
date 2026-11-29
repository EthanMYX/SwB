from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import stat
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import TYPE_CHECKING, Any

import httpx
from starlette.responses import JSONResponse

from . import __version__
from .api_about import release_version
from .doc_links import doc_link
from .env import env_value
from .i18n import owner_locale, t
from .owner_delivery import OWNER_ACTIVE_WINDOW_S
from .update_images import UpdateAction, image_action_details, image_target, resolve_image
from .update_releases import STABLE, Release, UpdateError, compatible, releases, response_json, stage_wheel, version_key

if TYPE_CHECKING:
    from .core import Switchboard

CHECK_INTERVAL = 6 * 60 * 60
INITIAL_DELAY = 60
IDLE_SECONDS = 60
TICK_SECONDS = 10
REQUEST_TIMEOUT = 40 * 60
COMPANION_RELEASE = "https://api.github.com/repos/ZhehanZhang/SwB/releases/latest"
log = logging.getLogger(__name__)

REASONS = {
    "apply_failed": "owner.update.reason.applyFailed",
    "apply_stalled": "owner.update.reason.applyStalled",
    "rolled_back": "owner.update.reason.rolledBack",
    "disabled": "owner.update.reason.disabled",
    "major": "owner.update.reason.major",
    "manual": "owner.update.reason.manual",
    "channel": "owner.update.reason.channel",
    "python": "owner.update.reason.python",
    "verification_failed": "owner.update.reason.verificationFailed",
}


def read_state(path: Path) -> dict[str, Any]:
    try:
        with os.fdopen(os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)), "rb") as f:
            if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
                return {}
            value = json.loads(f.read(4097))
    except (OSError, ValueError, RecursionError):
        return {}
    return value if isinstance(value, dict) else {}


def write_request(path: Path, value: dict[str, str]) -> None:
    with NamedTemporaryFile(dir=path.parent, delete=False) as f:
        temp = Path(f.name)
        try:
            f.write(json.dumps(value).encode("ascii"))
            f.flush()
            os.fsync(f.fileno())
            f.close()
            os.link(temp, path)
            if os.name == "posix":
                fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
                try:
                    os.fsync(fd)
                finally:
                    os.close(fd)
        finally:
            temp.unlink(missing_ok=True)


class Updates:
    def __init__(self, core: Switchboard):
        self.core = core
        self.path = core.data_dir.resolve() / ".updates"
        self.request = self.path / "request.json"
        self.result = self.path / "result.json"
        self.env = core.cfg.env
        self.settings = core.cfg.updates
        self.current = release_version(self.env) or "unknown"
        self.installed = __version__
        self.candidate = self.env.get("SWB_UPDATE_CANDIDATE")
        self.platform = (env_value(self.env, "SWB_DEPLOY_PLATFORM")
                         or ("compose-runtime" if self.env.get("SWB_COMPOSE_ORIGIN") else None)
                         or ("railway" if self.env.get("RAILWAY_SERVICE_ID") else None)
                         or ("docker" if self.env.get("SWB_DEFAULT_DATA_DIR") == "/data" else None))
        self.package_apply = not self.platform and self.env.get("SWB_UPDATE_SUPERVISED") == "1"
        self.image_target = image_target(self.platform) if self.platform else None
        self.image_apply = self.platform in ("compose", "compose-runtime", "compose-paas") and self.env.get("SWB_UPDATE_IMAGE_SUPERVISED") == "1"
        self.available: Release | None = None
        self.major: Release | None = None
        self.check_failed = False
        self.image_refs: dict[str, str] = {}
        self.companion_release: tuple[float, str] | None = None
        self.manual: str | None = None
        self.prepared: tuple[Release, dict[str, str]] | None = None
        self.lock = asyncio.Lock()
        self.companion_lock = asyncio.Lock()
        self.active_requests = 0
        self.last_activity = core.clock()
        core.store.x("CREATE TABLE IF NOT EXISTS update_runs (version TEXT PRIMARY KEY, outcome TEXT NOT NULL)")
        core.store.x("""CREATE TABLE IF NOT EXISTS update_prompts (
                     version TEXT PRIMARY KEY, reason TEXT NOT NULL, at REAL NOT NULL, handle TEXT NOT NULL)""")

    def blocking_traffic(self) -> bool:
        if not self.candidate:
            return False
        value = read_state(self.result)
        if (self.candidate == self.installed and (self._run_status(self.candidate) == "applied"
                or value.get("version") == self.candidate and value.get("outcome") == "applied")):
            self.candidate = None
        return self.candidate is not None

    async def wait_until_live(self) -> None:
        while self.blocking_traffic():
            await asyncio.sleep(0.2)

    async def dispatch(self, app: Any, scope: dict, receive: Any, send: Any) -> None:
        if scope["type"] != "http":
            return await app(scope, receive, send)
        if scope["path"] != "/healthz" and self.blocking_traffic():
            response = JSONResponse({"error": "update_in_progress"}, status_code=503,
                                    headers={"Cache-Control": "no-store", "Retry-After": "10"})
            return await response(scope, receive, send)
        if scope["method"] in ("GET", "HEAD", "OPTIONS"):
            return await app(scope, receive, send)
        self.active_requests += 1
        try:
            await app(scope, receive, send)
        finally:
            self.active_requests -= 1
            if scope["path"] != "/api/update":
                self.last_activity = self.core.clock()

    def _audit(self, action: str, outcome: str, *, version: str | None = None, detail: str | None = None) -> None:
        self.core.audit.record(origin="system", source="updates", client="", destination="core",
                               action=action, outcome=outcome, target=version, detail=detail)

    def _run_status(self, version: str) -> str | None:
        row = self.core.store.one("SELECT outcome FROM update_runs WHERE version = ?", (version,))
        return row["outcome"] if row else None

    def _record(self, version: str, outcome: str, detail: str | None = None) -> None:
        self.core.store.x("INSERT OR REPLACE INTO update_runs (version, outcome) VALUES (?, ?)", (version, outcome))
        self._audit("update_attempt", outcome, version=version, detail=detail)

    def _outcome(self) -> None:
        if self.blocking_traffic():
            return
        pending = read_state(self.request)
        result = read_state(self.result)
        version = result.get("version")
        if (isinstance(version, str) and STABLE.fullmatch(version)
                and (not pending or pending.get("version") == version)
                and result.get("outcome") in ("applied", "rolled_back", "failed")):
            outcome = result["outcome"]
            applied = self.installed == version
            if applied != (outcome == "applied"):
                return
            if self._run_status(version) != outcome:
                reason = result.get("reason")
                detail = reason if isinstance(reason, str) and re.fullmatch(r"[a-z_]{1,40}", reason) else None
                self.core.store.tx(lambda _: self._record(version, outcome, detail))
            self.request.unlink(missing_ok=True)
            self.result.unlink(missing_ok=True)
            wheel = pending.get("wheel")
            if outcome != "applied" and wheel == str(self.path / f"swb_one-{version}-py3-none-any.whl"):
                Path(wheel).unlink(missing_ok=True)
        elif not self.request.exists():
            for row in self.core.store.q("SELECT version FROM update_runs WHERE outcome = 'started'"):
                self.core.store.tx(lambda _: self._record(row["version"], "failed", "interrupted"))
        elif (isinstance(version := pending.get("version"), str) and STABLE.fullmatch(version)
              and self._run_status(version) == "started" and self.core.clock() - self.request.stat().st_mtime >= REQUEST_TIMEOUT):
            self.core.store.tx(lambda _: self._record(version, "stalled", "supervisor_timeout"))
            self._prompt(version, "apply_stalled")

    def _action(self, version: str, *, locale: str = "en") -> UpdateAction:
        if self.platform:
            return image_action_details(self.platform, version, image=self.image_refs.get(version), locale=locale)
        prefix = Path(sys.prefix)
        if (prefix / "uv-receipt.toml").is_file():
            command = f"uv tool install --force swb.one=={version}"
        elif prefix.parent.name == "archive-v0" or any(part in ("uv", "uvx") for part in prefix.parts):
            command = f"uvx swb.one=={version} up"
        elif "pipx" in prefix.parts or (prefix / "pipx_metadata.json").is_file():
            command = f"pipx install --force swb.one=={version}"
        else:
            command = f"python -m pip install swb.one=={version}"
        return UpdateAction(t("owner.update.run", locale=locale, command=command), "server.update.action.run", {"command": command})

    def _prompt(self, version: str, reason: str, *, companion: bool = False) -> None:
        now = self.core.clock()
        locale = owner_locale(self.core)
        product = "SwB Companion" if companion else "SwB"
        key = f"companion:{version}" if companion else version
        action = (t("owner.update.companionRun", locale=locale, device="Mac",
                    command="uv tool upgrade swb.one && swb companion service install")
                  if companion else self._action(version, locale=locale).text)
        reason_text = t(REASONS[reason], locale=locale, product="SwB", runtime="Python")
        text = t("owner.update.body", locale=locale, product=product, version=version, reason=reason_text, action=action)
        subject = t("owner.update.subject", locale=locale, product=product, version=version)
        sender = {"kind": "system", "label": "SwB", "origin": "system"}

        def write(db):
            row = db.execute("SELECT reason, at, handle FROM update_prompts WHERE version = ?", (key,)).fetchone()
            if row and (row["reason"] == reason or now - row["at"] < OWNER_ACTIVE_WINDOW_S
                        or db.execute("SELECT 1 FROM owner_delivery_pending WHERE handle = ?", (row["handle"],)).fetchone()):
                return None
            project = self.settings.owner_project
            if project is None:
                projects = self.core.projects.list()
                if len(projects) == 1:
                    project = projects[0].slug
            handle, recipient = self.core.inbox.store_owner_item(
                source="updates", project=project, title=subject,
                meta={"from": sender, "update_version": version, "display_title_key": "server.inbox.title.update",
                      "display_title_args": {"product": product, "version": version}},
                kind="message", data={"subject": subject, "text": text, "project": project, "from": sender}, connection=db,
            )
            db.execute("INSERT OR REPLACE INTO update_prompts (version, reason, at, handle) VALUES (?, ?, ?, ?)",
                       (key, reason, now, handle))
            return recipient

        if self.core.store.tx(write):
            self.core.inbox.signal_waiters()

    def _reason(self, release: Release) -> str | None:
        version = version_key(release.version)
        if version[0] != version_key(self.installed)[0]:
            return "major"
        if self.settings.channel != "stable" and self.settings.channel != ".".join(map(str, version[:2])):
            return "channel"
        outcome = self._run_status(release.version)
        if outcome == "stalled":
            return "apply_stalled"
        if outcome in ("rolled_back", "failed", "verification_failed"):
            return "apply_failed" if outcome == "failed" else outcome
        if not self.settings.automatic:
            return "disabled"
        if not (self.package_apply or self.image_apply):
            return "manual"
        if self.image_apply and release.version not in self.image_refs:
            return "verification_failed"
        if self.package_apply and not compatible(release):
            return "python"
        return None

    def _can_apply(self, release: Release, reason: str | None) -> bool:
        return ((self.image_apply and release.version in self.image_refs or self.package_apply and compatible(release))
                and reason not in ("major", "channel", "verification_failed", "apply_stalled"))

    async def _check(self, client: httpx.AsyncClient) -> None:
        if not STABLE.fullmatch(self.installed):
            return
        try:
            newer = [r for r in await releases(client) if version_key(r.version) > version_key(self.installed)]
        except (httpx.HTTPError, OSError, ValueError):
            self._audit("update_check", "failed", detail="release_index")
            self.check_failed = True
            return
        self.check_failed = False
        current_major, *_ = version_key(self.installed)
        self.major = next((r for r in newer if version_key(r.version)[0] > current_major), None)
        self.available = next((r for r in newer if version_key(r.version)[0] == current_major
                               and self.settings.channel in ("stable", r.version.rsplit(".", 1)[0])), None)
        self.available = self.available or self.major or next(iter(newer), None)
        if self.manual and (self.available is None or self.manual != self.available.version):
            self.manual = None
        self.image_refs = {}
        if self.image_target:
            for release in {self.available, self.major} - {None}:
                try:
                    self.image_refs[release.version] = await resolve_image(client, release.version, target=self.image_target)
                except (httpx.HTTPError, OSError, ValueError):
                    self._audit("update_check", "failed", version=release.version, detail="image_digest")
        self._audit("update_check", "ok", version=self.available.version if self.available else None)

    async def _evaluate(self, client: httpx.AsyncClient) -> None:
        if self.request.exists() or not (release := self.available):
            return
        if self.check_failed:
            self._prompt(release.version, "verification_failed")
            return
        reason = self._reason(release)
        explicit = self.manual == release.version
        if self.major and self.major != release:
            self._prompt(self.major.version, "major")
        if reason and not (explicit and self._can_apply(release, reason)):
            if reason != "channel":
                self._prompt(release.version, reason)
            return
        if not self._idle():
            return
        try:
            self.path.mkdir(mode=0o700, exist_ok=True)
            if self.path.is_symlink() or os.name != "nt" and self.path.stat().st_mode & 0o077:
                raise UpdateError("Update directory must be private")
            if self.prepared is None or self.prepared[0] != release:
                self._audit("update_attempt", "verifying", version=release.version)
                if self.image_apply:
                    image = self.image_refs.get(release.version)
                    if image is None:
                        raise UpdateError("Release image is unavailable")
                    ticket = {"image": image}
                else:
                    wheel = await stage_wheel(client, release, self.path)
                    ticket = {"wheel": str(wheel), "sha256": release.sha256}
                if self.prepared and (old_wheel := self.prepared[1].get("wheel")) and old_wheel != ticket.get("wheel"):
                    Path(old_wheel).unlink(missing_ok=True)
                self.prepared = release, ticket
            if not self._idle():
                return
            self.core.store.tx(lambda _: self._record(release.version, "started"))
            write_request(self.request, {"version": release.version, **self.prepared[1]})
        except (OSError, ValueError, httpx.HTTPError, RuntimeError):
            self.core.store.tx(lambda _: self._record(release.version, "verification_failed"))
            self._prompt(release.version, "verification_failed")
        finally:
            if self.request.exists() or self._run_status(release.version) == "verification_failed":
                self.manual = None
                self.prepared = None

    def _idle(self) -> bool:
        last = max(self.last_activity, self.core.audit.last_update_activity)
        return self.active_requests == 0 and self.core.clock() - last >= IDLE_SECONDS

    def status(self) -> dict[str, Any]:
        release = self.available
        pending = read_state(self.request)
        pending_version = pending.get("version")
        stalled = isinstance(pending_version, str) and self._run_status(pending_version) == "stalled"
        version = release.version if release else pending_version if stalled else None
        reason = self._reason(release) if release else "apply_stalled" if stalled else None
        started = self.request.exists() and not stalled or self.manual is not None
        action = self._action(version) if version and reason else None
        return {
            "current": self.current,
            "available": version,
            "action": action.text.replace("`", "").replace("**", "") if action else None,
            "action_key": action.key if action else None,
            "action_args": action.args if action else None,
            "reason": "check_failed" if self.check_failed else "idle" if self.manual else reason,
            "can_apply": bool(release and self._can_apply(release, reason) and not self.check_failed),
            "started": started,
            "help_url": doc_link("updating", None),
        }

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(timeout=httpx.Timeout(10), follow_redirects=False, trust_env=False,
                                 transport=self.core.http_transport)

    async def manual_check(self) -> dict[str, Any]:
        async with self.lock, self._client() as client:
            if not self.request.exists():
                await self._check(client)
                self.manual = (self.available.version if self.available and not self.check_failed
                               and self._can_apply(self.available, self._reason(self.available)) else None)
                await self._evaluate(client)
        return self.status()

    async def report_companion(self, device: str, current: str, target: str, outcome: str) -> bool:
        async with self.companion_lock:
            now = self.core.clock()
            if self.companion_release is None or now - self.companion_release[0] >= 300:
                async with self._client() as client:
                    try:
                        async with client.stream("GET", COMPANION_RELEASE, headers={"Accept": "application/vnd.github+json"}) as response:
                            response.raise_for_status()
                            metadata = await response_json(response, 1024 * 1024)
                        tag = metadata.get("tag_name") if isinstance(metadata, dict) else None
                        if (not isinstance(tag, str) or not tag.startswith("v") or not STABLE.fullmatch(tag[1:])
                                or metadata.get("draft") is not False or metadata.get("prerelease") is not False):
                            return False
                        self.companion_release = now, tag[1:]
                    except (httpx.HTTPError, ValueError):
                        return False
            if target != self.companion_release[1]:
                return False
            self.core.audit.record(origin="companion", source=device, client="", destination="core", action="companion_update",
                                   outcome=outcome, target=target, detail=current)
            reason = {"failed": "apply_failed", "unavailable": "verification_failed"}.get(outcome, outcome)
            if reason in REASONS:
                self._prompt(target, reason, companion=True)
            return True

    async def run(self) -> None:
        next_check = self.core.clock() + INITIAL_DELAY
        async with self._client() as client:
            while True:
                try:
                    async with self.lock:
                        self._outcome()
                        if not self.request.exists() and not self.blocking_traffic() and self.core.clock() >= next_check:
                            next_check = self.core.clock() + CHECK_INTERVAL
                            await self._check(client)
                        await self._evaluate(client)
                except (OSError, ValueError):
                    log.warning("Could not process the SwB update state.")
                await asyncio.sleep(TICK_SECONDS)
