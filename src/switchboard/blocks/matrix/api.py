from __future__ import annotations

import asyncio
import re
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from typing import Any
from urllib.parse import urlsplit

import httpx

from .. import BlockError

TOKEN = re.compile(r"[!-~]{1,4096}")


def homeserver_url(value: Any) -> str:
    if isinstance(value, str) and value and not re.search(r"[\s\\?#\x00-\x1f\x7f]", value):
        try:
            parsed = urlsplit(value)
            url = httpx.URL(value)
            if (parsed.hostname and url.host and parsed.username is None and parsed.password is None
                    and (url.scheme == "https" or url.scheme == "http" and url.host in ("localhost", "127.0.0.1", "::1"))):
                return str(url).rstrip("/")
        except (ValueError, httpx.InvalidURL):
            pass
    raise BlockError("Matrix homeserver must be an HTTPS URL. HTTP is available for localhost tests.")


class MatrixError(BlockError):
    def __init__(self, status: int | None = None, *, retry_after: float | None = None, not_found: bool = False):
        self.status, self.retry_after, self.not_found = status, retry_after, not_found
        super().__init__(f"Matrix API error {status}" if status is not None else "Matrix request failed")


def _retry_after(response: httpx.Response, data: dict[str, Any]) -> float:
    delays = []
    if (value := response.headers.get("Retry-After")) is not None:
        if value.isascii() and value.isdecimal() and len(value) <= 10:
            delays.append(float(value))
        else:
            try:
                date = parsedate_to_datetime(value)
                delays.append((date - datetime.now(UTC)).total_seconds())
            except (ValueError, TypeError, OverflowError):
                pass
    ms = data.get("retry_after_ms")
    if type(ms) is int and 0 <= ms <= 2**53:
        delays.append(ms / 1000)
    return max(0, *delays) if delays else 1


class MatrixAPI:
    def __init__(self, homeserver: str, transport: httpx.AsyncBaseTransport | None):
        self.http = httpx.AsyncClient(base_url=f"{homeserver}/_matrix/client/v3/", transport=transport,
                                      timeout=httpx.Timeout(10, read=40), follow_redirects=False, trust_env=False)

    async def aclose(self) -> None:
        await self.http.aclose()

    async def request(self, token: str, method: str, path: str, *, retry: bool = True, **kwargs: Any) -> dict[str, Any]:
        for attempt in range(2 if retry else 1):
            try:
                response = await self.http.request(method, path, headers={"Authorization": f"Bearer {token}"}, **kwargs)
            except (httpx.HTTPError, ValueError):
                raise MatrixError() from None
            try:
                data = response.json()
            except ValueError:
                data = None
            if response.is_success and isinstance(data, dict):
                return data
            status = response.status_code
            error = data if isinstance(data, dict) else {}
            delay = _retry_after(response, error) if status == 429 else None
            if delay is not None and retry and attempt == 0:
                await asyncio.sleep(delay)
                continue
            raise MatrixError(status, retry_after=delay, not_found=status == 404 and error.get("errcode") == "M_NOT_FOUND")
        raise MatrixError()
