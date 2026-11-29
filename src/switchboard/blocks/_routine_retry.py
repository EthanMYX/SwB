from datetime import timezone
from email.utils import parsedate_to_datetime

POST_ATTEMPTS = 3
MAX_RETRY_AFTER = 5


def http_failure(status: int) -> tuple[str, str, bool]:
    if status == 429:
        return "failed", "rate_limited", True
    if status in (500, 503):
        return "failed", "provider_error", True
    if status == 408 or 500 <= status < 600:
        return "ambiguous", "provider_error", False
    return "failed", "http_refused", False


def retry_delay(attempt: int, retry_after: str | None, now: float) -> float | None:
    if attempt + 1 >= POST_ATTEMPTS:
        return None
    delay = 0.25 * (attempt + 1)
    if retry_after is not None:
        value = retry_after.strip()
        if value.isascii() and value.isdigit():
            delay = float(value)
        else:
            try:
                date = parsedate_to_datetime(value)
                delay = max(0.0, (date if date.tzinfo else date.replace(tzinfo=timezone.utc)).timestamp() - now)
            except (ValueError, OverflowError, OSError):
                pass
    return delay if delay <= MAX_RETRY_AFTER else None
