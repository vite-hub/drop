---
title: Deploy to Cloudflare
description: Drop's default host: one Worker with D1, R2, KV, rate limiting, Browser Run, and an hourly Cron Trigger.
---

::docs-deploy-buttons{host="cloudflare"}
::

## Deploy with the button {#button}

Enable R2 and Browser Run in your Cloudflare account first (they may require billing). The button clones Drop to your GitHub, provisions D1, R2, and KV, builds, migrates, and deploys:

1. Pick a Worker name and note `https://<worker>.<subdomain>.workers.dev`.
2. [Create a GitHub OAuth app](/docs/self-host#github) with callback `<origin>/api/auth/callback/github`, enter its client ID and secret, and set `BETTER_AUTH_SECRET` (`openssl rand -base64 32`).
3. Keep `pnpm build` and `pnpm run deploy` (requires a build API token with deploy + D1 Write permissions; see [Workers Builds](#workers-builds)). Update the OAuth app if you add a custom domain later.
4. After deploy, [sign in as the first admin](/docs/self-host#github).

Cloudflare writes provisioned IDs into `wrangler.jsonc`, which Drop carries into `.output/server/wrangler.json` (`CLOUDFLARE_D1_DATABASE_ID` still takes priority for existing Workers Builds).

::docs-host-facts{host="cloudflare"}
::

## What you need {#need}

- A Cloudflare account.
- Node.js 24 and pnpm.
- A GitHub OAuth app with callback `https://<your-domain>/api/auth/callback/github` (use your `workers.dev` URL until you attach a domain).

## Deploy from the terminal {#steps}

1. Clone and sign in to Cloudflare:

   ```sh
   npx giget gh:vite-hub/drop my-drop
   cd my-drop
   pnpm install
   pnpm exec wrangler login
   ```
2. Create D1 and R2 (copy the printed D1 ID for `CLOUDFLARE_D1_DATABASE_ID`; Wrangler creates the KV cache namespace on first deploy):

   ```sh
   pnpm exec wrangler d1 create vitehub-drop   # prints the database id
   pnpm exec wrangler r2 bucket create vitehub-drop
   ```
3. Copy `.env.example` to `.env`, uncomment the D1 ID and name, and fill in the settings below:

   ```sh
   cp .env.example .env
   ```
4. Build, migrate D1, and deploy (uploads only non-empty manifest-allowed runtime secrets; skips `CLOUDFLARE_API_TOKEN`; leaves unspecified secrets unchanged; Console is optional):

   ```sh
   pnpm run deploy
   ```
5. Attach your custom domain under **Workers and Pages → Settings → Domains and Routes** and update the GitHub OAuth callback.
6. Run the smoke test:

   ```sh
   DROP_URL=https://<your-domain> pnpm test:e2e:deployed
   ```

## Deploy on every push with Workers Builds {#workers-builds}

Set the build command to `pnpm build`. Build-time migrations are opt-in: in **Settings → Build**, set `DROP_PRODUCTION_BRANCH` only in **Production** to the exact production branch (even `main`), and leave it unset in **Preview** so preview builds never migrate.

On the opted-in branch, the build migrates the `DB` binding in `.output/server/wrangler.json` (from `CLOUDFLARE_D1_DATABASE_ID` or `wrangler.jsonc`) before deploying. Because the default deploy token lacks **D1 Write**, choose one setup:

- **Default deploy command (`npx wrangler deploy`):** set `DROP_PRODUCTION_BRANCH` and `CLOUDFLARE_ACCOUNT_ID` in Production build settings, and add an account-scoped D1 Write token as `DROP_D1_MIGRATION_TOKEN` (**build secret**, does not replace the deploy token) or use a Workers Builds token with D1 Write.
- **`pnpm run deploy`:** leave `DROP_PRODUCTION_BRANCH` unset (deploy runs migrations itself) and select a Workers Builds token with both deploy and D1 Write permissions.

Test on a staging Worker and test D1 first. Missing bindings or migration errors halt the build before deploy. Keep migrations backward-compatible with the currently live Worker, because the schema updates first.

## Settings {#env}

::docs-env
---
extra:
  - ["CLOUDFLARE_D1_DATABASE_ID", "The id wrangler d1 create printed. Read at build time."]
  - ["DROP_PRODUCTION_BRANCH", "Optional build-time opt-in for D1 migrations. Set only in Workers Builds Production settings to the exact production branch; no default."]
  - ["CLOUDFLARE_D1_DATABASE_NAME", "The D1 database name, vitehub-drop by default."]
  - ["DROP_CONTENT_ORIGIN", "Optional. Where apps and HTML docs run, one subdomain per drop on the same Worker, such as https://*-drop.example.com. Needs VITEHUB_SECRET."]
  - ["DROP_CONNECTIONS", "Optional JSON of the APIs that server apps may call once an admin approves them. See Let server apps reach your APIs."]
---
::

To [give apps their own domain](/docs/self-host#content-origin), add a proxied wildcard DNS record (`*`, `AAAA 100::`) and Worker route `*-drop.example.com/*` (custom domains don't support wildcards), then set `DROP_CONTENT_ORIGIN=https://*-drop.example.com` and `VITEHUB_SECRET` (`openssl rand -base64 32`). Only `*-drop` hostnames match, and Cloudflare's free single-level cert covers them.

## Database {#database}

D1. `pnpm run deploy` runs pending migrations before publishing (without local `.env`, such as in Workers Builds, it deploys the last `pnpm build` without changing Worker secrets).

After deploying a schema change, verify the migration appears in remote `d1_migrations` and test a query using the new schema on the live Worker (PR migration checks cannot verify either).

To update, [pull Drop's changes into your repository](/docs/self-host#update) and push.

## On Cloudflare {#different}

- Code images default to PNG (via Browser Run) and also support SVG.
- Rate limits use Cloudflare's rate limiting binding, namespaced to the Worker name.
- An hourly Cron Trigger deletes expired code images.
- Workers Logs samples application logs at 10% and disables automatic invocation logs (a missing dashboard log does not mean the request missed the Worker).
