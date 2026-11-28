from __future__ import annotations

import json
import re
from contextvars import ContextVar
from functools import cache
from html import escape
from importlib.resources import files
from typing import TYPE_CHECKING
from urllib.parse import urlsplit

from starlette.datastructures import MutableHeaders
from starlette.requests import Request
from starlette.responses import Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

if TYPE_CHECKING:
    from .auth import Auth
    from .core import Switchboard
    from .sessions import Owner

_RESOURCES = files("switchboard").joinpath("locales")
_LOCALES = json.loads(_RESOURCES.joinpath("_locales.json").read_text(encoding="utf-8"))
LOCALES = tuple(_LOCALES["locales"])
DEFAULT_LOCALE = _LOCALES["defaultLocale"]
LOCALE_COOKIE = _LOCALES["cookie"]
_CURRENT_LOCALE = ContextVar("switchboard_locale", default=DEFAULT_LOCALE)
_LANGUAGE_TAG = re.compile(r"[a-z]{2,8}(?:-[a-z0-9]{1,8})*")
_OWNER_LOCALE = "console.locale"


def normalize_locale(value: object) -> str | None:
    if not isinstance(value, str) or not _LANGUAGE_TAG.fullmatch(tag := value.strip().lower()):
        return None
    language, *subtags = tag.split("-")
    if language == "zh":
        region = subtags[0] if subtags else ""
        return "zh-Hant" if region in {"hant", "tw", "hk", "mo"} else "zh-Hans"
    return language if language in LOCALES else None


def negotiate_locale(lang: str | None, cookie: str | None, accept_language: str = "") -> str:
    if preferred := normalize_locale(lang) or normalize_locale(cookie):
        return preferred

    candidates = []
    for item in accept_language.split(","):
        tag, *parameters = item.split(";")
        quality_param = next((value for name, _, value in (param.partition("=") for param in parameters)
                              if name.strip().lower() == "q"), "1")
        try:
            quality = float(quality_param)
        except ValueError:
            continue
        if 0 < quality <= 1 and (locale := normalize_locale(tag)):
            candidates.append((quality, locale))
    return max(candidates, key=lambda candidate: candidate[0])[1] if candidates else DEFAULT_LOCALE


def current_locale() -> str:
    return _CURRENT_LOCALE.get()


@cache
def catalog(locale: str) -> dict[str, str]:
    return json.loads(_RESOURCES.joinpath(f"{locale}.json").read_text(encoding="utf-8"))


def _template(key: str, locale: str | None) -> str:
    locale = normalize_locale(locale) or current_locale()
    template = catalog(locale).get(key)
    if template is None:
        template = catalog(DEFAULT_LOCALE)[key]
    return template


def t(key: str, *, locale: str | None = None, **values: object) -> str:
    return _template(key, locale).format_map(values)


def t_html(key: str, **escaped_values: str) -> str:
    """Format HTML text with already-escaped or trusted placeholder fragments."""
    return escape(_template(key, None)).format_map(escaped_values)


def plural_category(locale: str, count: int) -> str:
    if (locale in {"en", "de", "es"} and abs(count) == 1) or (locale == "fr" and abs(count) in {0, 1}):
        return "one"
    return "other"


def format_number(value: int, *, locale: str | None = None) -> str:
    locale = normalize_locale(locale) or current_locale()
    if locale == "es" and abs(value) < 10_000:
        return str(value)
    separator = {"de": ".", "es": ".", "fr": "\u202f"}.get(locale, ",")
    return f"{value:,}".replace(",", separator)


def tn(key: str, count: int, *, locale: str | None = None, **values: object) -> str:
    locale = normalize_locale(locale) or current_locale()
    variant = f"{key}.{plural_category(locale, count)}"
    if variant not in catalog(locale):
        variant = f"{key}.other"
    return t(variant, locale=locale, count=format_number(count, locale=locale), **values)


def owner_locale(state: Auth | Switchboard) -> str:
    if configured := state.cfg.locale:
        return configured
    row = state.store.one("SELECT value FROM settings WHERE key = ?", (_OWNER_LOCALE,))
    return (normalize_locale(row["value"]) if row else None) or DEFAULT_LOCALE


def _save_owner_locale(state: Switchboard, owner: Owner, locale: str) -> None:
    state.store.x(
        "INSERT INTO settings(key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by "
        "WHERE settings.value != excluded.value",
        (_OWNER_LOCALE, locale, state.clock(), owner.label),
    )


class LocaleMiddleware:
    def __init__(self, app: ASGIApp, core: Switchboard):
        self.app = app
        self.core = core

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        request = Request(scope)
        explicit = normalize_locale(request.query_params.get("lang"))
        cookie = normalize_locale(request.cookies.get(LOCALE_COOKIE))
        accept_language = ",".join(request.headers.getlist("accept-language"))
        token = _CURRENT_LOCALE.set(negotiate_locale(explicit, cookie, accept_language))

        async def respond(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                if headers.get("content-type", "").startswith("text/html"):
                    headers.add_vary_header("Cookie")
                    headers.add_vary_header("Accept-Language")
                if explicit:
                    secure = request.url.scheme == "https" or urlsplit(self.core.cfg.base_for_host(
                        request.headers.get("host"), fallback=False) or "").scheme == "https"
                    response = Response()
                    response.set_cookie(LOCALE_COOKIE, explicit, max_age=365 * 86400, secure=secure, samesite="lax", path="/")
                    headers.append("Set-Cookie", response.headers["set-cookie"])
            await send(message)

        try:
            if (preference := explicit or cookie) and (owner := await self.core.auth.owner(request)):
                _save_owner_locale(self.core, owner, preference)
            await self.app(scope, receive, respond)
        finally:
            _CURRENT_LOCALE.reset(token)
