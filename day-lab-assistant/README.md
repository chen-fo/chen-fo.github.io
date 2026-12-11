# Site assistant deployment

The Jekyll pages load the assistant when `site_assistant_api` in `_config.yml` contains the public Worker URL. Jekyll publishes the Day Lab recipe catalog and site summary at `/assets/data/site-assistant.json`, and the searchable text of public pages and playlists at `/assets/data/site-library.json`. The latter includes section links, local video subtitles when available, and stable playlist and track IDs. Set `assistant_index: false` on a template or other page to omit it from the library.

Sprout uses the current page and, when present, a public recipe, playlist or track ID to interpret references like “this one.” Song credits, track listings and recipe ingredients can be answered directly from the catalog. Other questions use matching passages and the site's model. If the provider reports an exhausted quota, Sprout can still show relevant source excerpts.

For questions about community feedback, the Worker reads the public comment feed on the repository’s `day-lab-community` branch. GitHub Actions updates this feed when public discussions change. The assistant can cite comments, replies and attached recipes as soon as the updated feed reaches its cache.

## Cloudflare and GitHub

1. Use the D1 database configured in `wrangler.toml`. When setting up a new Cloudflare account, create a D1 database and copy its ID into that file. Initialize the database with `npx wrangler d1 execute site-assistant --remote --file=schema.sql` from this directory.
2. Deploy the Worker with `npx wrangler deploy`. Register a dedicated GitHub OAuth app with your website as the homepage and `https://<worker-host>/auth/github/callback` as the callback. The application requests GitHub sign-in for account identification.
3. Set `GITHUB_CLIENT_ID` to the GitHub app’s public Client ID. The default provider uses the existing `HIGHLAND_CHAT_URL` and `HIGHLAND_MODEL` bindings. The checked-in values point to OpenAI Chat Completions and `gpt-6-luna`. Keep these public values in `wrangler.toml` so future deploys match the Worker settings. To use Tongji, set `SITE_ASSISTANT_PROVIDER` to `tongji` and configure the `TONGJI_API_KEY` secret.
4. Add these Worker secrets if they are missing. Use the Cloudflare dashboard or run `npx wrangler secret put <NAME>` and enter the value when prompted.

   - `HIGHLAND_API_KEY` is the API key for the provider configured in `HIGHLAND_CHAT_URL`.
   - `GITHUB_CLIENT_SECRET` is the OAuth client secret.
   - `SESSION_SECRET` is a new random value of at least 32 characters. Generate one with `openssl rand -hex 32`.
5. Set `site_assistant_api` to the Worker’s public base URL in `_config.yml` and publish the site. Confirm that a signed-out visitor can send a chat message, GitHub sign-in returns to the starting page, and the owner account shows the owner label.

[Cloudflare D1 setup](https://developers.cloudflare.com/d1/get-started/) · [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [GitHub OAuth](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) · [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)

## Shared Day Lab sign-in

The public Fanke Chen Day Lab GitHub App is installed only on `chen-fo/chen-fo.github.io`. It has Discussions read/write and GitHub’s mandatory read-only Metadata permission. Its authorization callback uses the same Worker URL as the original assistant. The Worker needs `GITHUB_APP_CLIENT_ID` and the Cloudflare secrets `GITHUB_APP_CLIENT_SECRET` and `GITHUB_APP_PRIVATE_KEY`. Apply `schema.sql` to D1 before enabling this mode.

Set `SITE_DISCUSSIONS_ENABLED` to `true` in the Worker and `day_lab_unified_auth` to `true` in Jekyll. The value `preview` accepts explicit Day Lab sign-ins before making the GitHub App the default. Set the Jekyll setting to `false` to load the legacy giscus controls, and the Worker value to `false` to restore the original sign-in flow.

The browser shares the website’s expiring session across tabs. The Worker stores the associated GitHub token encrypted in D1. Comments, replies, and reactions use existing GitHub discussions and the visitor’s GitHub identity. An installation token is scoped to this repository for reading public totals and creating missing Day Lab discussions.

## Conversations

Anyone can chat with Sprout without signing in. The site sets no limit on the number of messages. Model calls use the site's API balance, and the Worker reports an exhausted provider quota to the visitor.

The browser stores guest history and preferences separately from each signed-in account's history and preferences. A model request sends the recent conversation turns, response preferences and relevant public site context to the configured provider. Day Lab uses GitHub sign-in for comments, replies and likes. The Worker identifies the site owner by `OWNER_GITHUB_ID`.

## Page views, post likes and post comments

These three features live in D1 rather than GitHub Discussions. They cover the Daily and Writing sections of Day Lab; recipes keep their existing GitHub-backed reactions.

- `POST /stats/view` records one page view. The page sends it once per browser per path per day, and the Worker drops a repeat visitor id for the same day, so reloading a page does not inflate the count.
- `GET /stats/totals` returns the public counters shown in the Day Lab footer: all-time views, today's views, the last seven days, and the eight most-read paths.
- `GET` and `POST /day-lab/post/likes` read and toggle one visitor's like for a post. One browser holds one like per post.
- `GET` and `POST /day-lab/post/comments` read a post's comments and add one. A signed-in visitor is named by their GitHub login; everyone else types a name, which is stored with the comment.
- `POST /day-lab/admin/comment-hide` is owner-only and hides a comment without deleting its row.

A visitor is a random UUID the browser keeps in `localStorage`. The Worker turns it into an HMAC with `SESSION_SECRET`, so `site_view_visitors`, `post_likes` and `post_comments` hold no address, user agent or raw UUID. Anonymous comments are capped at six per browser per rolling hour and 200 per post. The scheduled trigger keeps page views for a year and drops expired comment budgets.

Apply `schema.sql` to D1 before deploying, or the new endpoints will answer with an error. The site shows the counter only when `site_assistant_api` is set in `_config.yml`.
