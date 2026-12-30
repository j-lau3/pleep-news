#!/usr/bin/env python3
"""
LeetCode's daily challenge, posted once a day into a Discord channel.

LeetCode switches to the next problem at 00:00 UTC. Each run asks for the current
one and posts it unless the state file says that date already went out, so the
schedule can fire often and late without repeating or skipping a day.

Secret: LEETCODE_WEBHOOK_URL. Variable (optional): LEETCODE_PING_ROLE_ID.

    python3 leetcode_to_discord.py              # post today's problem if not posted yet
    python3 leetcode_to_discord.py --dry-run    # print what would be sent
    python3 leetcode_to_discord.py --force      # post it even if it already went out
"""
import argparse
import json
import os
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from news_to_discord import AGENT, escape, send

SITE = "https://leetcode.com"
STATE = Path(__file__).resolve().parent / ".leetcode" / "last_posted"
QUERY = """{ activeDailyCodingChallengeQuestion { date link question {
  questionFrontendId title difficulty acRate isPaidOnly topicTags { name } } } }"""
COLORS = {"Easy": 0x00B8A3, "Medium": 0xFFC01E, "Hard": 0xFF375F}  # LeetCode's own


def fetch_daily() -> dict:
    req = urllib.request.Request(SITE + "/graphql", data=json.dumps({"query": QUERY}).encode(),
                                 headers={"Content-Type": "application/json", "User-Agent": AGENT})
    with urllib.request.urlopen(req, timeout=30) as resp:
        body = json.load(resp)
    daily = (body.get("data") or {}).get("activeDailyCodingChallengeQuestion")
    if not daily:
        raise RuntimeError(f"LeetCode returned no daily challenge: {str(body)[:300]}")
    return daily


def to_message(daily: dict) -> dict:
    """The webhook payload. Topics are spoilered: they often give the approach away."""
    q = daily["question"]
    ends = datetime.fromisoformat(daily["date"]).replace(tzinfo=timezone.utc) + timedelta(days=1)
    lines = [f"**{q['difficulty']}** · {q['acRate']:.1f}% acceptance" + (" · 🔒 Premium" if q["isPaidOnly"] else "")]
    if q["topicTags"]:
        lines.append("Topics: ||" + ", ".join(escape(t["name"]) for t in q["topicTags"]) + "||")
    lines.append(f"Next problem <t:{int(ends.timestamp())}:R>")
    role = os.environ.get("LEETCODE_PING_ROLE_ID", "").strip()
    role = role if role.isdigit() else None
    return {
        "content": f"## LeetCode Daily: {ends - timedelta(days=1):%b %-d}" + (f"\n<@&{role}>" if role else ""),
        "embeds": [{
            "title": f"{q['questionFrontendId']}. {escape(q['title'])}",
            "url": SITE + daily["link"],
            "description": "\n".join(lines),
            "color": COLORS.get(q["difficulty"], 0x808080),
        }],
        "allowed_mentions": {"parse": [], "roles": [role]} if role else {"parse": []},
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="print instead of posting")
    ap.add_argument("--force", action="store_true", help="post even if today's already went out")
    args = ap.parse_args(argv)
    webhook = os.environ.get("LEETCODE_WEBHOOK_URL")
    if not webhook and not args.dry_run:
        print("LEETCODE_WEBHOOK_URL is not set (use --dry-run to preview)", file=sys.stderr)
        return 1

    daily = fetch_daily()
    if args.dry_run:
        print(json.dumps(to_message(daily), indent=2, ensure_ascii=False))
        return 0
    last = STATE.read_text().strip() if STATE.exists() else ""
    # <= and not ==: a stale cached answer just after midnight must not repost yesterday's.
    if daily["date"] <= last and not args.force:
        print(f"{daily['date']} already posted")
        return 0
    send(webhook, to_message(daily))
    STATE.parent.mkdir(exist_ok=True)
    STATE.write_text(daily["date"] + "\n")
    print(f"posted {daily['date']}: {daily['question']['title']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
