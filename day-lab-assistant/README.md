# Site assistant deployment

The Jekyll pages load the assistant when `site_assistant_api` in `_config.yml` contains the public Worker URL. The Worker reads the published website snapshot at `/assets/data/site-assistant.json`. Jekyll builds that snapshot from About, the blog index, and the Day Lab catalog.

For questions about community feedback, the Worker reads the public comment feed on the repository’s `day-lab-community` branch. GitHub Actions updates this feed when public discussions change. The assistant can cite comments, replies and attached recipes as soon as the updated feed reaches its cache.

## Cloudflare and GitHub

1. Use the D1 database configured in `wrangler.toml`. When setting up a new Cloudflare account, create a D1 database and copy its ID into that file. Initialize the database with `npx wrangler d1 execute site-assistant --remote --file=schema.sql` from this directory.
2. Deploy the Worker with `npx wrangler deploy`. Register a dedicated GitHub OAuth app with your website as the homepage and `https://<worker-host>/auth/github/callback` as the callback. The application requests GitHub sign-in for account identification.
3. Set `GITHUB_CLIENT_ID` to the GitHub app’s public Client ID and `HIGHLAND_MODEL` to a chat model enabled for the Highland key. Keep these public values in `wrangler.toml` so future deploys match the Worker settings.
4. Add these Worker secrets if they are missing. Use the Cloudflare dashboard or run `npx wrangler secret put <NAME>` and enter the value when prompted.

   - `HIGHLAND_API_KEY` is the Highland API key.
   - `GITHUB_CLIENT_SECRET` is the OAuth client secret.
   - `SESSION_SECRET` is a new random value of at least 32 characters. Generate one with `openssl rand -hex 32`.
5. Set `site_assistant_api` to the Worker’s public base URL in `_config.yml` and publish the site. Confirm that OAuth returns visitors to their starting page, the owner account shows the owner label, and a visitor with no recent messages shows 50 available questions.

[Cloudflare D1 setup](https://developers.cloudflare.com/d1/get-started/) · [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [GitHub OAuth](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) · [Highland API quick start](https://highland-api-doc.apifox.cn/8351085m0)

## Shared Day Lab sign-in

The public Fanke Chen Day Lab GitHub App is installed only on `chen-fo/chen-fo.github.io`. It has Discussions read/write and GitHub’s mandatory read-only Metadata permission. Its authorization callback uses the same Worker URL as the original assistant. The Worker needs `GITHUB_APP_CLIENT_ID` and the Cloudflare secrets `GITHUB_APP_CLIENT_SECRET` and `GITHUB_APP_PRIVATE_KEY`. Apply `schema.sql` to D1 before enabling this mode.

Set `SITE_DISCUSSIONS_ENABLED` to `true` in the Worker and `day_lab_unified_auth` to `true` in Jekyll. The value `preview` accepts explicit Day Lab sign-ins before making the GitHub App the default. Set the Jekyll setting to `false` to load the legacy giscus controls, and the Worker value to `false` to restore the original sign-in flow.

The browser shares the website’s expiring session across tabs. The Worker stores the associated GitHub token encrypted in D1. Comments, replies, and reactions use existing GitHub discussions and the visitor’s GitHub identity. An installation token is scoped to this repository for reading public totals and creating missing Day Lab discussions.

## Conversations and limits

The browser holds recent conversation turns and preferences for each signed-in account. A chat request sends a bounded window of recent turns and that account’s preferences to Highland along with public site context. D1 stores sign-in exchange and quota records.

`VISITOR_FOUR_HOUR_LIMIT` defaults to 50 questions per verified GitHub account in any rolling four hours. Each counted request frees one slot four hours later. Apply `schema.sql` to D1 before deploying the rolling limit. Prior daily totals lack per-request timestamps, so the new per-account window starts at deployment. `SITE_VISITOR_DAILY_LIMIT` is a separate site-wide visitor budget that resets at midnight in Shanghai and can be disabled by setting it to 0. The Worker recognizes the site owner by `OWNER_GITHUB_ID`, the account’s stable numeric ID.
