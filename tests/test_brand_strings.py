import ast
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "src" / "switchboard"
WORD = re.compile(r"switchboard", re.I)
LITERAL = re.compile(
    r"switchboard(?:[._/-][A-Za-z0-9_]|_|.yaml|.db|.message.created)|SWITCHBOARD_|X-Switchboard-|Switchboard-GitHub|"
    r"from switchboard|import switchboard|switchboard/[0-9]|'switchboard'|e.g. switchboard|share/switchboard|^\) switchboard$|^switchboard-$",
    re.I,
)
ALLOWED_EXACT = {"switchboard", "Switchboard"}


def visible(text: str) -> list[str]:
    if text in ALLOWED_EXACT or "SWITCHBOARD" in text and text.isupper():
        return []
    return [m.group(0) for m in WORD.finditer(LITERAL.sub("", text))]


def py_strings(path: Path):
    tree = ast.parse(path.read_text())
    docs = set()
    for n in ast.walk(tree):
        if isinstance(n, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and n.body:
            first = n.body[0]
            if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant):
                docs.add(id(first.value))
    for n in ast.walk(tree):
        if isinstance(n, ast.Constant) and isinstance(n.value, str) and id(n) not in docs:
            yield n.lineno, n.value


def test_python_strings_use_product_name():
    bad = [
        f"{p.relative_to(ROOT)}:{line}: {text[:80]!r}"
        for p in sorted(ROOT.rglob("*.py"))
        for line, text in py_strings(p)
        if visible(text)
    ]
    assert not bad, "Use SwB in visible strings:\n" + "\n".join(bad)


def test_prompts_guides_locales_use_product_name():
    files = [*(ROOT / "prompts" / "setup").glob("*.md"), *(ROOT / "guides").glob("*.json"), *(ROOT / "locales").glob("*.json")]
    bad = []
    for p in sorted(files):
        texts = [p.read_text()] if p.suffix == ".md" else [s for s in json.dumps(json.loads(p.read_text()), ensure_ascii=False).split('"')]
        bad += [f"{p.name}: {h}" for t in texts for h in visible(t)]
    assert not bad, "Use SwB in visible text:\n" + "\n".join(bad)
