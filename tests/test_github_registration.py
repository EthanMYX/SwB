# ruff: noqa: F811
from switchboard.auth import Principal
from test_github import github  # noqa: F401

OWNER = Principal(source="owner", client_id="test:owner", kind="key")


async def test_an_unrouted_repository_is_added_after_one_approval(github):
    async with github(settings={"public_url": "https://example.test"}) as (core, _client):
        block = core.blocks["github"]
        block.drop("issues", "opened", "octo/demo", "unrouted repository", "203.0.113.9", "d-1")
        out = await block.connect_steps("github", OWNER, None, None)
        [step] = [s for s in out["next"] if s.get("pending")]
        assert "octo/demo" in step["do"] and step["link"].startswith("https://example.test/claim/")
        assert "octo/demo" not in block.registered_repositories()
        await core.registrations.approved("SWB_REGISTER_" + step["pending"])
        assert core.blocks["github"] is block and "octo/demo" in block.registered_repositories()
        assert block.space_for("octo/demo")[0] == "octo/demo"
        assert not block.config_step()
