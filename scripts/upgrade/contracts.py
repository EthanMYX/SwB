import json
import re
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import unquote, urljoin, urlsplit, urlunsplit

import httpx


class Failure(Exception):
    """A failure whose message contains only safe diagnostic text."""


def require(condition, message):
    if not condition:
        raise Failure(message)


def schema_breaks(old, new):
    all_types = {"null", "boolean", "integer", "number", "string", "array", "object"}

    def values(schema):
        if isinstance(schema, dict):
            return [schema["const"]] if "const" in schema else schema.get("enum")

    def types(schema):
        names = schema.get("type")
        out = set(names) if isinstance(names, list) else {names} if names else all_types.copy()
        if "number" in out:
            out.add("integer")
        if (choices := values(schema)) is not None:
            choices_types = {kind for value in choices for kind, pytype in (
                ("null", type(None)), ("boolean", bool), ("integer", int), ("number", float),
                ("string", str), ("array", list), ("object", dict),
            ) if type(value) is pytype}
            out &= choices_types
        return out

    def expand(schema, root):
        if isinstance(schema, dict) and "$ref" in schema:
            ref = schema["$ref"]
            require(ref.startswith("#/"), "Expected a local schema reference")
            target = root
            for segment in ref[2:].split("/"):
                target = target[segment.replace("~1", "/").replace("~0", "~")]
            return {**target, **{k: v for k, v in schema.items() if k != "$ref"}}
        return schema

    def branches(schema):
        if isinstance(schema, dict):
            for keyword in ("anyOf", "oneOf"):
                if keyword in schema:
                    base = {k: v for k, v in schema.items() if k != keyword}
                    return [{**base, **part} for part in schema[keyword]], keyword
            if isinstance(schema.get("type"), list):
                return [{**schema, "type": name} for name in schema["type"]], "anyOf"
        return [schema], None

    def disjoint(a, b):
        a, b = expand(a, new), expand(b, new)
        if a is False or b is False:
            return True
        if a is True or b is True:
            return False
        if not types(a) & types(b):
            return True
        av, bv = values(a), values(b)
        if av is not None and bv is not None and not set(map(key_for, av)) & set(map(key_for, bv)):
            return True
        for name in set(a.get("required", ())) & set(b.get("required", ())):
            ap, bp = a.get("properties", {}), b.get("properties", {})
            if name in ap and name in bp:
                av, bv = values(ap[name]), values(bp[name])
                if av is not None and bv is not None and not set(map(key_for, av)) & set(map(key_for, bv)):
                    return True
        return False

    def compare(a, b, path, seen):
        if a == b and (old == new or not isinstance(a, dict) or "$ref" not in json.dumps(a)):
            return []
        if b is True or a is False:
            return []
        if b is False:
            return [f"{path} rejects former values"]
        a, b = expand(a, old), expand(b, new)
        key = (json.dumps(a, sort_keys=True), json.dumps(b, sort_keys=True))
        if key in seen:
            return []
        seen = seen | {key}
        aa, ak = branches(a)
        bb, bk = branches(b)
        if ak or bk:
            violations = [min((compare(x, y, path, seen) for y in bb), key=len,
                              default=[f"{path} rejects former alternatives"]) for x in aa]
            issues = [item for violation in violations for item in violation]
            if (bk == "oneOf" and (ak != bk or set(map(key_for, aa)) != set(map(key_for, bb)))
                    and not all(disjoint(x, y) for i, x in enumerate(bb) for y in bb[i + 1:])):
                issues.append(f"{path} changed exclusive alternatives")
            return issues

        a = {} if a is True else a
        issues = [f"{path} narrowed type"] if types(a) - types(b) else []
        av, bv = values(a), values(b)
        if bv is not None and (av is None or set(map(key_for, av)) - set(map(key_for, bv))):
            issues.append(f"{path} narrowed allowed values")
        ap, bp = a.get("properties", {}), b.get("properties", {})
        issues.extend(f"{path}.{key} removed" for key in sorted(ap.keys() - bp.keys()))
        issues.extend(f"{path}.{key} became required" for key in sorted(set(b.get("required", ())) - set(a.get("required", ()))))
        for name in sorted(ap.keys() & bp.keys()):
            issues.extend(compare(ap[name], bp[name], f"{path}.{name}", seen))
        for name in ("additionalProperties", "items"):
            if name in b:
                issues.extend(compare(a.get(name, True), b[name], f"{path}.{name}", seen))
        for name in ("minimum", "exclusiveMinimum", "minLength", "minItems", "minProperties", "minContains"):
            if name in b and (name not in a or b[name] > a[name]):
                issues.append(f"{path} tightened {name}")
        for name in ("maximum", "exclusiveMaximum", "maxLength", "maxItems", "maxProperties", "maxContains"):
            if name in b and (name not in a or b[name] < a[name]):
                issues.append(f"{path} tightened {name}")
        for name in ("pattern", "format", "multipleOf", "allOf", "not", "if", "then", "else", "contains",
                     "dependentRequired", "dependentSchemas", "propertyNames", "patternProperties", "prefixItems",
                     "unevaluatedProperties", "unevaluatedItems"):
            if name in b and b[name] != a.get(name):
                issues.append(f"{path} added or changed {name}")
        if b.get("uniqueItems") and not a.get("uniqueItems"):
            issues.append(f"{path} now requires unique items")
        return issues

    def key_for(value):
        return json.dumps(value, sort_keys=True)

    return list(dict.fromkeys(compare(old, new, "$", set())))


DOC_LINK = re.compile(r"https://(?:www\.)?swb\.one/(?:docs|prompts)(?:/[^\s<>()\[\]\"'`”’]*)?", re.I)
DOC_HOSTS = {"swb.one", "www.swb.one"}


def links_in(value):
    if isinstance(value, dict):
        for child in value.values():
            yield from links_in(child)
        return
    if isinstance(value, list):
        for child in value:
            yield from links_in(child)
        return
    if not isinstance(value, str):
        return
    for match in DOC_LINK.finditer(value):
        url = urlsplit(match[0].rstrip(".,;:!?…。，、；：！？"))
        fragment = url.fragment.split("&", 1)[0]
        if fragment.startswith("swb="):
            fragment = ""
        yield urlunsplit((url.scheme, url.netloc, url.path, "", fragment))


class HTML(HTMLParser):
    def __init__(self):
        super().__init__()
        self.anchors = set()

    def handle_starttag(self, tag, attrs):
        self.anchors.update(value for key, value in attrs if key == "id" or key == "name" and tag == "a")


LOCALES = {"de", "es", "fr", "ja", "ko", "zh-Hans", "zh-Hant"}
HEADING_ID = re.compile(r"^#+ .*\[#([A-Za-z0-9_-]+)\]\s*$", re.M)


def candidate_page(root, path):
    parts = [part for part in path.split("/") if part]
    if any(part in (".", "..") for part in parts):
        return None
    if parts[:1] == ["prompts"] and len(parts) == 2 and parts[1].endswith(".md"):
        page = root / "src" / "switchboard" / "prompts" / "setup" / parts[1]
        return page if page.is_file() else None
    locale = parts.pop(0) if parts[:1] and parts[0] in LOCALES else "en"
    if parts[:1] != ["docs"]:
        return None
    if len(parts) > 1 and re.fullmatch(r"v[0-9]+\.[0-9]+", parts[1]):
        del parts[1]
    base = root / "docs" / locale / Path(*parts[1:]) if parts[1:] else root / "docs" / locale / "index"
    for page in (base.with_suffix(".mdx"), base / "index.mdx"):
        if page.is_file():
            return page
    return None


def candidate_anchors(page):
    return set(HEADING_ID.findall(page.read_text(encoding="utf-8"))) if page.suffix == ".mdx" else set()


def verify_docs(links, check, root=None):
    with httpx.Client(timeout=15, follow_redirects=False, headers={"User-Agent": "SwB-upgrade-check/1"}) as client:
        pages = {}

        def visit(link):
            target = urlsplit(link)
            url = target._replace(fragment="").geturl()
            if url not in pages:
                address = url
                for _ in range(6):
                    parts = urlsplit(address)
                    require(parts.scheme == "https" and parts.netloc in DOC_HOSTS,
                            "Documentation redirected away from the SwB documentation host")
                    response = client.get(address)
                    if response.is_redirect and response.headers.get("location"):
                        address = urljoin(address, response.headers["location"])
                        continue
                    if response.status_code == 404 and root and (local := candidate_page(root, parts.path)):
                        pages[url] = candidate_anchors(local)
                        break
                    require(response.status_code == 200, f"Documentation returned HTTP {response.status_code}")
                    page = HTML()
                    page.feed(response.text)
                    pages[url] = page.anchors
                    break
                else:
                    raise Failure("Too many documentation redirects")
            require(not target.fragment or unquote(target.fragment) in pages[url], "Documentation anchor is missing")

        for link in sorted(set(links)):
            target = urlsplit(link)
            name = target.path + (f"#{target.fragment}" if target.fragment else "")
            check(f"docs {name}", lambda: visit(link))
