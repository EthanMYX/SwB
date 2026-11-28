"""Build the packaged guides, Claude Code skills and Claude.ai downloads."""

import argparse
import hashlib
import io
import json
import re
import sys
import tomllib
from pathlib import Path
from zipfile import ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
DESCRIPTIONS = {
    "routine": "Follow SwB guidance when a routine wakes or receives a message.",
    "coding-agent": "Read SwB messages, report coding work and save project decisions.",
    "captain": "Coordinate work and handoffs within a SwB project.",
}
DOCS_URL = re.compile(r"https://swb\.one/docs/([a-z0-9/-]+)")
TRIGGERS = {"wake", "message", "handoff", "setup"}


def read_guide(path: Path) -> tuple[int, str]:
    match = re.fullmatch(r"---\nversion: ([1-9][0-9]*)\n---\n(.+)\n", path.read_text(encoding="utf-8"), re.DOTALL)
    if not match:
        raise ValueError(f"{path.name} must start with a positive integer version and contain guide text")
    return int(match[1]), match[2].strip() + "\n"


def trigger_sections(text: str) -> dict[str, str]:
    headings = list(re.finditer(r"^## (.+)$", text, re.MULTILINE))
    sections = {}
    for i, heading in enumerate(headings):
        trigger = heading[1].strip().lower()
        if trigger not in TRIGGERS:
            continue
        if trigger in sections:
            raise ValueError(f"Duplicate guide section: {heading[1]}")
        end = headings[i + 1].start() if i + 1 < len(headings) else len(text)
        sections[trigger] = text[:headings[0].start()] + text[heading.start():end].rstrip() + "\n"
    return sections


def docs_page(version: str, slug: str) -> str:
    docs = ROOT / "docs"
    snapshot = docs / "versions" / version
    path = (snapshot if snapshot.is_dir() else docs) / "en" / f"{slug}.mdx"
    _, metadata, body = path.read_text(encoding="utf-8").split("---\n", 2)
    title = next(line.removeprefix("title: ") for line in metadata.splitlines() if line.startswith("title: "))
    body = re.sub(r"\]\((/docs(?:/|[)#]))", r"](https://swb.one\1", body)
    return f"# {title}\n\n{body.strip()}\n"


def outputs() -> dict[Path, bytes]:
    sys.path.insert(0, str(ROOT / "src"))
    from switchboard.doc_links import rewrite_doc_links

    source = ROOT / "guides"
    baseline_version, baseline = read_guide(source / "baseline.md")
    guides = {"baseline": {"version": baseline_version, "text": baseline}}
    for role in DESCRIPTIONS:
        version, role_text = read_guide(source / f"{role}.md")
        guides[role] = {"version": version, "text": role_text, "sections": trigger_sections(role_text)}

    full_texts = {role: baseline.rstrip() + "\n\n" + guides[role]["text"] for role in DESCRIPTIONS}
    full_texts["baseline"] = baseline
    hashes = json.loads((source / "versions.json").read_text(encoding="utf-8"))
    for name, guide in guides.items():
        version = guide["version"]
        digest = hashlib.sha256(full_texts[name].encode()).hexdigest()
        history = hashes.get(name, {})
        if version != max(map(int, history), default=0) or history.get(str(version)) != digest:
            raise ValueError(f"{name} version {version} does not match guides/versions.json. "
                             f"Bump its version and record the new SHA-256: {digest}")

    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    swb_version = re.match(r"\d+\.\d+", project["version"])[0]
    pages = sorted({slug for guide in guides.values() for slug in DOCS_URL.findall(guide["text"])})
    bundle = {"guides": guides, "routine_stub": (source / "routine-stub.txt").read_text(encoding="utf-8"),
              "docs_version": swb_version, "docs": {slug: docs_page(swb_version, slug) for slug in pages}}
    files = {ROOT / "src/switchboard/guides/bundle.json": (json.dumps(bundle, ensure_ascii=False, indent=2) + "\n").encode()}
    for role, description in DESCRIPTIONS.items():
        name = f"swb-{role}"
        version = guides[role]["version"]
        text = (
            f"---\nname: {name}\ndescription: {description}\nmetadata:\n"
            f'  swb_version: "{swb_version}"\n  guide_version: "{version}"\n---\n'
            f"This skill is for SwB {swb_version} and guide version {version}.\n"
            "Call `swb_guide` when you connect and on every wake.\n"
            "Prefer its guidance when its guide or docs version differs from this skill.\n\n"
            + rewrite_doc_links(full_texts[role], version=swb_version)
        ).encode()
        member = f"{name}/SKILL.md"
        files[ROOT / "channel/skills" / member] = text
        buffer = io.BytesIO()
        with ZipFile(buffer, "w") as archive:
            archive.writestr(ZipInfo(member), text)
        files[ROOT / f"site/public/downloads/{name}.zip"] = buffer.getvalue()
    return files


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="check the committed artifacts")
    args = parser.parse_args()
    try:
        files = outputs()
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    stale = []
    for path, data in files.items():
        if path.is_file() and path.read_bytes() == data:
            continue
        if args.check:
            stale.append(str(path.relative_to(ROOT)))
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
    if stale:
        parser.exit(1, "Guide artifacts are stale. Run python scripts/build_guides.py.\n" + "\n".join(stale) + "\n")


if __name__ == "__main__":
    main()
