---
title: Host it yourself
description: Run your own Drop on Cloudflare, Vercel, Netlify, Deno Deploy, or a VPS.
---

::docs-deploy-buttons
::

Pick a host above to start. Below are the shared settings for sign-in, teams, domains, webhooks, logs, and migrations.

## License {#license}

**Free for one or two people**, and free to evaluate at any size. Teams of 3 or more need a license at $9 per member a month ([Pricing](/pricing)). Running Drop as a hosted service for others requires a license at any size. See the [Business Source License](https://github.com/vite-hub/drop/blob/main/LICENSE).

## Sign-in and admins {#github}

1. [Create a GitHub OAuth app](https://github.com/settings/applications/new):
   - **Homepage URL:** `https://<your-domain>`
   - **Authorization callback URL:** `https://<your-domain>/api/auth/callback/github`
2. Set these deployment variables:

::docs-env
::

Settings are read at runtime (restart to apply; only host and database are set at build time). Each setting also accepts a `VITEHUB_` prefix (such as `VITEHUB_DROP_MODE`), which takes precedence. `VITEHUB_MEMBERS` is owned by ViteHub Auth (`VITEHUB_DROP_MEMBERS` is unsupported). Booleans accept `true`, `false`, `1`, or `0`; invalid values stop startup.

- **Who signs in:** sign-ups are invite-only by default (needs a pending invitation for a verified email). Admins can switch to **Anyone** under **Auth → Users** in [ViteHub Console](/docs/self-host#github), letting anyone with a GitHub account sign up as a Member (existing accounts sign in either way; use **Anyone** behind oauth2-proxy and restrict with `github-org:` in `VITEHUB_MEMBERS`). `VITEHUB_MEMBERS` restricts sign-in, publishing, and MCP to admins and listed entries: `github:<id>`, verified email, `@domain`, or `github-org:<org>` (requests `read:org`). Public links stay open without sign-in. Removed members lose sessions within 5 minutes ([ViteHub Auth docs](https://vitehub.dev/docs/auth/configure#choose-who-can-sign-in)).
- **First admin:** the first user to sign in becomes admin regardless of sign-up mode. On a public host, set `VITEHUB_MEMBERS` or `VITEHUB_ADMINS` before deploying so a stranger cannot claim admin first. Admins can read private drops.
- **Manage roles:** with an active Drop admin session, matching verified email, and Console Auth write access, assign `admin` or `member` in **Auth → Users** (Console team membership alone grants no Drop admin rights; the last admin cannot be demoted or deleted). Via Console MCP: get the user ID from **Auth → Users** and call `run_destructive_operation` with `auth.set-role`, `confirm: true`, and `{ "userId": "usr_123", "role": "admin" }`.
- **Admin recovery:** if nobody is an admin or you lost the admin account (including installs upgraded from before 0.6.0, whose migration resets cached admins to members), set `VITEHUB_ADMINS=github:<numeric id>`, restart, sign in, then remove it (the role stays; while set, first-user admin promotion is disabled).
- **ViteHub page permissions:** set **Comments** per app in **Console → Members** (or MCP `update_member` with `projectSections`): **Off** (no page access), **Read** (view all page threads and paths, which may include drop IDs/titles), or **Full** (post on the site too). Ordinary members have read-only inbox and Console MCP; **Mine** matches Drop posts only when both emails are verified; site guests get no page access. Drop and hosted-site threads keep their own sharing rules.
- **Self-hosted Console:** upgrade Console to include [ViteHub #7022](https://github.com/vite-hub/vitehub/pull/7022) before relying on **Off** or **Read** (existing site sessions cache signed permissions up to 12 hours; reopen from Console to refresh). Set `VITEHUB_CONSOLE_URL` to your Console origin (`https://console.example.com`) to route `/_vitehub`, **Console**, and the Comments pill. On Node/VPS, also set `VITEHUB_PUBLIC_URL=https://drop.example.com` at runtime in Docker (or compile `DROP_PUBLIC_URL` in custom builds, which takes precedence). Forward `POST /_vitehub/rpc/<operation>` and `/_vitehub/site` unchanged. Opening `/_vitehub` grants a 12-hour site cookie for ViteHub page tools only (never drop access or impersonation). Admins reach **Review shares** and **Reports** via Search.
- **Other sign-in:** configure Better Auth in `server/auth.ts`, or [reuse GitHub oauth2-proxy](/docs/self-host/vps#auth-proxy).

::roles-table
::

## Link to your own site {#home-link}

To give members a way back to your team's start page, add a link to the sidebar:

| Variable | What it does |
| --- | --- |
| [DROP_HOME_LINK_LABEL]{.font-mono .text-xs} | The text of the link. |
| [DROP_HOME_LINK_URL]{.font-mono .text-xs} | Where the link goes. It must use `https:`. |

Drop shows the link to signed-in members when both are set.

## Team mode {#team-mode}

Default mode is **personal** (like drop.vitehub.dev). Set `DROP_MODE=team` for a single-team Drop, typically with `VITEHUB_MEMBERS` or [oauth2-proxy](/docs/self-host/vps#auth-proxy):

```sh
DROP_MODE=team
VITEHUB_MEMBERS=github-org:your-org
```

- New top-level drops start as **Public link** in both modes (anyone with the link can read them) unless `DROP_PUBLIC_LINKS=false` (then **Restricted** on personal hosts, **Team** on team hosts). Existing public links stay open until changed.
- In team mode, everyone signed in is a teammate, the sidebar leads with **Team**, and admins create [team folders](/docs/review#folders) (**New › Folder** with the team switch, or **New team folder**).

## Teams on a personal Drop {#teams}

Set `DROP_TEAMS=true` on a personal Drop to let users create teams with email invites and shared folders (Drop sends no email; share the invite link, and the invitee joins by opening it signed in with that email). Drops in team folders reach its members and their agents, nobody else.

Account deletion removes team memberships and decrements Stripe seats (even when past due): owned teams pass to the oldest admin or member. A solo team with nobody else on it is permanently deleted with its folders, files, and comments, except while it still pays (cancel its subscription first, then delete the account). Past-due Stripe seat updates run first and roll back if a later step fails; local changes commit together so on failure the account keeps all its teams and you can retry (if Stripe restoration also fails, verify team quantities in Stripe before retrying).

| Variable | What it does |
| --- | --- |
| [DROP_TEAMS]{.font-mono .text-xs} | Set `true` to enable teams (ignored in team mode). |
| [DROP_FREE_TEAM_MEMBERS]{.font-mono .text-xs} | Free members per team including invites (default `2`, billing on only). |
| [DROP_MAX_APP_BYTES]{.font-mono .text-xs} | Max bytes per static app (default `26214400` / 25 MiB, quotas off only; single archive unpacks to ~27 MiB; server apps unpack up to 4×). |
| [DROP_MAX_APP_FILES]{.font-mono .text-xs} | Max files per static app (default `1000`, quotas off only). |
| [DROP_APP_MULTIPART]{.font-mono .text-xs} | Set `true` for 10 MiB multipart app uploads up to `DROP_MAX_APP_BYTES` (resumable, delta updates; requires quotas off, wildcard `DROP_CONTENT_ORIGIN`, multipart blob store; 1 active upload per user). |
| [DROP_FREE_KEPT]{.font-mono .text-xs} | Max drops kept forever on Free (default `10`, requires `DROP_QUOTAS=true`). |

### Bill teams through Stripe {#billing}

Billing activates when `DROP_TEAMS=true` and all three required Stripe variables are set. Teams past their free seat count need the Team plan (14-day trial, per-member pricing, Pro plan for every member; shown on `/pricing`). When Stripe can't charge a team's card, the team is on Free until payment succeeds, including after Stripe stops retrying; owners and admins update the card in Stripe's billing portal instead of starting a second subscription.

| Variable | What it does |
| --- | --- |
| [STRIPE_SECRET_KEY]{.font-mono .text-xs} | Stripe secret key. |
| [STRIPE_WEBHOOK_SECRET]{.font-mono .text-xs} | Signing secret for `<origin>/api/auth/stripe/webhook` (`checkout.session.completed`, `customer.subscription.*`). |
| [STRIPE_TEAM_PRICE_ID]{.font-mono .text-xs} | Recurring per-member price ID. |
| [STRIPE_TEAM_ANNUAL_PRICE_ID]{.font-mono .text-xs} | Optional yearly price ID (adds Pay yearly button). |
| [STRIPE_MANAGED_PAYMENTS]{.font-mono .text-xs} | Defaults to `true` (Stripe Merchant of Record for sales tax/VAT; requires Managed Payments and tax code in Stripe). Set `false` to bill directly. |

## GitHub pull request reviews {#github-review}

To show the **Review** button on PR-linked drops ([Questions and pull requests](/docs/review#decisions)), create a GitHub App with callback `https://<your-domain>/api/github-review/callback` and set both variables (otherwise the button stays hidden):

| Variable | What it does |
| --- | --- |
| [VITEHUB_GITHUB_CLIENT_ID]{.font-mono .text-xs} | GitHub App client ID for submitting PR reviews as each reviewer. |
| [VITEHUB_GITHUB_CLIENT_SECRET]{.font-mono .text-xs} | GitHub App client secret. |

## Send activity to webhooks {#webhooks}

1. Set `DROP_WEBHOOK_HOSTS` to a comma-separated list of trusted HTTPS hostnames (`hooks.example.com, chat.example.com`). Read at startup on Docker/Node, and also needed at build time on Cloudflare, Vercel, and Netlify. Clear it at runtime to stop sending. Exact host match only; redirects are refused.
2. Set `VITEHUB_WEBHOOKS_KEY` (generate once with `openssl rand -base64 32` and keep across deploys so encrypted URLs and secrets stay readable).
3. Open **Developers** to create a webhook, verify your server, and choose documents and events (team Drops: admins only, excludes **Restricted** drops). Drop checks document and team access before every delivery and replay.

Writes wake the publisher and checkpoint progress (recovery runs every minute on supported hosts; Drop keeps source activity for 24 hours, so a longer outage can lose unpublished events). Automatic retries use ViteHub Queue:

- **Cloudflare:** create `vitehub-webhooks` via `vitehub provision` or `wrangler queues create vitehub-webhooks` before deploy.
- **Node:** run one process with persistent `.data/queue` (covered by Docker `/app/.data`, or `.vitehub/data/queue` when built with `DROP_WEBHOOK_HOSTS`).
- **Vercel and Netlify:** replay failed deliveries from webhook history (no Queue SDK bundled; Vercel recovery runs daily).
- **Deno:** webhooks stay disabled (no recovery schedule).

### What a delivery contains

JSON payload with IDs and timestamp (`comment.created` includes `thread_id` and `message_id`; `approval.granted` includes `version`; `decision.changed` includes none of the three; ignore unknown optional fields under `schema: 1`; pre-upgrade deliveries omit `thread_id`/`message_id`):

```json
{
  "schema": 1,
  "id": "evt_7f2",
  "type": "comment.created",
  "occurred_at": "2026-12-12T12:00:00.000Z",
  "drop_id": "doc_9a1",
  "thread_id": "thr_3c8",
  "message_id": "msg_5d1"
}
```

Fetch content via `GET /api/drops/{drop_id}/comments/{thread_id}` with a token of someone who can open the drop, or MCP `read_drop` with `thread` (match `messageId` to the thread or a reply `id`; site review threads also carry `siteUrl` and `screenshotUrl`). `authorEmail` is returned only when the caller and author share the drop's team, or the caller owns the drop and shares a team with the author.

## Give apps their own domain {#content-origin}

By default, apps and HTML docs run in a null-origin sandbox (blocking `localStorage`, cookies, and URL routing). Set `DROP_CONTENT_ORIGIN` to a wildcard such as `https://*.drop-usercontent.example.com` (plus `VITEHUB_SECRET` from `openssl rand -base64 32`, at least 32 chars) and route every matching subdomain to the same Drop deployment. Each drop gets an isolated hashed subdomain (never exposing its raw id).

- **Use a dedicated domain** (ideally a separate registrable domain) so pages cannot set parent-domain cookies. Drop sign-in cookies use `__Host-` and cookie-authenticated writes require Drop's own origin.
- **DNS and TLS:** needs a wildcard DNS record and matching certificate. On Cloudflare's free single-level cert, use `https://*-drop.example.com` (`<hash>-drop.example.com`).
- **Keep outside login proxies:** content hostnames serve only a blank shell filled by the viewer, so exclude them from oauth2-proxy.
- **Single hostname:** `https://drop-usercontent.example.com` works, but all drops share storage.

Server apps run in the reader's browser on `server-<hash>` subdomains and require the wildcard form plus the ~9 MB runtime at `/__drop/` (works on Cloudflare and VPS; unsupported on Vercel, Netlify, and Deno Deploy).

### Let server apps reach your APIs {#connections}

Define internal APIs in `DROP_CONNECTIONS` so Drop attaches credentials server-side at `/_gateway/<name>` without exposing keys to the browser. Example: `{"crm":{"type":"http","url":"https://crm.internal.example.com/api","headers":{"authorization":"Bearer <token>"}}}` (names: lowercase letters, digits, `-`, `_`; add `"forwardAuthorization": true` to forward the app's own `Authorization` header unless `headers` sets one). Invalid JSON disables only connections without logging secret values.

Calls return 403 until a Drop admin approves them per version (revocable; in-flight streams finish; new versions get a new hostname with fresh storage). Connections stay off on public links, allow only authorized readers, and support HTTP only (no WebSockets).

| Variable | What it does |
| --- | --- |
| [DROP_CONNECTIONS]{.font-mono .text-xs} | Optional JSON map of server-app APIs: `{ "<name>": { "type": "http", "url": "…", "headers": { … }, "forwardAuthorization": true } }`. Requires wildcard `DROP_CONTENT_ORIGIN`. |

## Expiry {#expiry}

Drops move to Trash 30 days after their last visit (14 for temporary), stay restorable 15 days, then delete via the hourly cleanup job. See [Lifetime and Trash](/docs/review#expiry).

| Variable | What it does |
| --- | --- |
| [DROP_EXPIRY_DAYS]{.font-mono .text-xs} | Days before expiry after last visit (default `30`; `0` keeps all drops). |
| [DROP_CUSTOM_EXPIRY]{.font-mono .text-xs} | Set `false` so only admins can keep drops (default `true`). |

Shortening `DROP_EXPIRY_DAYS` applies to existing drops immediately.

## Abuse and moderation {#abuse}

| Setting or page | What it does |
| --- | --- |
| `DROP_SHARE_APPROVAL=true` | Holds a member's public links until an admin approves that member on `/admin/review`, releasing all their links including later ones (team access and pre-existing links stay active; admins bypass). |
| `/report` | Public abuse reporting. Admins review on `/admin/reports` to dismiss, quarantine a drop, or ban its publisher (quarantining all their drops). Logs audit events; sends no email. |
| `DROP_ABUSE_EMAIL` | Public contact email shown on `/abuse`. |

Before opening Drop publicly, adapt `app/pages/terms.vue`, `acceptable-use.vue`, and `abuse.vue` to your jurisdiction (including DMCA contact if needed). Drops and files are excluded from search engines.

## Logs {#logs}

Drop emits one structured [evlog](https://www.evlog.dev) event per request (Workers Logs on Cloudflare; host stdout elsewhere):

| Field | What it holds |
| --- | --- |
| `version`, `commitHash`, `deployment.host` | Running release and host. |
| `user`, `actor` | User ID and agent client name (no names or emails). |
| `identity.denied`, `identity.session` | Refused session reason (`banned`, `not-member`) or lookup failure (`VITEHUB_MEMBERS` rejections log in ViteHub Auth). |
| `auth.proxy.refused` | Proxy auth refusal (`account_not_linked`, or hook code in `auth.proxy.denied`). |
| `mcp.auth` | Whether an MCP token was sent, plus `mcp.auth.reason` (`expired`, `session_ended`) and `mcp.auth.clientId` on refusal. |
| `roomAccess.refused` | Access rule that rejected a realtime room connection. |
| `drop` | Target drop, write `change`, and touched `fields`. |
| `mcp.calls` | Tool name, drop, duration, and error. |
| `audit` | Admin/account actions, abuse reports, and Stripe billing events. |

Failures, requests over 1 second, and audits are always retained (all events are kept by default). Health checks and static files emit no log; upload tokens and reset links are redacted; IPs are masked. Hourly cleanup logs `action: "cleanup"` with `runId`, timing, and errors. Uncaught browser errors report on `browserError`; caught client errors log status, request ID, and drop (skipping refusals, aborts, offline, unloading, and Drop-formatted 5xx).

## Usage counts {#usage}

Drop aggregates anonymous daily review-pill control impressions and presses in `ui_usage` (no user, drop, or IP):

| Column | What it holds |
| --- | --- |
| `day` | UTC date (`2026-11-27`). |
| `release` | Version and commit (`0.1.0+90c558bb`). |
| `kind` | Drop kind (`markdown`, `html`, `site`, etc.). |
| `mode` | `comment` or `browse`. |
| `control` | Control id (`comments`, `area`, `share`, `zen`; see `shared/ui-usage.ts`). |
| `via` | `shown`, `click`, `key`, or `palette` (⌘K). |
| `count` | Daily total. |

`shown` counts once per page view per control (menus count when opened; shortcuts/⌘K count even if hidden; `area` and `page` count presses only). Batches post to `/api/client-events` on hide, after 30s, or at 200 entries (rate limit: 30/min per address). Disable with `DROP_USAGE_COUNTS=false` and restart:

| Variable | What it does |
| --- | --- |
| [DROP_USAGE_COUNTS]{.font-mono .text-xs} | Set `false` to disable pill usage counts (default `true`). |

### Read the counts {#usage-query}

On Cloudflare:

```sh
npx wrangler d1 execute <your-d1-database> --remote --command "
  SELECT control,
    SUM(CASE WHEN via = 'shown' THEN count ELSE 0 END) AS shown,
    SUM(CASE WHEN via = 'click' THEN count ELSE 0 END) AS clicks,
    SUM(CASE WHEN via = 'key' THEN count ELSE 0 END) AS keys,
    SUM(CASE WHEN via = 'palette' THEN count ELSE 0 END) AS palette,
    SUM(CASE WHEN via <> 'shown' THEN count ELSE 0 END) AS pressed
  FROM ui_usage
  WHERE day BETWEEN '2026-11-01' AND '2026-11-30'
  GROUP BY control
  ORDER BY pressed DESC"
```

On a VPS, run the same query via `sqlite3` on `DROP_DATABASE_URL` (default `.data/database/drop.db`). Group by `kind` or filter `release` to slice results (group by `mode` only for press totals, since impressions and presses can happen in different modes).

### Other client events {#client-events}

Logged as `action: "client-event"` under `client` (not stored in the database; unaffected by `DROP_USAGE_COUNTS`):

| Event | When |
| --- | --- |
| `card.shown` | Access/status card shown, with `reason` (signed out, no access, expired, etc.). |
| `signin.clicked` | Sign-in clicked (`mode`: `github`/`proxy`; `via`: `button`/`card`). |
| `signin.switch_account` | Signed-in user opened sign-in to switch accounts. |
| `signin.failed` | Browser sign-in failed (`code`, `status`). |
| `consent.allowed`, `consent.denied` | User answered an agent OAuth request. |
| `consent.invalid_link` | Broken or expired connect link opened. |
| `consent.failed` | Consent submission failed (`code`, `status`). |
| `ui.usage` | Batch of pill usage counts. |

## Database and migrations {#database}

VPS/Docker uses local SQLite by default; other hosts use Cloudflare D1 (over HTTP outside Cloudflare). Migrations live in `server/databases/default/migrations`.

Create a D1 database for non-Cloudflare hosts:

```sh
npx wrangler login
npx wrangler d1 create my-drop
```

Add its ID, name, your Cloudflare account ID, and an account API token with **Account › D1 › Edit**, limited to your account, to your host settings.

| Host | Applies migrations with |
| --- | --- |
| Cloudflare | `pnpm run deploy` (or [`DROP_PRODUCTION_BRANCH`](/docs/self-host/cloudflare#workers-builds) with `npx wrangler deploy`). |
| Vercel, Netlify, Deno Deploy | `pnpm db:migrate` (`vitehub database migrate`) after build, before publish. |
| Docker | Automatic on startup (backs up SQLite to `backups/` first; supports D1 over HTTP). |

`pnpm db:migrate` and Docker on D1 need `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, and `CLOUDFLARE_D1_DATABASE_ID`. All paths track state in `d1_migrations`. `pnpm db:migrate` and Docker refuse destructive migrations; Wrangler does not, so review migrations before deploying to Cloudflare. Never share production D1 credentials with preview deploys.

After schema changes in `server/databases/default/`, run `pnpm db:generate` (`vitehub database generate`) and commit both the new migration folder and `d1-migrations.json`. Never edit or rename applied migrations.

## Update {#update}

Check [What's new](/docs/changelog) and [GitHub Releases](https://github.com/vite-hub/drop/releases) for migration notes, and `/api/health` for your running version.

- **Docker:** pull the new image and restart ([Updates and backups](/docs/self-host/vps#data)).
- **Cloudflare, Vercel, Netlify, Deno Deploy:** pull from `main` or a release tag (such as `v0.1.0`) and push to redeploy:

```sh
git pull https://github.com/vite-hub/drop.git main
git push
```

## Pick a host {#hosts}

Cloudflare keeps every service in one account; a VPS keeps all data on local disk; other serverless hosts use D1 over HTTP.

::hosts-table
::

## Choose the host at build time {#build}

ViteHub auto-detects the host from `VITEHUB_HOST`, `NITRO_PRESET`/`SERVER_PRESET`, host CI markers, or local `DROP_DATABASE_URL` (defaults to Cloudflare; Docker always builds for VPS):

```sh
VITEHUB_HOST=vercel pnpm build   # explicit override: cloudflare, vercel, netlify, deno, or node for VPS
```

Migrate `DROP_HOST` to `VITEHUB_HOST` (`DROP_HOST=vps` becomes `VITEHUB_HOST=node`; `VITEHUB_HOST` wins when both are set). Set `DROP_DATABASE=sqlite` or `DROP_DATABASE=d1` at build time (SQLite requires VPS and persistent disk; an existing D1 ID keeps VPS on D1; switching drivers requires rebuilding and migrating data). `nuxt.config.ts` maps each host to its ViteHub preset.

## What changes between hosts {#differences}

| | Cloudflare | Other hosts |
| --- | --- | --- |
| Code images | PNG (Browser Run) and SVG. | SVG only (PNG requests return an error). |
| Rate limits | Cloudflare rate limiting binding. | In-memory per instance (looser on serverless). |
| Cleanup | Hourly. | Hourly on VPS and Netlify; daily on Vercel (Hobby compatible); none on Deno Deploy (expired items stop serving but remain in storage). |
| Caching | Workers KV. | In memory. |
| Server apps | Run in reader's browser. | Same on VPS; unavailable on Vercel, Netlify, and Deno Deploy. |

Cleanup moves expired drops to Trash, purges Trash after 15 days, and removes expired code images and OAuth clients unused for a day.

## Check a deployment {#check}

Run the smoke test (add `DROP_TOKEN=<MCP token>` to also test uploads, sharing, and MCP tools):

```sh
DROP_URL=https://<your-domain> pnpm test:e2e:deployed
```

## Develop locally {#develop}

```sh
pnpm install
pnpm db:migrate   # once, and after schema changes
pnpm dev          # http://localhost:3000
```

Uses local D1 and `.vitehub/data/blob`. Open `/?signin=1` for local email/password sign-in without a GitHub OAuth app.

### Adopt an older SQLite migration ledger

Before upgrading a SQLite install that ran the original comment-suggestions migration, stop Drop, back up the database, and run `node scripts/adopt-sqlite-ledger.mjs /path/to/drop.db` before running Drizzle or starting the new server. Adopts only the known shipped hash at its original timestamp without replaying SQL; unknown hashes fail closed. Docker runs this automatically after backup.
