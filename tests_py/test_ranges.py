from __future__ import annotations

import unittest

from api.ranges import format_ranges, parse_ranges


class RangesTest(unittest.TestCase):
    def test_simple_ranges_and_pages(self) -> None:
        self.assertEqual(parse_ranges("1-3,5", 10), [0, 1, 2, 4])
        self.assertEqual(parse_ranges("3", 5), [2])
        self.assertEqual(parse_ranges("1, 1, 2", 5), [0, 0, 1])
        self.assertEqual(parse_ranges("1,1,2", 5, unique=True), [0, 1])

    def test_open_ranges_odd_even_all(self) -> None:
        self.assertEqual(parse_ranges("3-", 5), [2, 3, 4])
        self.assertEqual(parse_ranges("-2", 5), [0, 1])
        self.assertEqual(parse_ranges("odd", 5), [0, 2, 4])
        self.assertEqual(parse_ranges("even", 5), [1, 3])
        self.assertEqual(parse_ranges("all", 3), [0, 1, 2])
        self.assertEqual(parse_ranges("", 3), [0, 1, 2])

    def test_clamps_out_of_range(self) -> None:
        self.assertEqual(parse_ranges("9", 3), [2])
        self.assertEqual(parse_ranges("1-99", 3), [0, 1, 2])

    def test_rejects_garbage(self) -> None:
        with self.assertRaisesRegex(Exception, "Plage de pages invalide"):
            parse_ranges("abc", 3)

    def test_formats_ranges(self) -> None:
        self.assertEqual(format_ranges([1, 2, 3, 5]), "1-3, 5")
        self.assertEqual(format_ranges([4]), "4")
        self.assertEqual(format_ranges([]), "")


if __name__ == "__main__":
    unittest.main()
