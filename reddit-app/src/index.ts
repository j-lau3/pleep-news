// The Devvit side: endpoints named in devvit.json, and the real Deps.
import { context, createServer, getServerPort, media, reddit, redis, settings } from "@devvit/web/server";
import type { UiResponse } from "@devvit/web/shared";
import { poll, postNewest, postTitle, type Article, type Deps, type Entry } from "./news.ts";
import { body } from "./richtext.ts";

const FEED = "https://raw.githubusercontent.com/j-lau3/pleep-news/main/feed.json";
/** Set by the build: true under `npm run dev`, false in what gets published. */
declare const DEV: boolean;
const ENTRIES = "articles";
const LOCK = "lock";

/** Reddit's upload errors can be pages long and carry upload credentials: keep the ends. */
const brief = (e: unknown) => String(e).replace(/^(.{120}).*(.{160})$/s, "$1 ... $2");

/** Reddit's media service can fail on a perfectly good image, so try a few times. */
async function uploadImage(url: string): Promise<string> {
  for (let tries = 1; ; tries++) {
    try {
      return (await media.upload({ url, type: /\.gif($|\?)/i.test(url) ? "gif" : "image" })).mediaUrl;
    } catch (e) {
      if (tries === 3) throw e;
      console.warn(`image upload failed, trying again: ${brief(e)}`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

async function uploadImages(article: Article): Promise<Map<string, string>> {
  const urls = article.blocks.flatMap((b) => ("image" in b ? [b.image] : []));
  const uploaded = await Promise.allSettled(urls.map(uploadImage));
  const images = new Map<string, string>();
  uploaded.forEach((r, n) => {
    if (r.status === "fulfilled") images.set(urls[n]!, r.value);
    else console.error(`image left out: ${urls[n]}: ${brief(r.reason)}`);
  });
  return images;
}

async function readFeed(): Promise<Article[]> {
  const res = await fetch(FEED);
  if (!res.ok) throw new Error(`feed: HTTP ${res.status}`);
  const feed = (await res.json()) as { version: number; posts: Article[] };
  if (feed.version !== 1 || !feed.posts?.length) throw new Error("feed: unexpected content");
  return feed.posts;
}

const deps: Deps = {
  now: Date.now,
  async settings() {
    const s = await settings.getAll<{ enabled?: boolean; bundles?: boolean }>();
    return { enabled: s.enabled ?? true, bundles: s.bundles ?? true };
  },
  async feed() {
    if (DEV) {
      // Lets the app be tried out before Reddit approves the feed's domain.
      try {
        return await readFeed();
      } catch (e) {
        console.warn(`using the sample feed: ${e}`);
        return (await import("./sample-feed.json")).default.posts as Article[];
      }
    }
    return readFeed();
  },
  async entries() {
    const raw = await redis.hGetAll(ENTRIES);
    return Object.fromEntries(Object.entries(raw).map(([id, v]) => [id, JSON.parse(v) as Entry]));
  },
  async save(entries) {
    await redis.hSet(ENTRIES, Object.fromEntries(Object.entries(entries).map(([id, e]) => [id, JSON.stringify(e)])));
  },
  async findPost(title, since) {
    const me = await reddit.getAppUser();
    if (!me) throw new Error("could not look up the app's own account");
    const posts = await reddit.getPostsByUser({ username: me.username, sort: "new", limit: 50, pageSize: 50 }).all();
    return posts.find(
      (p) => p.title === title && p.subredditName === context.subredditName && p.createdAt.getTime() >= since,
    )?.id;
  },
  async submit(article, withImages) {
    const images = withImages ? await uploadImages(article) : new Map<string, string>();
    const flairId = (await settings.get<string>("flairId"))?.trim();
    const post = await reddit.submitPost({
      subredditName: context.subredditName,
      title: postTitle(article),
      richtext: body(article, images),
      sendreplies: false,
      ...(flairId ? { flairId } : {}),
    });
    return post.id;
  },
};

/** Runs one at a time; undefined if another run is still going. */
async function locked<T>(work: () => Promise<T>): Promise<{ result: T } | undefined> {
  const token = crypto.randomUUID();
  try {
    await redis.set(LOCK, token, { nx: true, expiration: new Date(Date.now() + 2 * 60 * 1000) });
  } catch {
    // Redis may answer a refused nx with an error; the check below settles who holds it.
  }
  if ((await redis.get(LOCK)) !== token) return undefined;
  try {
    return { result: await work() };
  } finally {
    if ((await redis.get(LOCK)) === token) await redis.del(LOCK);
  }
}

async function handle(path: string | undefined): Promise<UiResponse> {
  if (path === "/internal/poll") {
    const run = await locked(() => poll(deps));
    console.log(run?.result ?? "another run is still going");
    return {};
  }
  if (path === "/internal/post-newest") {
    try {
      const run = await locked(() => postNewest(deps));
      if (!run) return { showToast: "Already posting. Try again in a minute." };
      return { showToast: run.result ? "Posted." : "Every article in the feed is already posted." };
    } catch (e) {
      console.error(e);
      return { showToast: `Could not post: ${e instanceof Error ? e.message : e}`.slice(0, 200) };
    }
  }
  throw new Error(`unknown endpoint ${path}`);
}

createServer(async (req, res) => {
  let status = 200;
  let reply: unknown;
  try {
    reply = await handle(req.url);
  } catch (e) {
    console.error(e);
    status = 500;
    reply = { error: String(e) };
  }
  // Devvit rejects a reply that has no Content-Length.
  const json = JSON.stringify(reply);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(json) });
  res.end(json);
}).listen(getServerPort());
