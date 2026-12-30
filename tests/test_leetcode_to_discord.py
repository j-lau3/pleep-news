import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import leetcode_to_discord as lc


def daily(date="2026-12-30", **question):
    return {"date": date, "link": "/problems/kth-distinct-string-in-an-array/", "question": {
        "questionFrontendId": "2053", "title": "Kth Distinct String in an Array", "difficulty": "Easy",
        "acRate": 82.4496, "isPaidOnly": False, "topicTags": [{"name": "Array"}, {"name": "Hash Table"}], **question}}


class Message(unittest.TestCase):
    def test_format(self):
        with mock.patch.dict(os.environ, {"LEETCODE_PING_ROLE_ID": ""}):
            m = lc.to_message(daily())
        self.assertEqual(m["content"], "## LeetCode Daily: Dec 30")
        self.assertEqual(m["allowed_mentions"], {"parse": []})
        e = m["embeds"][0]
        self.assertEqual(e["title"], "2053. Kth Distinct String in an Array")
        self.assertEqual(e["url"], "https://leetcode.com/problems/kth-distinct-string-in-an-array/")
        self.assertEqual(e["description"], "**Easy** · 82.4% acceptance\nTopics: ||Array, Hash Table||\n"
                                           "Next problem <t:1798675200:R>")  # 2026-12-31 00:00 UTC

    def test_pings_only_the_role(self):
        with mock.patch.dict(os.environ, {"LEETCODE_PING_ROLE_ID": "123"}):
            m = lc.to_message(daily())
        self.assertTrue(m["content"].endswith("\n<@&123>"))
        self.assertEqual(m["allowed_mentions"], {"parse": [], "roles": ["123"]})

    def test_premium_without_topics(self):
        text = lc.to_message(daily(isPaidOnly=True, topicTags=[]))["embeds"][0]["description"]
        self.assertIn("Premium", text)
        self.assertNotIn("Topics", text)


class Run(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.state = Path(tmp.name) / "s" / "last_posted"
        self.send = mock.Mock()
        for p in (mock.patch.object(lc, "STATE", self.state), mock.patch.object(lc, "send", self.send),
                  mock.patch.dict(os.environ, {"LEETCODE_WEBHOOK_URL": "https://example.test/hook"})):
            p.start()
            self.addCleanup(p.stop)

    def run_on(self, date, *argv):
        with mock.patch.object(lc, "fetch_daily", return_value=daily(date)):
            return lc.main(list(argv))

    def test_once_per_problem(self):
        for date in ("2026-12-30", "2026-12-30", "2026-12-31", "2026-12-30", "2027-01-01"):
            self.assertEqual(self.run_on(date), 0)
        self.assertEqual(self.send.call_count, 3)  # the repeat and the stale date send nothing

    def test_force_reposts(self):
        self.run_on("2026-12-30")
        self.run_on("2026-12-30", "--force")
        self.assertEqual(self.send.call_count, 2)

    def test_failed_send_is_retried(self):
        self.send.side_effect = RuntimeError("Discord 500")
        with self.assertRaises(RuntimeError):
            self.run_on("2026-12-30")
        self.assertFalse(self.state.exists())

    def test_dry_run_sends_nothing(self):
        self.run_on("2026-12-30", "--dry-run")
        self.send.assert_not_called()
        self.assertFalse(self.state.exists())


if __name__ == "__main__":
    unittest.main()
