"""Discord markdown -> Reddit markdown, and which posts the feed reads again."""
import contextlib
import io
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import reddit_feed as feed


class MarkdownTests(unittest.TestCase):
    def test_bold_underline_becomes_bold(self):
        self.assertEqual(feed.to_reddit("more **__Ghost-type__**!"), "more **Ghost-type**!")

    def test_links_lose_the_preview_brackets(self):
        self.assertEqual(feed.to_reddit("See [this](<https://a.b/c^d>) or <https://e.f/g^h>, 2^3"),
                         "See [this](https://a.b/c^d) or <https://e.f/g^h>, 2\\^3")

    def test_line_breaks_survive(self):
        self.assertEqual(feed.to_reddit("one\ntwo"), "one  \ntwo")

    def test_lists_get_blank_lines_around_them(self):
        self.assertEqual(feed.to_reddit("Contents:\n- a\n- b\nNote: c"), "Contents:\n\n- a\n- b\n\nNote: c")

    def test_literal_number_at_a_line_start(self):
        self.assertEqual(feed.to_reddit("\\2. not a list"), "2\\. not a list")


class BlockTests(unittest.TestCase):
    def test_images_keep_their_place_and_text_merges(self):
        self.assertEqual(
            feed.to_blocks([("image", "u1"), ("text", "## H"), ("text", "- a"), ("text", "- b"), ("image", "u2"), ("text", "end")]),
            [{"image": "u1"}, {"text": "## H\n\n- a\n- b"}, {"image": "u2"}, {"text": "end"}])


class BuildTests(unittest.TestCase):
    def test_reads_only_new_posts_and_a_failure_does_not_hold_up_the_rest(self):
        read = []

        def reader(pid):
            read.append(pid)
            if pid == "2":
                raise ValueError("bad page")
            return {"title": "T" + pid, "category": "", "date": "", "parts": [("text", "x")]}

        with contextlib.redirect_stdout(io.StringIO()):
            posts, failed = feed.build([{"id": i, "title": i} for i in "123"], {"3": {"id": "3"}}, reader)
        self.assertEqual((read, [p["id"] for p in posts], failed), (["1", "2"], ["1", "3"], 1))

    def test_size(self):
        listed = [{"id": str(i), "title": ""} for i in range(40)]
        posts, _ = feed.build(listed, {p["id"]: p for p in listed}, None)
        self.assertEqual(len(posts), feed.SIZE)


if __name__ == "__main__":
    unittest.main()
