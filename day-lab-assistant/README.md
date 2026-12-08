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
5. Set `site_assistant_api` to the Worker’s public base URL in `_config.yml` and publish the site. Confirm that OAuth returns visitors to their starting page, the owner account shows the owner label, and a visitor account shows 10 available questions.

[Cloudflare D1 setup](https://developers.cloudflare.com/d1/get-started/) · [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [GitHub OAuth](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) · [Highland API quick start](https://highland-api-doc.apifox.cn/8351085m0)

## Conversations and limits

The browser holds recent conversation turns and preferences for each signed-in account. A chat request sends a bounded window of recent turns and that account’s preferences to Highland along with public site context. D1 stores sign-in exchange and quota records.

The daily allowance resets at midnight in Shanghai. `VISITOR_DAILY_LIMIT` defaults to 10 questions per verified GitHub account. `SITE_VISITOR_DAILY_LIMIT` is a separate site-wide visitor budget and can be disabled by setting it to 0. The Worker recognizes the site owner by `OWNER_GITHUB_ID`, the account’s stable numeric ID.
