from conftest import STATIC_KEY, call, error_text, payload


def pair(client, agent):
    code = payload(call(client, STATIC_KEY, "connect_code", {"agent": agent}))["code"]
    return client.post("/connect", json={"code": code}).json()["key"]


def test_setup_test_puts_a_test_in_the_callers_own_inbox(make):
    core, client = make()
    key = pair(client, "newbie")
    out = payload(call(client, key, "setup_test"))
    assert out["conversation"] and "setup_test" not in out["next"]
    assert "inbox" in out["next"] and "reply" in out["next"]
    [item] = payload(call(client, key, "inbox", {"peek": True}))["items"]
    assert item["text"] == "SwB setup test. Reply pong with reply and this handle."
    assert item["from"]["agent"] == "newbie" and item["handle"] == out["conversation"]
    assert payload(call(client, key, "reply", {"conversation": item["handle"], "text": "pong"}))
    assert payload(call(client, STATIC_KEY, "inbox", {"peek": True}))["items"] == []


def test_restricted_key_without_the_tool_grant_is_refused(make):
    core, client = make()
    key = pair(client, "limited")
    core.cfg.key_tools["limited"] = ("inbox",)
    assert "may call only" in error_text(call(client, key, "setup_test"))
    assert payload(call(client, key, "inbox", {"peek": True}))["items"] == []
    core.cfg.key_tools["limited"] = ("inbox", "setup_test")
    payload(call(client, key, "setup_test"))
    assert len(payload(call(client, key, "inbox", {"peek": True}))["items"]) == 1
