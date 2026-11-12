from __future__ import annotations

import unittest

from api.catalog import TOOLS, TOOL_BY_ID, default_options
from api.tools import HANDLERS, missing_handlers


class CatalogTest(unittest.TestCase):
    def test_unique_ids_and_handlers(self) -> None:
        self.assertEqual(len({tool.id for tool in TOOLS}), len(TOOLS))
        self.assertEqual(missing_handlers(), [])
        for tool in TOOLS:
            self.assertIn(tool.id, HANDLERS)

    def test_metadata_is_consistent(self) -> None:
        for tool in TOOLS:
            self.assertTrue(tool.accept, f"no accepted format for {tool.id}")
            self.assertTrue(all(ext.isalnum() and ext.islower() for ext in tool.accept))
            self.assertIs(TOOL_BY_ID[tool.id], tool)
            if tool.max_files is not None:
                self.assertGreaterEqual(tool.max_files, tool.min_files)

    def test_option_defaults_and_visibility(self) -> None:
        for tool in TOOLS:
            option_ids = {option.id for option in tool.options}
            defaults = default_options(tool)
            for option in tool.options:
                self.assertIn(option.id, defaults)
                self.assertTrue(option.label.get("fr") and option.label.get("en"))
                if option.visible_if:
                    self.assertIn(option.visible_if["id"], option_ids)

    def test_every_category_is_populated(self) -> None:
        categories = {tool.category for tool in TOOLS}
        self.assertEqual(categories, {"organize", "optimize", "convert", "edit", "security", "image"})

    def test_signature_tools(self) -> None:
        self.assertEqual(TOOL_BY_ID["pdf-to-jpg"].accept[0], "pdf")
        self.assertIn("ico", TOOL_BY_ID["image-convert"].accept)
        self.assertIn("heic", TOOL_BY_ID["image-convert"].accept)
        self.assertIn("svg", TOOL_BY_ID["image-convert"].accept)


if __name__ == "__main__":
    unittest.main()
