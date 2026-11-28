import re

from ..connect import AGENT_RE, RESERVED

COMPANION_ID = re.compile(r"cmp_[0-9a-f]{24}")
MUSE_PAIRING_CLAIM = "muse_pairing"
REPAIR_CAPABILITIES = "Disconnect and pair again to add capabilities."
WEBHOOK_ROUTES_EVENT = "webhook.routes"
WEBHOOK_ROUTE_LIMIT = 32


def webhook_agent(value: object) -> bool:
    return isinstance(value, str) and AGENT_RE.fullmatch(value) is not None and value not in RESERVED and value != "owner"
