from __future__ import annotations

import re

MAX_HANDLES = 8
MAX_TEXT = 8000
FULL_DISK_ACCESS = "Allow Full Disk Access for SwB Companion in System Settings."
AUTOMATION = "Allow SwB Companion to control Messages in System Settings, Privacy and Security, Automation."
HANDLE_ERROR = "Use up to eight owner phone numbers with country codes or email addresses."

HANDLE_RE = re.compile(r"(?:\+[1-9][0-9]{6,14}|[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+)\Z")


def normalize_handle(value: object) -> str | None:
    if not isinstance(value, str) or not 1 <= len(value) <= 254:
        return None
    value = value.strip().lower()
    if "@" not in value and re.fullmatch(r"\+?[0-9(). -]+", value):
        value = "+" + re.sub(r"[^0-9]", "", value)
    return value if HANDLE_RE.fullmatch(value) else None


def normalize_handles(values: object) -> tuple[str, ...]:
    if not isinstance(values, list) or len(values) > MAX_HANDLES:
        raise ValueError(HANDLE_ERROR)
    handles = [normalize_handle(value) for value in values]
    if None in handles:
        raise ValueError(HANDLE_ERROR)
    return tuple(dict.fromkeys(handle for handle in handles if handle is not None))
