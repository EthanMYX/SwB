import unittest

import tempfile
from pathlib import Path

from contracts import candidate_anchors, candidate_page, links_in, schema_breaks


STRING = {"type": "string"}
INTEGER = {"type": "integer"}
NULL = {"type": "null"}


class SchemaTests(unittest.TestCase):
    def test_adding_an_optional_field_is_compatible(self):
        old = {"type": "object", "properties": {"name": STRING}}
        self.assertEqual(schema_breaks(old, {**old, "properties": {"name": STRING, "count": INTEGER}}), [])

    def test_removed_and_newly_required_fields_break_old_calls(self):
        old = {"type": "object", "properties": {"name": STRING, "count": INTEGER}}
        new = {"type": "object", "properties": {"count": INTEGER}, "required": ["count"]}
        self.assertEqual(schema_breaks(old, new), ["$.name removed", "$.count became required"])

    def test_types_can_broaden_but_not_narrow(self):
        for old, new in ((INTEGER, {"type": "number"}), (STRING, {"anyOf": [STRING, NULL]})):
            self.assertEqual(schema_breaks(old, new), [])
            self.assertIn("$ narrowed type", schema_breaks(new, old))
        self.assertEqual(schema_breaks({"type": ["string", "null"]}, {"anyOf": [STRING, NULL]}), [])

    def test_nested_references_and_enum_narrowing(self):
        def model(choices):
            return {"$defs": {"Entry": {"enum": choices}}, "type": "array", "items": {"$ref": "#/$defs/Entry"}}

        self.assertEqual(schema_breaks(model(["a", "b"]), model(["a"])), ["$.items narrowed allowed values"])

    def test_exclusive_alternatives_must_not_overlap(self):
        self.assertEqual(schema_breaks(STRING, {"oneOf": [STRING, INTEGER]}), [])
        self.assertIn("$ changed exclusive alternatives", schema_breaks(STRING, {"oneOf": [STRING, {}]}))


class DocumentationTests(unittest.TestCase):
    def test_json_strings_are_scanned_after_decoding(self):
        payload = {"steps": [{"text": "Read https://swb.one/prompts/grok.md.\n\nThen sign in."}]}
        self.assertEqual(list(links_in(payload)), ["https://swb.one/prompts/grok.md"])

    def test_anchors_and_prompt_urls_are_preserved(self):
        text = "See https://swb.one/docs/deploy#docker-compose&swb=http%3A%2F%2Flocalhost. " \
               "Then read https://swb.one/prompts/deploy.md."
        self.assertEqual(list(links_in(text)), [
            "https://swb.one/docs/deploy#docker-compose",
            "https://swb.one/prompts/deploy.md",
        ])


class CandidateDocsTests(unittest.TestCase):
    def test_new_pages_resolve_in_the_candidate_tree(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            page = root / "docs" / "en" / "setup" / "amp.mdx"
            page.parent.mkdir(parents=True)
            page.write_text("## Connect Amp [#connect]\n")
            localized = root / "docs" / "ja" / "setup" / "index.mdx"
            localized.parent.mkdir(parents=True)
            localized.write_text("# Setup\n")
            prompt = root / "src" / "switchboard" / "prompts" / "setup" / "amp.md"
            prompt.parent.mkdir(parents=True)
            prompt.write_text("Connect Amp.\n")
            self.assertEqual(candidate_page(root, "/docs/setup/amp"), page)
            self.assertEqual(candidate_anchors(page), {"connect"})
            self.assertEqual(candidate_page(root, "/docs/v1.0/setup/amp"), page)
            self.assertEqual(candidate_page(root, "/ja/docs/setup"), localized)
            self.assertEqual(candidate_page(root, "/prompts/amp.md"), prompt)
            self.assertIsNone(candidate_page(root, "/docs/setup/missing"))
            self.assertIsNone(candidate_page(root, "/docs/../../etc/passwd"))
