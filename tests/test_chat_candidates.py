# ruff: noqa: F811
from switchboard.auth import Principal
from test_matrix import HOME, make_block  # noqa: F401

OWNER_KEY = Principal(source="owner", client_id="test:owner", kind="key")


class Quiet:
    def handler(self, request):
        import httpx

        return httpx.Response(404, json={})


async def test_matrix_offers_its_rooms_and_direct_message_senders(make_block):
    block = make_block(Quiet(), spaces={"home": {}})
    block._members["!team:matrix.example.org"] = {}
    block._direct["@zhehan:matrix.example.org"] = ["!dm:matrix.example.org"]
    block._members["!dm:matrix.example.org"] = {}
    [room] = block.space_candidates("demo")
    assert room["settings"]["spaces"] == {"room-team-matrix-example-org": {"rooms": ["!team:matrix.example.org"], "project": "demo"}}
    assert block.owner_candidates() == [("@zhehan:matrix.example.org", None)]
    await block.core.aclose()
