// What to post and when. Reddit, Redis and the network come in through Deps, so
// this file runs in tests as is.

export type Block = { text: string } | { image: string };
export type Article = { id: string; title: string; url: string; blocks: Block[] };
export type Settings = { enabled: boolean; bundles: boolean };

/** One article's record. A "trying" record is written before submitting, so a run
 *  that dies halfway is noticed by the next one. */
export type Entry =
  | { state: "trying"; first: number; last: number; tries: number }
  | { state: "posted"; post: string }
  | { state: "skipped" };

export type Deps = {
  now(): number;
  settings(): Promise<Settings>;
  feed(): Promise<Article[]>; // newest first
  entries(): Promise<Record<string, Entry>>;
  save(entries: Record<string, Entry>): Promise<void>;
  /** The app's own post with this title made at or after `since`, if any. */
  findPost(title: string, since: number): Promise<string | undefined>;
  submit(article: Article, withImages: boolean): Promise<string>;
};

export const MAX_TRIES = 3;
export const RETRY_AFTER = 60 * 60 * 1000;
const CLOCK_SLACK = 60 * 1000;

export const postTitle = (a: Article): string => (a.title.length > 300 ? a.title.slice(0, 299) + "…" : a.title);
export const isBundle = (a: Article): boolean => /\bbundles?\b/i.test(a.title);

/** Posts one article, or records the post an earlier, interrupted try did make. */
async function attempt(deps: Deps, article: Article, before: Entry | undefined): Promise<string> {
  const now = deps.now();
  const trying = before?.state === "trying" ? before : undefined;
  if (trying) {
    const found = await deps.findPost(postTitle(article), trying.first - CLOCK_SLACK);
    if (found) {
      await deps.save({ [article.id]: { state: "posted", post: found } });
      return found;
    }
  }
  const tries = (trying?.tries ?? 0) + 1;
  await deps.save({ [article.id]: { state: "trying", first: trying?.first ?? now, last: now, tries } });
  // The last try goes without images, in case they are what Reddit objects to.
  const post = await deps.submit(article, tries < MAX_TRIES);
  await deps.save({ [article.id]: { state: "posted", post } });
  return post;
}

/** One scheduled run: at most one post, oldest first, so a burst of articles goes
 *  out in order over a few runs. The first run only records what is already there. */
export async function poll(deps: Deps): Promise<string> {
  const [settings, feed, entries] = await Promise.all([deps.settings(), deps.feed(), deps.entries()]);
  if (Object.keys(entries).length === 0) {
    await deps.save(Object.fromEntries(feed.map((a) => [a.id, { state: "skipped" }])));
    return `first run: recorded ${feed.length} existing articles`;
  }
  const unwanted = feed.filter((a) => !entries[a.id] && (!settings.enabled || (!settings.bundles && isBundle(a))));
  if (unwanted.length) await deps.save(Object.fromEntries(unwanted.map((a) => [a.id, { state: "skipped" }])));
  if (!settings.enabled) return "posting is turned off";

  for (const article of feed.toReversed()) {
    const entry = entries[article.id];
    if (unwanted.includes(article) || entry?.state === "posted" || entry?.state === "skipped") continue;
    if (entry && deps.now() - entry.last < RETRY_AFTER) continue;
    if (entry && entry.tries >= MAX_TRIES) {
      const found = await deps.findPost(postTitle(article), entry.first - CLOCK_SLACK);
      await deps.save({ [article.id]: found ? { state: "posted", post: found } : { state: "skipped" } });
      console.error(found ? `found after all: ${article.title}` : `skipped after ${entry.tries} tries: ${article.title}`);
      continue;
    }
    try {
      return `posted ${await attempt(deps, article, entry)}: ${article.title}`;
    } catch (e) {
      console.error(`failed, retrying in an hour: ${article.title}: ${e}`);
    }
  }
  return "nothing to post";
}

/** The moderator menu: the newest article the app hasn't posted, whatever the settings. */
export async function postNewest(deps: Deps): Promise<string | undefined> {
  const [feed, entries] = await Promise.all([deps.feed(), deps.entries()]);
  const article = feed.find((a) => entries[a.id]?.state !== "posted");
  if (!article) return undefined;
  // Without this, the first scheduled run would no longer see an empty record and
  // would post every other article in the feed.
  if (Object.keys(entries).length === 0) {
    await deps.save(Object.fromEntries(feed.filter((a) => a !== article).map((a) => [a.id, { state: "skipped" }])));
  }
  return attempt(deps, article, entries[article.id]);
}
