"""Load the generated guides and select guidance for an authenticated caller."""

from __future__ import annotations

import json
from functools import cache
from importlib.resources import files
from typing import TYPE_CHECKING, Any, Literal

from .doc_links import docs_version, rewrite_doc_links
from .projects import ProjectError

if TYPE_CHECKING:
    from .agents import Agents
    from .auth import Principal
    from .projects import Projects

GuideRole = Literal["routine", "coding-agent", "captain"]
GuideTrigger = Literal["wake", "message", "handoff", "setup"]
CAPTAIN_AGENTS = frozenset({"capy", "capy-captain", "coordinator"})
CODING_AGENTS = frozenset({"coding-agent", "claude-code", "codex", "gemini-cli", "goose", "opencode", "cline", "kiro", "qwen-code", "dsh", "amp"})


@cache
def guide_bundle() -> dict[str, Any]:
    return json.loads(files("switchboard").joinpath("guides", "bundle.json").read_text(encoding="utf-8"))


def routine_stub(agent: str, project: str) -> str:
    return guide_bundle()["routine_stub"].strip().replace("<agent>", agent).replace("<project>", project)


def guide_role(p: Principal, agents: Agents) -> GuideRole:
    """Honor SwB's registry, then recognize standard paired or configured agent names."""
    registered = agents.specs.get(p.source)
    if registered and registered.guide_role:
        return registered.guide_role
    if p.source in CAPTAIN_AGENTS:
        return "captain"
    if p.source in CODING_AGENTS:
        return "coding-agent"
    return "routine"


def guide_project(p: Principal, projects: Projects) -> str | None:
    if p.kind == "connect" and p.project:
        slug = p.project.strip().lower().removeprefix("project:")
    else:
        scopes = p.scopes or ()
        slugs = {scope.removeprefix("project:") for scope in scopes if scope.startswith("project:")}
        if "*" in scopes or len(slugs) != 1:
            return None
        (slug,) = slugs
    if not p.allows_routing_scope(f"project:{slug}"):
        return None
    try:
        project = projects.get(slug)
    except ProjectError:
        return None
    return project.slug if not project.private or p.allows_private_memory(project.scope) else None


def guide_for(p: Principal, agents: Agents, projects: Projects, public_url: str | None,
              trigger: GuideTrigger, include_docs: bool) -> dict[str, Any]:
    bundle = guide_bundle()
    role = guide_role(p, agents)
    guide = bundle["guides"][role]
    version = docs_version()
    baseline = bundle["guides"]["baseline"]["text"].rstrip()
    role_text = guide["sections"].get(trigger, guide["text"])
    out = {"role": role, "trigger": trigger, "version": guide["version"], "project": guide_project(p, projects),
           "docs_version": version, "text": rewrite_doc_links(f"{baseline}\n\n{role_text}", public_url)}
    if include_docs:
        pages = bundle["docs"] if bundle["docs_version"] == version else {}
        out["docs"] = {slug: rewrite_doc_links(text, public_url) for slug, text in pages.items()}
    return out
