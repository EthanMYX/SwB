"""Official Feishu / Lark Open Platform transport."""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import Callable
from typing import Any

import httpx

from .. import BlockError

HOSTS = {"feishu": "open.feishu.cn", "lark": "open.larksuite.com"}
MESSAGES = "/open-apis/im/v1/messages"
AUTH = "/open-apis/auth/v3/tenant_access_token/internal"
RATE_CODES = {99991400, 230020}


class LarkError(BlockError):
    def __init__(self, reason: str, code: int | None = None, status: int | None = None):
        super().__init__(f"Feishu / Lark: {reason}")
        self.code = code
        self.status = status


class LarkAPI:
    def __init__(self, domain: str, transport: httpx.AsyncBaseTransport | None = None, clock: Callable[[], float] = time.monotonic):
        self._client = httpx.AsyncClient(base_url=f"https://{HOSTS[domain]}", transport=transport, trust_env=False, timeout=10,
                                         headers={"Content-Type": "application/json; charset=utf-8"})
        self._clock = clock
        self._lock = asyncio.Lock()
        self._token: str | None = None
        self._app: tuple[str, str] | None = None
        self._refresh_at = 0.0

    async def aclose(self) -> None:
        await self._client.aclose()

    async def _request(self, method: str, path: str, *, token: str | None = None, **kwargs: Any) -> dict[str, Any]:
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        for attempt in range(3):
            try:
                response = await self._client.request(method, path, headers=headers, **kwargs)
            except httpx.HTTPError:
                raise LarkError("network request failed") from None
            try:
                data = response.json()
            except (ValueError, UnicodeError):
                data = None
            raw_code = data.get("code") if isinstance(data, dict) else None
            code = raw_code if type(raw_code) is int else None
            status = response.status_code
            if response.is_success and code == 0:
                return data
            if status != 429 and code not in RATE_CODES:
                raise LarkError(f"API error {code if code is not None else status}", code, status)
            if attempt == 2:
                raise LarkError("API rate limit", code, status)
            hint = response.headers.get("x-ogw-ratelimit-reset") or response.headers.get("retry-after", "")
            await asyncio.sleep(min(int(hint), 60) if hint.isascii() and hint.isdigit() and len(hint) < 8 else 2**attempt)
        raise AssertionError("unreachable")

    async def _tenant_token(self, app_id: str, app_secret: str) -> str:
        async with self._lock:
            if self._token and self._app == (app_id, app_secret) and self._clock() < self._refresh_at:
                return self._token
            now = self._clock()
            data = await self._request("POST", AUTH, json={"app_id": app_id, "app_secret": app_secret})
            token, expiry = data.get("tenant_access_token"), data.get("expire")
            if not isinstance(token, str) or not token or type(expiry) is not int or expiry <= 0:
                raise LarkError("invalid tenant token response")
            self._token, self._app, self._refresh_at = token, (app_id, app_secret), now + expiry - 300
            return token

    async def call(self, app_id: str, app_secret: str, method: str, path: str, **kwargs: Any) -> dict[str, Any]:
        token = await self._tenant_token(app_id, app_secret)
        try:
            return await self._request(method, path, token=token, **kwargs)
        except LarkError as exc:
            if exc.status != 401 and exc.code != 99991663:
                raise
        async with self._lock:
            if self._token == token and self._app == (app_id, app_secret):
                self._token = self._app = None
        token = await self._tenant_token(app_id, app_secret)
        return await self._request(method, path, token=token, **kwargs)


def text_payload(text: str) -> dict[str, str]:
    return {"msg_type": "text", "content": json.dumps({"text": text}, ensure_ascii=False)}
