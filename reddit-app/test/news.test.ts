import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_TRIES, poll, postNewest, RETRY_AFTER, type Article, type Deps, type Entry } from "../src/news.ts";

console.error = () => {};
const article = (id: string, title = `Article ${id}`): Article => ({ id, title, url: "https://x.y/" + id, blocks: [] });

/** Feed newest first; "old" is always recorded, so runs aren't first runs. */
function setup(feed: Article[], entries: Record<string, Entry> = { old: { state: "skipped" } }) {
  const s = {
    clock: 1_000_000_000, entries, feed, submitted: [] as string[], images: [] as boolean[],
    settings: { enabled: true, bundles: true }, fail: (_: Article) => false, live: [] as { title: string; at: number }[],
  };
  const deps: Deps = {
    now: () => s.clock,
    settings: async () => s.settings,
    feed: async () => s.feed,
    entries: async () => structuredClone(s.entries),
    save: async (e) => void Object.assign(s.entries, e),
    findPost: async (title, since) => (s.live.some((p) => p.title === title && p.at >= since) ? "t3_found" : undefined),
    submit: async (a, withImages) => {
      s.images.push(withImages);
      if (s.fail(a)) throw new Error("no");
      s.submitted.push(a.id);
      return "t3_" + a.id;
    },
  };
  return { s, deps };
}

test("the first run records and posts nothing", async () => {
  const { s, deps } = setup([article("2"), article("1")], {});
  await poll(deps);
  await poll(deps);
  assert.deepEqual(s.submitted, []);
});

test("new articles go out oldest first, one a run, once each", async () => {
  const { s, deps } = setup([article("2"), article("1"), article("old")]);
  await poll(deps);
  assert.deepEqual(s.submitted, ["1"]);
  await poll(deps);
  await poll(deps);
  assert.deepEqual(s.submitted, ["1", "2"]);
});

test("a failing article waits an hour, lets others through, ends without images, then is skipped", async () => {
  const { s, deps } = setup([article("2"), article("1")]);
  s.fail = (a) => a.id === "1";
  await poll(deps);
  await poll(deps);
  assert.deepEqual(s.submitted, ["2"]);
  assert.deepEqual(s.images, [true, true]); // no second try for "1" yet
  for (let n = 0; n < MAX_TRIES; n++) {
    s.clock += RETRY_AFTER;
    await poll(deps);
  }
  assert.deepEqual(s.images, [true, true, true, false]);
  assert.deepEqual(s.entries["1"], { state: "skipped" });
});

test("a post made by an interrupted try is found, not repeated", async () => {
  const { s, deps } = setup([article("1")]);
  s.fail = (a) => (s.live.push({ title: a.title, at: s.clock }), true); // went through, but the reply was lost
  await poll(deps);
  s.fail = () => false;
  s.clock += RETRY_AFTER;
  await poll(deps);
  assert.deepEqual(s.submitted, []);
  assert.deepEqual(s.entries["1"], { state: "posted", post: "t3_found" });
});

test("bundles off, and posting off, drop those articles for good", async () => {
  const { s, deps } = setup([article("2"), article("1", "Good Sleep Day Bundle Vol. 42")]);
  s.settings = { enabled: true, bundles: false };
  await poll(deps);
  assert.deepEqual(s.submitted, ["2"]);
  s.feed.unshift(article("3"));
  s.settings = { enabled: false, bundles: true };
  await poll(deps);
  s.settings = { enabled: true, bundles: true };
  await poll(deps);
  assert.deepEqual(s.submitted, ["2"]);
});

test("the menu posts the newest, even before the first run, without releasing the rest", async () => {
  const { s, deps } = setup([article("2"), article("1")], {});
  await postNewest(deps);
  await poll(deps);
  assert.deepEqual(s.submitted, ["2"]);
});
