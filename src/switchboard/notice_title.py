from __future__ import annotations


class NoticeTitle(str):
    """An owner notice subject that names the console message showing the title in the owner's language."""

    key: str
    args: dict[str, str | int]

    def __new__(cls, name: str, text: str, /, **args: str | int) -> NoticeTitle:
        title = super().__new__(cls, text)
        title.key, title.args = f"server.inbox.title.notice.{name}", args
        return title
