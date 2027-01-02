---
title: Deploy to Deno Deploy
description: Drop on Deno Deploy with Cloudflare D1 and an S3-compatible bucket such as Cloudflare R2 or Amazon S3.
---

::docs-deploy-buttons{host="deno"}
::

## Deploy with the button {#button}

The [Deno Deploy button](https://docs.deno.com/deploy/reference/button/) clones Drop and uses `deno.jsonc` to install, build, run D1 migrations in the pre-deploy hook, and start the server:

1. [Create a D1 database and account API token](/docs/self-host#database).
2. Create an R2 bucket, then under **R2 → Manage API tokens** create a token with **Object Read and Write** access for that bucket only (keep the access key ID and secret access key):

   ```sh
   npx wrangler r2 bucket create my-drop
   ```
3. Pick an org and app name, and [create a GitHub OAuth app](/docs/self-host#github) with callback `https://<app>.<org>.deno.net/api/auth/callback/github`.
4. Under **Edit Environment Variables**, add the settings below: expose D1 vars to build and runtime; expose `S3_BUCKET`, `S3_ENDPOINT`, and `S3_REGION` to build; put GitHub credentials, `BETTER_AUTH_SECRET`, and S3 access keys in production runtime.
5. After deploy, [sign in as the first admin](/docs/self-host#github).

Use a separate D1 database and bucket for previews, or disable previews (each timeline runs migrations in its pre-deploy hook; the shared build does not migrate).

::docs-host-facts{host="deno"}
::

## Settings {#env}

::docs-env
---
extra:
  - ["CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN", "Cloudflare account id and an account API token with D1 edit access."]
  - ["CLOUDFLARE_D1_DATABASE_ID, CLOUDFLARE_D1_DATABASE_NAME", "Your D1 database id and name."]
  - ["S3_BUCKET", "The bucket you created, my-drop in the command above. Read at build time."]
  - ["S3_ENDPOINT", "https://<account-id>.r2.cloudflarestorage.com for R2. Read at build time."]
  - ["S3_REGION", "auto for R2. Read at build time."]
  - ["AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY", "The bucket's access key."]
---
::

## Database {#database}

Cloudflare D1 over HTTPS. `deno.jsonc`'s pre-deploy hook runs `pnpm db:migrate` (`vitehub database migrate`), skipping applied migrations and refusing destructive ones. For an intentional removal, back up D1, inspect `pnpm db:migrate --dry-run`, and run `pnpm db:migrate --allow-data-loss` once. For local builds, run `pnpm db:migrate` with the target database credentials before publishing.

To update, [pull Drop's changes into your repository](/docs/self-host#update) and push.

## On Deno Deploy {#different}

- Code images are SVG only (PNG requires Cloudflare Browser Run).
- Rate limits count in memory per isolate (looser than Cloudflare).
- No scheduled cleanup on Deno Deploy yet: expired code images stop serving after 5 minutes but remain in storage; add a bucket lifecycle rule on `code-images/` to delete them.
