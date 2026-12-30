---
title: Deploy to Netlify
description: Drop on Netlify Functions with Cloudflare D1, Netlify Blobs, and an hourly scheduled cleanup function.
---

::docs-deploy-buttons{host="netlify"}
::

## Deploy with the button {#button}

The button clones Drop, prompts for the `netlify.toml` variables, builds, runs D1 migrations, and publishes (Netlify Blobs needs no setup):

1. [Create a D1 database and account API token](/docs/self-host#database) (keep account ID, token, database ID, and name ready).
2. Pick a site name and [create a GitHub OAuth app](/docs/self-host#github) with callback `https://<site>.netlify.app/api/auth/callback/github`.
3. Enter the settings and a generated `BETTER_AUTH_SECRET` (update the OAuth callback if the generated URL differs).
4. After deploy, [sign in as the first admin](/docs/self-host#github).

::docs-host-facts{host="netlify"}
::

## Settings {#env}

::docs-env
---
extra:
  - ["CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN", "Cloudflare account id and an account API token with D1 edit access."]
  - ["CLOUDFLARE_D1_DATABASE_ID, CLOUDFLARE_D1_DATABASE_NAME", "Your D1 database id and name."]
---
::

## Database {#database}

Cloudflare D1 over HTTPS. The Netlify build runs `pnpm db:migrate` after building; it skips applied migrations and refuses destructive ones. For an intentional removal, back up D1, inspect `pnpm db:migrate --dry-run`, and run `pnpm db:migrate --allow-data-loss` once. Disable deploy previews or use a separate D1 database for them.

To update, [pull Drop's changes into your repository](/docs/self-host#update) and push.

## On Netlify {#different}

- Code images are SVG only (PNG requires Cloudflare Browser Run).
- Rate limits count in memory per function instance (looser than Cloudflare).
- Files live in Netlify Blobs and serve at `/f/` after access checks.
- An hourly scheduled function deletes expired code images.
