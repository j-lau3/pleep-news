import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { body } from "../src/richtext.ts";
import type { Article } from "../src/news.ts";

const doc = (a: Partial<Article>, images = new Map<string, string>()) =>
  JSON.parse(body({ id: "1", title: "T", url: "https://x.y/", blocks: [], ...a }, images).build()).document.slice(1);

test("formatting, breaks, links, escapes and lists", () => {
  const [heading, paragraph, list] = doc({
    blocks: [{ text: "## Bonuses\n\nUp to **three** \\*each\\* & more  \nsee [this](https://a.b/)\n\n- one\n- **two**" }],
  });
  assert.equal(heading.l, 2);
  assert.equal(heading.c[0].t, "Bonuses");
  assert.deepEqual(paragraph.c.find((x: any) => x.t === "three").f, [[1, 0, 5]]);
  assert.equal(paragraph.c.map((x: any) => (x.e === "br" ? "\n" : x.t)).join(""), "Up to three *each* & more \nsee this".replace("more \n", "more\n"));
  assert.equal(paragraph.c.at(-1).u, "https://a.b/");
  assert.equal(list.o, false);
  assert.equal(list.c.length, 2);
});

test("images sit where the article has them; one that failed to upload is left out", () => {
  const out = doc(
    { blocks: [{ image: "a" }, { text: "x" }, { image: "b" }, { text: "y" }] },
    new Map([["b", "https://i.redd.it/b.png"]]),
  );
  assert.deepEqual(out.map((e: any) => e.mediaUrl ?? e.e), ["par", "https://i.redd.it/b.png", "par"]);
});

test("every article in the feed converts with no text lost and no markdown left over", () => {
  const letters = (s: string) => s.replace(/\]\([^)]*\)/g, "").replace(/[^\p{L}\p{N}]/gu, "");
  const text = (e: any): string => (Array.isArray(e) ? e.map(text).join("") : typeof e.c === "string" ? "" : (e.t ?? "") + (e.c ? text(e.c) : ""));
  const feed = JSON.parse(readFileSync(new URL("../../feed.json", import.meta.url), "utf8"));
  for (const a of feed.posts as Article[]) {
    const out = text(doc(a));
    assert.equal(letters(out), letters(a.blocks.map((b) => ("text" in b ? b.text : "")).join("")), a.title);
    assert.doesNotMatch(out, /\*\*|\\[*_]/, a.title);
  }
});
