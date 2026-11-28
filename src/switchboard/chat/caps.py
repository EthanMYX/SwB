from dataclasses import dataclass


@dataclass(frozen=True)
class ChannelCaps:
    dm: bool
    groups: bool
    threads: bool
    mentions: bool
    native_commands: str | None
    edit: bool
    reactions: bool
    attachments_in: bool
    attachments_out: bool
    typing: bool
    persona: bool
    owner_only: bool
    max_text: int

    @property
    def direct_only(self) -> bool:
        return self.dm and not self.groups
