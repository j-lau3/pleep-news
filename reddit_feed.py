#!/usr/bin/env python3
"""
Writes feed.json: the newest official Pokémon Sleep news posts as Reddit markdown,
for the Reddit app to poll. Reading and parsing the site stays in news_to_discord.py;
this only turns its parts into Reddit's flavor of markdown.

    python3 reddit_feed.py             # update feed.json
    python3 reddit_feed.py --dry-run   # print the posts instead of writing
    python3 reddit_feed.py --rebuild   # re-read every post, not only the new ones

feed.json: {"version": 1, "posts": [{"id", "title", "url", "category", "date", "blocks"}]},
in the site's order (newest first). "blocks" is the article in page order, each either
{"text": markdown} or {"image": url}, so images can be placed where the site has them.
"""
import argparse
import json
import re
import sys
from pathlib import Path

from news_to_discord import LIST, PAGES, POST, fetch, parse_listing, parse_post, unique

FEED = Path(__file__).resolve().parent / "feed.json"
VERSION = 1
SIZE = 15

_LIST_ITEM = re.compile(r"(?:[-*+]|\d+\.) ")


def _join(lines: list[str]) -> str:
    """Reddit runs plain consecutive lines together, and a list needs a blank line
    on either side of it."""
    out = lines[0]
    for before, line in zip(lines, lines[1:]):
        if not before or not line:
            gap = "\n"
        elif _LIST_ITEM.match(before) and _LIST_ITEM.match(line):
            gap = "\n"
        elif _LIST_ITEM.match(before) or _LIST_ITEM.match(line) or before.startswith("#"):
            gap = "\n\n"
        else:
            gap = "  \n"  # two spaces: a line break inside the paragraph
        out += gap + line
    return out


def to_reddit(md: str) -> str:
    """One text part, from Discord's markdown to Reddit's."""
    md = md.replace("**__", "**").replace("__**", "**")  # bold-underline is the Discord server's style
    md = re.sub(r"\]\(<([^>]*)>\)", r"](\1)", md)  # <> only stops Discord's link previews
    # Reddit reads ^ as superscript. Links keep theirs: a backslash would break the URL.
    md = "".join(piece if n % 2 else piece.replace("^", "\\^")
                 for n, piece in enumerate(re.split(r"(\]\([^)]*\)|<https?://[^>]*>)", md)))
    lines = [re.sub(r"^\\(\d+)\. ", r"\1\\. ", l) for l in md.split("\n")]  # the dot takes the escape, not the digit
    return _join(lines)


def to_blocks(parts: list[tuple[str, str]]) -> list[dict]:
    """The article in page order, with neighboring text parts merged into one block."""
    blocks = []
    for kind, value in parts:
        if kind == "image":
            blocks.append({"image": value})
            continue
        text = to_reddit(value)
        if blocks and "text" in blocks[-1]:
            before = blocks[-1]["text"]
            same_list = _LIST_ITEM.match(before.rsplit("\n", 1)[-1]) and _LIST_ITEM.match(text)
            blocks[-1]["text"] = before + ("\n" if same_list else "\n\n") + text
        else:
            blocks.append({"text": text})
    return blocks


def entry(post_id: str, post: dict) -> dict:
    return {"id": post_id, "title": post["title"], "url": POST.format(post_id),
            "category": post["category"], "date": post["date"], "blocks": to_blocks(post["parts"])}


def build(listed: list[dict], known: dict[str, dict], read) -> tuple[list[dict], int]:
    """The feed's posts and how many could not be read. Known posts are reused; one
    that fails is left out and tried again next run, without holding up the rest."""
    posts, failed = [], 0
    for p in listed[:SIZE]:
        if p["id"] in known:
            posts.append(known[p["id"]])
            continue
        try:
            posts.append(entry(p["id"], read(p["id"])))
        except Exception as e:
            failed += 1
            print(f"::warning::left out of feed.json, retrying next run: {p['title']}: {e}")
    return posts, failed


def load_known() -> dict[str, dict]:
    if not FEED.exists():
        return {}
    feed = json.loads(FEED.read_text(encoding="utf-8"))
    return {p["id"]: p for p in feed["posts"]} if feed.get("version") == VERSION else {}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="print instead of writing feed.json")
    ap.add_argument("--rebuild", action="store_true", help="re-read every post, not only the new ones")
    args = ap.parse_args()
    listed = []
    for n in range(1, PAGES + 1):
        listed += parse_listing(fetch(LIST.format(n)))
    listed = unique(listed)
    known = {} if args.rebuild else load_known()
    posts, failed = build(listed, known, lambda pid: parse_post(fetch(POST.format(pid))))
    if not posts:
        print("no posts for the feed (layout changed?)", file=sys.stderr)
        return 1
    if args.dry_run:
        for p in posts:
            print(f"===== {p['title']}\n{p['url']}\n")
            for b in p["blocks"]:
                print(b.get("text") or f"[image] {b['image']}", end="\n\n")
        return 0
    FEED.write_text(json.dumps({"version": VERSION, "posts": posts}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"feed.json: {len(posts)} posts, {sum(p['id'] not in known for p in posts)} new, {failed} failed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
