---
title: Deploy to Deno Deploy
description: Drop on Deno Deploy, with a Cloudflare D1 database and an S3-compatible bucket for files, like Cloudflare R2 or Amazon S3.
---

::docs-deploy-buttons{host="deno"}
::

## Deploy with the button {#button}

The [official Deno button](https://docs.deno.com/deploy/reference/button/) clones Drop into your GitHub account and opens the new-app flow. `deno.jsonc` sets installation, the Deno build, the server entrypoint, and D1 migrations before deployment.

1. [Create a D1 database and account API token](/docs/self-host#database).
2. Create an R2 bucket:

   ```sh
   npx wrangler r2 bucket create my-drop
   ```

   Under R2, Manage API tokens, create a token with Object Read and Write permission for that bucket. Keep its access key id and secret access key.
3. Choose an organization and app name. [Create the GitHub OAuth app](/docs/self-host#github) with callback `https://<app>.<org>.deno.net/api/auth/callback/github`.
4. Before deploying, open Edit Environment Variables and add all settings below. Make the D1 settings available to build and runtime; `S3_BUCKET`, `S3_ENDPOINT`, and `S3_REGION` must be available to the build. Put GitHub credentials, the auth secret, and S3 access keys in the production runtime context.
5. After deploying, [sign in as the first admin](/docs/self-host#github).

Use a separate D1 database and bucket in preview contexts, or turn previews off. Each timeline runs migrations using its own D1 settings in the pre-deploy hook; the shared build does not migrate any database.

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

Cloudflare D1 over HTTPS. `pnpm db:migrate` (ViteHub's `vitehub database migrate`) skips migrations already applied and refuses one that would delete data. The pre-deploy hook in `deno.jsonc` runs it after the build. For a local build, run it before publishing with the target database's credentials.

To update, [pull Drop's changes into your repository](/docs/self-host#update) and push.

## On Deno Deploy {#different}

- Code images are SVG only: PNG needs Cloudflare Browser Run.
- Rate limits count in memory per isolate, so they're looser than on Cloudflare.
- Nothing deletes expired code images: ViteHub has no scheduled jobs on Deno Deploy yet. They stop being served after five minutes, but stay in the bucket; a lifecycle rule on `code-images/` cleans them up.
