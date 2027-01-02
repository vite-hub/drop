---
title: Deploy to Vercel
description: Drop on Vercel Functions with Cloudflare D1, a private Vercel Blob store, and a daily Vercel Cron Job.
---

::docs-deploy-buttons{host="vercel"}
::

## Deploy with the button {#button}

The button clones Drop, sets up a Vercel project, and runs `vercel.json` (pinned pnpm install, build, and D1 migrations before publish):

1. [Create a D1 database and account API token](/docs/self-host#database) (keep account ID, token, database ID, and name ready).
2. At **Storage**, create or pick a **private** Blob store so Vercel adds `BLOB_READ_WRITE_TOKEN` (if only public is offered, create a private store under Storage afterward, connect it, and redeploy; Drop requires private Blob access).
3. Pick a project name, [create a GitHub OAuth app](/docs/self-host#github) with callback `https://<project>.vercel.app/api/auth/callback/github`, and enter its credentials plus a generated `BETTER_AUTH_SECRET` (update the callback if you change domains).
4. After deploy, [sign in as the first admin](/docs/self-host#github).

::docs-host-facts{host="vercel"}
::

## Settings {#env}

::docs-env
---
extra:
  - ["CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN", "Cloudflare account id and an account API token with D1 edit access."]
  - ["CLOUDFLARE_D1_DATABASE_ID, CLOUDFLARE_D1_DATABASE_NAME", "Your D1 database id and name."]
  - ["BLOB_READ_WRITE_TOKEN", "Added by Vercel when you connect the Blob store."]
---
::

## Database {#database}

Cloudflare D1 over HTTPS. The Vercel build runs `pnpm db:migrate` after building; it skips applied migrations and refuses destructive ones. For an intentional removal, back up D1, inspect `pnpm db:migrate --dry-run`, and run `pnpm db:migrate --allow-data-loss` once. Disable previews or use a separate D1 database for them.

To update, [pull Drop's changes into your repository](/docs/self-host#update) and push.

## On Vercel {#different}

- Code images are SVG only (PNG requires Cloudflare Browser Run).
- Rate limits count in memory per function instance (looser than Cloudflare).
- Files live in a private Blob store and serve at `/f/` after access checks.
- A daily Vercel Cron Job deletes expired code images (Hobby-compatible; expired images stop serving immediately).
