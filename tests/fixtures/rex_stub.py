import json
import os
import sys

state = json.loads(open(os.environ["REX_STUB_STATE"], encoding="utf-8").read())
args = sys.argv[1:]
stdin = sys.stdin.read() if sys.stdin is not None and not sys.stdin.isatty() else ""
with open(os.environ["REX_STUB_LOG"], "a", encoding="utf-8") as log:
    log.write(json.dumps({"argv": args, "stdin": stdin}) + "\n")
flags = {}
rest = []
for arg in args:
    if arg.startswith("--") and "=" in arg:
        key, value = arg[2:].split("=", 1)
        flags[key] = value
    else:
        rest.append(arg)
if rest == ["version", "--json"]:
    print(state.get("version", '{"api_revision": 24}'))
    sys.exit(state.get("version_exit", 0))
host = state["hosts"].get(flags.get("server", ""))
if host is None:
    print("Error: connecting to Rex server", file=sys.stderr)
    sys.exit(4)
sessions = host["sessions"]
blocks = {block["block_id"]: (session, block) for session in sessions for block in session["blocks"]}
if rest == ["ls", "--json"]:
    print(json.dumps({"sessions": [{"session_id": s["session_id"], "label": s.get("label", "")} for s in sessions]}))
elif rest == ["block", "ls", "--json"]:
    match = [s for s in sessions if s["session_id"] == flags.get("session")]
    if not match:
        sys.exit(3)
    print(json.dumps({"blocks": [{k: v for k, v in b.items() if k != "process"} for b in match[0]["blocks"]]}))
elif rest == ["block", "call", "process"]:
    if flags.get("block") not in blocks:
        sys.exit(3)
    print(json.dumps(blocks[flags["block"]][1].get("process", {})))
elif rest == ["api", "call", "block.event", "-"]:
    event = json.loads(stdin)
    found = blocks.get(event["block_id"])
    if not found or found[0]["session_id"] != event["session_id"]:
        sys.exit(3)
    print("{}")
elif rest == ["send"]:
    if flags.get("block") not in blocks:
        sys.exit(3)
else:
    sys.exit(2)
