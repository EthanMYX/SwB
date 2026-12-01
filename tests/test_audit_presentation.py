import json

import pytest

from switchboard.blocks.mcp.policy import REFUSAL_DETAILS
from switchboard.modes import ChatDrop
from test_api_read import get


def record(core, action, detail=None, **fields):
    core.audit.record(**{
        "origin": "http", "source": "owner", "client": "127.0.0.1",
        "destination": "core", "action": action, "outcome": "ok",
        "detail": detail, **fields,
    })


@pytest.mark.parametrize(("action", "fields", "legacy", "key", "args"), [
    ("webhook", {"outcome": "refused"}, "invalid signature", "signatureInvalid", {}),
    ("chat_event", {"outcome": "dropped"}, "external bot message", "externalBot", {}),
    ("triage.notify_owner", {"outcome": "refused"}, "Try sending the owner note again.", "ownerNote", {}),
    ("tool_refused", {"destination": "mcp", "outcome": "refused"},
     "Use the owner's sign-in to call this tool.", "ownerRequired", {}),
    ("project_create", {"target": "fixture"}, "Created project.", "projectCreated", {}),
    ("project_update", {"target": "fixture"}, "Renamed project.", "projectRenamed", {}),
    ("memory_delete", {"destination": "memory"}, "Deleted memory.", "memoryDeleted", {}),
    ("turn_cap", {"outcome": "refused"}, "paused at 12 turns", "turnCap", {"count": 12}),
])
def test_audit_detail_adds_a_message_without_changing_the_text(make, action, fields, legacy, key, args):
    core, client = make()
    record(core, action, legacy, **fields)
    [row] = get(client, "/audit", action=action)["items"]
    assert (row["detail"], row["detail_key"], row["detail_args"]) == (legacy, f"server.audit.detail.{key}", args)


def test_audit_localizes_every_allowlisted_chat_and_tool_reason(make):
    core, client = make()
    for detail in ChatDrop:
        record(core, "chat_event", detail, outcome="dropped")
    for detail in REFUSAL_DETAILS:
        record(core, "tool_refused", detail, destination="mcp", outcome="refused")
    rows = get(client, "/audit", actions="chat_event,tool_refused")["items"]
    assert {row["detail"] for row in rows} == set(ChatDrop) | REFUSAL_DETAILS
    assert all(row["detail_key"].startswith("server.audit.detail.") and row["detail_args"] == {} for row in rows)


def test_audit_preserves_detail_codes_and_user_text_as_data(make):
    core, client = make()
    for action, detail, fields in (
        ("auth_failure", "setup_failed", {"target": "/auth/setup", "outcome": "refused"}),
        ("owner_delivery", "owner_delivery_pending", {}),
        ("visibility_set", "private", {}),
        ("webhook", "CoreError", {"outcome": "error"}),
        ("memory_write", "Deleted memory.", {"destination": "memory", "target": "general"}),
        ("webhook", "Created project.", {"outcome": "error"}),
    ):
        record(core, action, detail, **fields)
    rows = get(client, "/audit")["items"]
    assert [row["detail"] for row in rows] == [None, "Deleted memory.", "CoreError", "private", "owner_delivery_pending", "setup_failed"]
    assert all("detail_key" not in row and "detail_args" not in row for row in rows)


def test_audit_keeps_the_order_of_project_changes(make):
    core, client = make()
    record(core, "project_update", "Renamed project. Archived project. Set project to private.", target="fixture")
    record(core, "project_update", "Renamed project. Legacy detail.", target="fixture")
    [legacy, localized] = get(client, "/audit", action="project_update")["items"]
    assert legacy["detail"] == "Renamed project. Legacy detail."
    assert "project_change_keys" not in legacy["metadata"]
    assert "detail_key" not in legacy
    assert localized["detail"] == "Renamed project. Archived project. Set project to private."
    assert (localized["detail_key"], localized["detail_args"]) == ("server.audit.detail.projectRenamed", {})
    assert localized["metadata"]["project_change_keys"] == [
        "server.audit.detail.projectArchived", "server.audit.detail.projectPrivate",
    ]


def test_audit_reference_messages_distinguish_fallbacks_from_real_names(make):
    core, client = make()
    address, thread = "capy:captain:jam_UNKNOWN_AUDIT", "capy:thread:jam_UNKNOWN_THREAD"
    record(core, "delegate", target=address, ref=thread, destination="capy")
    record(core, "delegate", target="captain Captain (jam_UNKNOWN_AUDIT)",
           ref="thread Capy thread (jam_UNKNOWN_THREAD)", destination="capy")
    for name in (address, "Captain"):
        record(core, "route_set", target="fixture/*", destination="capy", excerpt=json.dumps({"target_name": name}))
    [name, fallback, named_refs, fallback_refs] = get(client, "/audit")["items"]
    assert name["metadata"] == {"agent": "fixture", "target_name": "Captain"}
    assert fallback["metadata"] == {
        "agent": "fixture", "target_name": "Captain",
        "target_name_key": "server.display.captain", "target_name_args": {},
    }
    assert named_refs["metadata"] == {"target_label": "Captain", "ref_label": "Capy thread"}
    assert fallback_refs["metadata"] == {
        "target_label": "Captain", "target_label_key": "server.display.captain", "target_label_args": {},
        "ref_label": "Capy thread", "ref_label_key": "server.display.capyThread", "ref_label_args": {},
    }
    assert (fallback_refs["target"], fallback_refs["ref"]) == (address, thread)
