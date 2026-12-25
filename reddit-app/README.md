# Pleep News

Posts every new [official Pokémon Sleep news article](https://www.pokemonsleep.net/en/news/) to the subreddit, word for word, with its images and a link to the original.

- Checks for news every 5 minutes and posts at most one article each time, oldest first.
- Installing it posts nothing: articles already out are only recorded, and new ones are posted from then on.
- Each article is posted once. A failed post is retried hourly, the third and last time without images, then skipped.

## For moderators

In the app's settings for your subreddit:

- **Post new articles automatically**: turn posting off or on. Articles that come out while it is off are not posted later.
- **Include shop bundle articles**: leave out articles about in-game shop bundles.
- **Post flair template ID**: the flair for every post. Find it under Mod Tools > Post flair.

The subreddit menu has **Post one news article now**, for moderators only. It posts the newest article the app hasn't posted, whatever the settings above say.

## Fetch domains

- `raw.githubusercontent.com`: the app reads one public file, [feed.json](https://raw.githubusercontent.com/j-lau3/pleep-news/main/feed.json), which holds the 15 newest articles already converted to Reddit's formatting. It sends nothing, and no Reddit data leaves Reddit.

## Data

The app stores the ID of each article with the post it became. It doesn't read or store anything about users.

## Development

Needs Node.js 24.18 or later.

```sh
npm install
npx devvit init --force   # once: registers the app under your Reddit account
npm run dev               # runs it in a test subreddit and streams the logs
npm run check && npm test
npm run publish-app       # checks, then submits a version for Reddit's review
```

Until Reddit approves the fetch domain, `npm run dev` uses `src/sample-feed.json`, a saved copy of the feed. Published versions never include it.

`src/news.ts` decides what to post and when, `src/richtext.ts` formats it, and `src/index.ts` connects both to Reddit.
