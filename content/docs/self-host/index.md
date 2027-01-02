---
title: Host it yourself
description: Run your own Drop on Cloudflare, Vercel, Netlify, Deno Deploy, or a VPS.
---

::docs-deploy-buttons
::

Start with the button for your host. The sections below cover GitHub sign-in, the first admin, and the database. Each host page lists where its settings go.

## License {#license}

**Running Drop is free for one or two people**, and trying it out is free at any size. A team of 3 or more needs a license, $9 per member a month; [Pricing](/pricing) says who counts and how to buy one. Running Drop as a hosted service for others needs a license at any size. The [Business Source License](https://github.com/vite-hub/drop/blob/main/LICENSE) has the terms.

## Sign-in and admins {#github}

Drop signs in with **GitHub**. [Create a GitHub OAuth app](https://github.com/settings/applications/new) with:

- **Homepage URL**: `https://<your-domain>`
- **Authorization callback URL**: `https://<your-domain>/api/auth/callback/github`

Then set these on the deployment:

::docs-env
::

Drop reads its settings when it runs, so a change needs a restart, not a rebuild. Only the host and database are fixed at build time. Each setting also answers to a `VITEHUB_` name, such as `VITEHUB_DROP_MODE`, which wins when both are set. `VITEHUB_MEMBERS` is owned by ViteHub Auth and only reads that name; `VITEHUB_DROP_MEMBERS` is unsupported. Booleans take `true`, `false`, `1`, or `0`; an invalid value stops Drop with an error naming the setting.

- **Who signs in.** Sign-ups are invitation only by default. A new person needs a pending invitation for their verified email. An admin can choose **Anyone** under **Auth → Users** in [ViteHub Console](/docs/self-host#github), and then anyone with a GitHub account can sign up, as a Member. People who already have an account sign in either way. Behind oauth2-proxy, choose **Anyone** so new teammates can sign in, and let `github-org:` in `VITEHUB_MEMBERS` bound them. `VITEHUB_MEMBERS` limits sign-in, publishing and MCP to listed members and admins. Anyone with a public link can still open it without signing in. Each entry is a GitHub account (`github:22072217`), an email a sign-in method verified, an email domain (`@example.com`), or a GitHub organization (`github-org:your-org`), which makes sign-in ask for `read:org`. Matching any entry is enough. Take someone off, and they can't sign in again and lose their session within five minutes. It's [ViteHub Auth's member list](https://vitehub.dev/docs/auth/configure#choose-who-can-sign-in).
- **First admin.** The first person to sign in to a new Drop is the admin, whatever the sign-up mode. After that, new sign-ups need an invitation until an admin chooses **Anyone**. On a public host, set `VITEHUB_MEMBERS` or `VITEHUB_ADMINS` before the first deploy, so a stranger can't sign in first. Admins can read private drops.
- **Manage roles.** Sign in to Drop as an admin and keep that session active. With the same verified email and Auth write access in Console, open **Auth → Users** to assign `admin` or `member`. Drop saves the role. Console team membership alone grants no Drop admin rights. Drop keeps at least one admin: the last one can't be demoted or deleted.
- **Console MCP.** Get the Drop user ID from **Auth → Users**. After confirmation, call `run_destructive_operation` with `auth.set-role`, `confirm: true` and input `{ "userId": "usr_123", "role": "admin" }`. The same account and session requirements apply.
- **Recovery and existing installs.** If nobody is an admin, or you lost the admin account, set `VITEHUB_ADMINS=github:<numeric id>` with your GitHub account ID, restart, and sign in. Then remove the setting. The role stays. While `VITEHUB_ADMINS` is set, nobody becomes admin by signing in first. An install that already has users but no admin needs this once. The 0.6.0 migration resets cached admins to members, so check admin access after upgrading from an earlier version.
- **Set page permissions in ViteHub.** In **Console → Members**, choose **Comments** for this app or use the ViteHub MCP tool `update_member` with `projectSections`. **Off** gives no page access through the team. **Read** lets members see all page threads and paths, which can include a drop ID and title. **Full** also lets them post on the site. For ordinary members, the inbox and Console MCP stay read-only. **Mine** includes posts from a matching Drop account only when both emails are verified. Site guests get no page access. Drop and hosted-site threads still follow their own sharing rules.
- **Upgrade a self-hosted Console first.** Before relying on **Off** or **Read**, deploy a Console server that includes [ViteHub #7022](https://github.com/vite-hub/vitehub/pull/7022). Updating Drop alone does not enforce those settings on the site. Existing site sessions can retain their signed permissions for up to 12 hours. Reopen the site from the upgraded Console to refresh the session sooner.
- **Self-hosted Console.** Set `VITEHUB_CONSOLE_URL` to its origin, such as `https://console.example.com`. This directs `/_vitehub`, the **Console** link and the Comments pill there. On Node/VPS, signed calls also need this Drop's trusted public origin. With the published Docker image, set `VITEHUB_PUBLIC_URL=https://drop.example.com` in the container's runtime environment and restart. In a custom build, `DROP_PUBLIC_URL` compiles the origin in and takes precedence over the runtime setting. The ingress must pass `POST /_vitehub/rpc/<operation>` and `/_vitehub/site`, unchanged. A team member who opens `/_vitehub` on the Drop goes through the Console's Site access and comes back with a site cookie for 12 hours, which only ViteHub's page tools read. The cookie grants no access to individual drops. Sending a document comment still needs a signed-in Drop member and permission on the drop. Impersonation is disabled. Admins can find **Review shares** and **Reports** through Search.
- **Other sign-in.** Change the Better Auth options in `server/auth.ts`, or [reuse an existing GitHub oauth2-proxy](/docs/self-host/vps#auth-proxy).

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

A Drop is **personal** by default, like drop.vitehub.dev. On both personal and team hosts, new top-level drops start with a **Public link**. Anyone with the link can read them. Set `DROP_PUBLIC_LINKS=false` to disable new public links. New drops then default to **Restricted** on personal hosts and **Team** on team hosts. Owners can also choose **Restricted**. `DROP_MODE=team` makes it a Drop one team runs for itself, usually behind `VITEHUB_MEMBERS` or [oauth2-proxy](/docs/self-host/vps#auth-proxy). Everyone signed in is then a teammate:

- Choose **Team** for internal work. Team folders start with **Team** access.
- The sidebar leads with the **Team** tab: the team's folders, then teammates' drops shared with the team.
- Admins create team folders, with **New › Folder** and the team's folder switch, or **New team folder** on an empty Team tab, and write their descriptions. Everyone adds drops to them. [Team folders](/docs/review#folders) has the rules.

A public link stays open until its owner, an admin or an agent changes the share. Drop never closes one by itself. `DROP_PUBLIC_LINKS=false` turns public links off: nobody can choose one, and links that are already public stay public until someone changes them.

```sh
DROP_MODE=team
VITEHUB_MEMBERS=github-org:your-org
```

## Teams on a personal Drop {#teams}

`DROP_TEAMS=true` lets people on a personal Drop make teams on **Teams**. A team works like a small team Drop inside yours: its owner and admins invite people by email and make its folders, and drops in those folders reach its members and their agents, nobody else. Drop sends no email, so whoever invites copies the link and sends it; the invitee joins by opening it, signed in with that email.

Deleting an account takes it off its teams, and Stripe bills each team one seat less, including while a payment is past due. A team the account owned passes to its oldest admin, or to its oldest member when it has no admin. A team with nobody else on it is permanently deleted with its folders and their contents, files, and comments, but not while it still pays: cancel its subscription first.

Past-due Stripe seat updates finish for every team before any memberships, ownership, or team content change. If a later update or local cleanup fails, Drop restores the attempted Stripe seat changes before rejecting the deletion. Memberships, ownership, and local seat counts commit together, so the account keeps all its teams on failure; retry the deletion once the service recovers. An error that also reports a failed Stripe restoration needs its team quantities checked in Stripe before retrying.

| Variable | What it does |
| --- | --- |
| [DROP_TEAMS]{.font-mono .text-xs} | Set true to turn teams on. Ignored on a team Drop, which is one team already. |
| [DROP_FREE_TEAM_MEMBERS]{.font-mono .text-xs} | Members a team has before it needs a subscription, invitations included. Defaults to 2. Applies only with billing on. |
| [DROP_MAX_APP_BYTES]{.font-mono .text-xs} | Total bytes per static app, including unchanged files. Defaults to 26214400 (25 MiB). Only applies with quotas off. The single archive upload still unpacks to at most about 27 MiB. An app with a server may unpack to four times this value. |
| [DROP_MAX_APP_FILES]{.font-mono .text-xs} | Files per static app. Defaults to 1000. Only applies with quotas off. |
| [DROP_APP_MULTIPART]{.font-mono .text-xs} | Set true to let agents upload an app in 10 MiB parts, so an app can be larger than one archive, up to `DROP_MAX_APP_BYTES`. An interrupted upload resumes, and a new version sends only the files that changed. Needs quotas off, a wildcard `DROP_CONTENT_ORIGIN`, and a blob store with multipart uploads. Each person has one upload in progress at a time. |
| [DROP_FREE_KEPT]{.font-mono .text-xs} | Drops the Free plan keeps forever at once. Defaults to 10. Applies only with `DROP_QUOTAS=true`. |

### Bill teams through Stripe {#billing}

With billing on, a team past its free members needs the Team plan: one seat per member, kept in step with Stripe as people join and leave, with a 14-day trial. Everyone on a team that pays gets the Pro plan. `/pricing` then shows the Team plan below the license prices. When Stripe can't charge a team's card, the team is on the Free plan until payment succeeds, including after Stripe stops retrying. Its page asks its owner and admins to update the card in Stripe's billing portal instead of starting a second subscription.

| Variable | What it does |
| --- | --- |
| [STRIPE_SECRET_KEY]{.font-mono .text-xs} | Your Stripe secret key. |
| [STRIPE_WEBHOOK_SECRET]{.font-mono .text-xs} | The signing secret of a webhook to `<origin>/api/auth/stripe/webhook` that sends `checkout.session.completed` and the `customer.subscription.*` events. |
| [STRIPE_TEAM_PRICE_ID]{.font-mono .text-xs} | A recurring per-unit price for one member. |
| [STRIPE_TEAM_ANNUAL_PRICE_ID]{.font-mono .text-xs} | Optional: its yearly price, which adds a Pay yearly button. |
| [STRIPE_MANAGED_PAYMENTS]{.font-mono .text-xs} | Defaults to true: Stripe sells as merchant of record and files sales tax and VAT. Turn Managed Payments on in Stripe and give the product an eligible tax code. Set false to sell under your own account. |

Billing turns on once teams are on and the key, the webhook secret, and the price are all set.

## GitHub pull request reviews {#github-review}

To enable the **Review** button on drops linked to a GitHub pull request ([Questions and pull requests](/docs/review#decisions)), configure a GitHub App client with callback URL `https://<your-domain>/api/github-review/callback` and set both variables below:

| Variable | What it does |
| --- | --- |
| [VITEHUB_GITHUB_CLIENT_ID]{.font-mono .text-xs} | Client ID of the GitHub App used to submit pull request reviews as each signed-in reviewer. |
| [VITEHUB_GITHUB_CLIENT_SECRET]{.font-mono .text-xs} | Client secret for the same GitHub App. |

When either variable is unset, the GitHub **Review** button stays hidden.

## Send activity to webhooks {#webhooks}

Webhooks are off by default. To enable them, set `DROP_WEBHOOK_HOSTS` to a comma-separated list of trusted HTTPS hostnames, such as `hooks.example.com, chat.example.com`. The Docker image and other Node builds read it when the server starts. On Cloudflare, Vercel and Netlify, set it at build time too. Drop checks the exact host and refuses redirects. To stop sending, clear the runtime list.

Set `VITEHUB_WEBHOOKS_KEY` as a server secret. Use the existing key if you have one. Otherwise, generate it once with `openssl rand -base64 32`. Keep it across deployments so ViteHub can open the encrypted URLs and signing secrets.

Open **Developers** to create a draft, send a verification code to your server and choose which documents and events to include. On a team Drop, only admins set up webhooks, and they cover every document the team can open, never a **Restricted** one. Drop sends IDs and timestamps. It checks access to the document and the current team policy before each delivery, including replays.

A write wakes the publisher. It saves its position after publishing events, so it can resume after a restart. The recovery schedule runs every minute on supported hosts. Drop keeps the source activity for 24 hours. An outage longer than that can lose unpublished events.

Automatic retries use ViteHub Queue. Choose the setup for your host.

- On **Cloudflare**, create the `vitehub-webhooks` queue before deploying with `vitehub provision` or `wrangler queues create vitehub-webhooks`. The build adds the producer and consumer to `wrangler.json`.
- On **Node**, keep the queue on a persistent volume and run one server process. It's in `.data/queue`, which the Docker image's `/app/.data` volume covers. A build made with `DROP_WEBHOOK_HOSTS` set keeps it in `.vitehub/data/queue`.
- On **Vercel and Netlify**, replay failed deliveries from the webhook's history. Drop ships without the Vercel and Netlify Queue SDKs. Recovery runs daily on Vercel.
- On **Deno**, webhooks stay disabled because there is no schedule to recover interrupted Events deliveries.

### What a delivery contains

Each delivery is a JSON object with ids and a timestamp. A new comment or reply names its thread and its message:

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

`approval.granted` has the approved `version` instead, and `decision.changed` has none of the three. New optional fields can appear under `schema: 1`, so ignore the ones you don't know. A delivery published before you upgraded doesn't have `thread_id` or `message_id`.

To read what was written, call `GET /api/drops/{drop_id}/comments/{thread_id}` with a token of someone who can open the drop, or call the `read_drop` MCP tool with `thread`. The message is the thread itself when `messageId` matches, or one of its `replies` when an `id` does. A thread on a site review also has `siteUrl`, and `screenshotUrl` when the comment has a screenshot: the one with the commented area marked, or the plain one.

The API response includes `authorEmail` only for a teammate of the caller: the caller is a member of the drop's team and so is the author, or the caller owns the drop and shares a team with the author. It's left out for everyone else.

## Give apps their own domain {#content-origin}

Apps and HTML docs run their own scripts, so by default Drop shows them in a sandbox with no origin, away from Drop and the reader's session. The sandbox also blocks `localStorage`, cookies, and URL changes. Drop swaps in temporary storage, but an app that routes by its URL breaks.

Set `DROP_CONTENT_ORIGIN` to a wildcard such as `https://*.drop-usercontent.example.com`, and serve every hostname under it from the same deployment. Each drop then runs on its own subdomain, as on a static host: storage and history work, and one app can't read what another stored. The subdomain is a hash of the drop's id, never the id, because hostnames are visible on the network. The hash is keyed with `VITEHUB_SECRET`, so set it too: `openssl rand -base64 32`, at least 32 characters.

- **Use a domain that serves nothing else**, ideally a separate registrable domain, because a page can set cookies for its parent domain. Drop's sign-in cookies use the `__Host-` prefix, and API writes that carry cookies must come from Drop's own origin.
- **DNS and certificate.** The wildcard needs a wildcard DNS record and a certificate that covers it. Cloudflare's free certificate covers one level under the zone, so `*.drop-usercontent.example.com` needs a paid one. To stay free on your own domain, put the `*` inside the first label: `https://*-drop.example.com` runs each drop at `<hash>-drop.example.com`.
- **No sign-in.** These hostnames serve a blank page that the viewer fills, so private drops never pass through them. Keep them outside oauth2-proxy or any other login wall.
- **A plain hostname** such as `https://drop-usercontent.example.com` also works, but every drop then shares that origin, and its storage.

An app with a built Node server runs in each reader's browser on its own `server-<hash>` hostname under the wildcard, so it needs the wildcard form. Drop serves the browser runtime for it, about 9 MB, from `/__drop/` on those hostnames. On Cloudflare and a VPS that works as deployed; Vercel, Netlify, and Deno Deploy don't give Drop's server those files, so server apps say they can't start there.

### Let server apps reach your APIs {#connections}

A server app runs in the reader's browser, so it can't hold a key to your API. Name your APIs in `DROP_CONNECTIONS` instead, and the app calls them through Drop, which adds the credentials on the way. Set it to JSON, such as `{"crm":{"type":"http","url":"https://crm.internal.example.com/api","headers":{"authorization":"Bearer <token>"}}}`. Each name is lowercase letters, digits, `-` or `_`. The URL and headers stay on Drop's server: no reader, app or log sees them, and an invalid value stops only the connections, with an error that names the problem, never the value.

When people sign in to the app with their own account on that API, add `"forwardAuthorization": true`: the API then gets the `Authorization` header that the app's server sends, unless `headers` sets one.

An app asks for a connection by name when it's published, and it gets an address on its own origin, `/_gateway/<name>`, that forwards to the URL. Its calls get 403 until a Drop admin approves them in the viewer. Approval covers one version, ends when a new version is published, and can be taken back; a response that is already streaming then finishes. An app with connections gets a new hostname with each version, so what it stored in the browser starts empty again. Connections stay off while the app has a public link, and only readers who can open the drop get through. They carry HTTP requests, not WebSockets.

| Variable | What it does |
| --- | --- |
| [DROP_CONNECTIONS]{.font-mono .text-xs} | Optional. JSON of the APIs that server apps may ask for, by name: `{ "<name>": { "type": "http", "url": "…", "headers": { … }, "forwardAuthorization": true } }`, where the last two are optional. Needs a wildcard `DROP_CONTENT_ORIGIN`. |

## Expiry {#expiry}

Drops go to the Trash 30 days after their last visit (14 for temporary ones), stay restorable for 15 days, and are then deleted by the hourly cleanup job. [Review and share](/docs/review#expiry) explains what counts as a visit.

| Variable | What it does |
| --- | --- |
| [DROP_EXPIRY_DAYS]{.font-mono .text-xs} | Days a drop lives after its last visit. Defaults to 30. Set 0 to keep every drop. |
| [DROP_CUSTOM_EXPIRY]{.font-mono .text-xs} | Set false so only admins can keep drops. Defaults to true: owners and their agents can too. |

Shortening the window applies to existing drops at once.

## Abuse and moderation {#abuse}

| Setting or page | What it does |
| --- | --- |
| `DROP_SHARE_APPROVAL=true` | A member's public links wait until an admin approves that member on `/admin/review`. On a team Drop, a waiting link still reaches the team. Admins skip the wait, and links shared before you turn it on stay shared. |
| `/report` | Anyone reports a shared link. Admins see reports on `/admin/reports` and can dismiss them or quarantine the reported drop. Separately, they can ban the reported version's publisher when known, which quarantines the drops that account owns. Each report logs an audit event; Drop sends no email. |
| `DROP_ABUSE_EMAIL` | Adds a public contact address to the abuse page. |

Before you open your Drop to the public, adapt `app/pages/terms.vue`, `acceptable-use.vue`, and `abuse.vue` to your jurisdiction, with a DMCA contact if you need one. Drops and their files are kept out of search engines.

## Logs {#logs}

Drop writes one structured [evlog](https://www.evlog.dev) event per request: who called, which agent, what it did, and why it failed. On Cloudflare they're in Workers Logs; elsewhere, in the host's log output.

| Field | What it holds |
| --- | --- |
| `version`, `commitHash`, `deployment.host` | The release that answered, and the host it runs on. |
| `user`, `actor` | Who called: a person by id, an agent with its client's name. People's names and emails stay out. |
| `identity.denied`, `identity.session` | Why Drop refused a session (`banned` or `not-member`), or that a session lookup failed. ViteHub Auth refuses sign-ins by `VITEHUB_MEMBERS` itself. |
| `auth.proxy.refused` | Why ViteHub Auth refused a person the sign-in proxy vouched for, such as `account_not_linked`. For `denied`, `auth.proxy.denied` holds the refusing hook's code. |
| `mcp.auth` | Whether an MCP request sent a token. If ViteHub verifies and refuses an MCP token, `mcp.auth.reason` says why (for example, `expired` or `session_ended`), and `mcp.auth.clientId` names the OAuth client if ViteHub could identify it. |
| `roomAccess.refused` | Which of Drop's access rules refused a realtime connection. |
| `drop` | The drop the request is about, and for a write what it did (`change`) and which fields (`fields`). |
| `mcp.calls` | Each MCP tool call: the tool, its drop, how long it took, and its error. |
| `audit` | Admin and account actions, abuse reports, and billing changes from Stripe. |

**Kept events.** Every event is kept today. Failures, requests slower than a second, and audits are kept even if you lower the sampling rate.

**Left out.** The health check and static files write no event. Upload URLs and password reset links lose their token, and IP addresses are masked.

**The hourly cleanup** writes an `action: "cleanup"` event with its `runId` when ViteHub supplies one, the scheduled time, what each step did, how long it took, and any failures.

**Browser errors.** ViteHub reports uncaught errors on `browserError`. Failures Drop catches go through its own reporter with the response status, request ID, and drop when known. It skips refusals, aborts, offline browsers, pages that are closing, and 5xx responses that carry Drop's own error body.

## Usage counts {#usage}

**Drop counts which review pill controls people press**, and how often each was on screen, so you can tell which controls earn their place. The counts carry no user, drop, or IP address: the browser sends tallies, and the server adds them to one row per day in the `ui_usage` table.

| Column | What it holds |
| --- | --- |
| `day` | The UTC date, such as `2026-11-27`. |
| `release` | The version and commit that answered, such as `0.1.0+90c558bb`. |
| `kind` | The kind of drop open: `markdown`, `html`, `site`, and so on. |
| `mode` | `comment` while comment mode was on, `browse` otherwise. |
| `control` | The control, such as `comments`, `area`, `share`, or `zen`. `shared/ui-usage.ts` lists them all. |
| `via` | `shown` when it came on screen, or how it was pressed: `click`, `key`, or `palette` for ⌘K. |
| `count` | How many times that day. |

**Shown** counts each time a control appears in the pill on a page view, so a control that stays put counts once per drop opened, even across mode changes. The impression is attributed to the mode in which it appeared; a press is attributed to the mode in which it happened. Controls in the **+** and **More** menus count as shown when their rows appear. A shortcut or ⌘K press counts even when the control wasn't on screen, and `area` and `page` have no pill button, so they only count presses.

**How it travels.** The browser holds its tallies and sends them as one `ui.usage` event to `/api/client-events` when the page hides, 30 seconds after the first press, or after 200 distinct tallies. Each batch is logged like any client event and has its own rate limit, 30 a minute per address.

**Turn it off** with `DROP_USAGE_COUNTS=false`. The browser then counts and sends nothing, and the server answers a stray batch without storing or logging it. Restart to apply, as with any setting.

| Variable | What it does |
| --- | --- |
| [DROP_USAGE_COUNTS]{.font-mono .text-xs} | Set false to stop counting pill controls. Defaults to true. |

### Read the counts {#usage-query}

Presses against times shown, per control, for a date range. On Cloudflare:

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

On a VPS, run the same `SELECT` with `sqlite3` against the file `DROP_DATABASE_URL` names, `.data/database/drop.db` by default. Add `kind` to the `SELECT` and `GROUP BY` to split by drop kind, and filter on `release` to compare two versions. Group by `mode` to compare press totals by mode, not presses per impression: a control pressed in comment mode may have appeared in browse mode.

### Other client events {#client-events}

The browser reports a few other moments through the same route. Each is one log event with `action: "client-event"` and the event under `client`; none is stored in the database, and `DROP_USAGE_COUNTS` doesn't affect them.

| Event | When |
| --- | --- |
| `card.shown` | Someone got Drop's card instead of a drop, with the `reason`: signed out, no access, expired, and so on. |
| `signin.clicked` | Someone pressed a sign-in button, with the `mode` (`github` or `proxy`) and `via` (`button` or `card`). |
| `signin.switch_account` | Someone signed in opened the sign-in page to switch accounts. |
| `signin.failed` | Sign-in failed in the browser, with the error `code` and `status` when known. |
| `consent.allowed`, `consent.denied` | Someone answered an agent's request to connect. |
| `consent.invalid_link` | Someone opened a connect link that was broken or expired. |
| `consent.failed` | Answering the request failed, with the `code` and `status` when known. |
| `ui.usage` | A batch of the pill counts above. |

## Database and migrations {#database}

VPS and Docker builds use local SQLite on persistent disk by default. The other hosts each use their own Cloudflare D1 database, over D1's HTTP API outside Cloudflare. All of them apply the migrations in `server/databases/default/migrations`, one folder each.

To create a D1 database for a host outside Cloudflare:

```sh
npx wrangler login
npx wrangler d1 create my-drop
```

Put its id and name, your Cloudflare account id, and an account API token with Account › D1 › Edit, limited to your account, in the host's settings.

| Host | Applies migrations with |
| --- | --- |
| Cloudflare | `pnpm run deploy`, which the button runs: Wrangler applies them, then deploys the Worker. Workers Builds that run `npx wrangler deploy` need [`DROP_PRODUCTION_BRANCH`](/docs/self-host/cloudflare#workers-builds). |
| Vercel, Netlify, Deno Deploy | `pnpm db:migrate` (ViteHub's `vitehub database migrate`) after the build, before publishing. |
| Docker | Drop itself before it listens, on SQLite after copying the file to `backups/`, and on D1 over Cloudflare's API. |

`pnpm db:migrate` and a Docker image on D1 need `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, and `CLOUDFLARE_D1_DATABASE_ID`. Every path records migrations in `d1_migrations`, as Wrangler does, and skips those already applied.

`pnpm db:migrate` and Drop's own migration on Docker refuse a migration that would delete existing data. Wrangler on Cloudflare has no such check, so read new migrations before you deploy there.

Give previews their own D1 database, or turn preview deployments off: a build with production D1 credentials migrates production.

The first folder creates a new database, and each later one changes it. Never edit a migration a database has already applied: it won't run again there. After you change the schema in `server/databases/default/`, `pnpm db:generate` (ViteHub's `vitehub database generate`) writes the next folder and adds it to `d1-migrations.json`, which gives each folder the file name D1 records it by, such as `0000_init.sql`. Commit both, and never rename one.

## Update {#update}

**Each release lists what changed**, and which versions migrate the database, in [What's new](/docs/changelog) and on [GitHub Releases](https://github.com/vite-hub/drop/releases). `/api/health` answers with the version and commit a deployment runs.

- **Docker**: pull the new image and restart, as [Updates and backups](/docs/self-host/vps#data) shows. Drop backs up its SQLite database before it migrates.
- **Cloudflare, Vercel, Netlify, Deno Deploy**: the button copied Drop into a repository of yours, and the host deploys it on every push. Pull Drop's changes into it, from `main` or a release tag such as `v0.1.0`, and push; the host rebuilds and migrates:

```sh
git pull https://github.com/vite-hub/drop.git main
git push
```

## Pick a host {#hosts}

Cloudflare has everything Drop uses in one account. A VPS can keep all data on local disk. The serverless hosts use D1 over HTTP, one database per deployment.

::hosts-table
::

## Choose the host at build time {#build}

Drop builds for the host that ViteHub detects. ViteHub reads `VITEHUB_HOST`, then `NITRO_PRESET` or `SERVER_PRESET`, then the Cloudflare Workers Builds, Netlify, Vercel, or Deno markers. With none of them, a local `DROP_DATABASE_URL` selects VPS, and no signal builds for Cloudflare. Docker always builds for VPS.

```sh
VITEHUB_HOST=vercel pnpm build   # explicit override: cloudflare, vercel, netlify, deno, or node for VPS
```

When upgrading, replace `DROP_HOST` with `VITEHUB_HOST` in your build environment. Use `VITEHUB_HOST=node` in place of `DROP_HOST=vps`; other host names stay the same. Existing `DROP_HOST` settings still work during migration, but `VITEHUB_HOST` takes precedence when both are set.

`DROP_DATABASE=sqlite` or `DROP_DATABASE=d1` picks the database at build time. SQLite needs the VPS preset and persistent disk, and an existing D1 database id keeps a VPS build on D1. To change drivers, rebuild and migrate the data yourself.

`nuxt.config.ts` maps each host to its ViteHub preset and drivers, so the app's code stays the same on every host.

## What changes between hosts {#differences}

| | Cloudflare | Other hosts |
| --- | --- | --- |
| Code images | PNG (a Browser Run screenshot of the SVG) and SVG. | SVG only. Asking `create_code_image` for PNG fails with a clear error. |
| Rate limits | Cloudflare's rate limiting binding. | Counted in memory per server instance, so looser on serverless hosts. |
| Cleanup | Hourly. | Hourly on a VPS and Netlify, daily on Vercel so it works on Hobby. Deno Deploy has none: trashed drops and expired images stop being served but stay in the bucket. |
| Caching | Rendered Markdown and the file count in Workers KV. | In memory. |
| Server apps | Run in the reader's browser. | Same on a VPS. Vercel, Netlify, and Deno Deploy can't serve the browser runtime, so server apps don't start. |

The cleanup job moves expired drops to the Trash, deletes what has been there 15 days, and removes expired code images and OAuth clients unused for a day.

## Check a deployment {#check}

The smoke test checks the public pages, the OAuth discovery documents, that `/mcp` asks agents to sign in, and the skills index. Add `DROP_TOKEN=<an MCP access token>` to also run uploads, sharing, and the MCP tools.

```sh
DROP_URL=https://<your-domain> pnpm test:e2e:deployed
```

## Develop locally {#develop}

```sh
pnpm install
pnpm db:migrate   # once, and after schema changes
pnpm dev          # http://localhost:3000
```

Local dev runs against a local D1 and keeps files in `.vitehub/data/blob`. It has no GitHub app, so it also allows email and password sign-in: open `/?signin=1`.

### Adopt an older SQLite migration ledger

Before upgrading a SQLite deployment that ran the original comment-suggestions migration, stop Drop and back up its database. Run `node scripts/adopt-sqlite-ledger.mjs /path/to/drop.db` from this checkout before running Drizzle or starting the new server. This adopts only the known shipped hash at its original journal timestamp; it never replays SQL or rewrites migration files. Other unknown hashes still fail closed. The Docker entry point performs this adoption after its backup.
