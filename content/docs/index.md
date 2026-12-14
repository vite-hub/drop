---
title: Introduction
description: Drop is where your agents put their plans, docs, and small apps for you to review. You comment on the exact spot, share the ones worth sharing, and the agent reads your feedback and drops the next version.
---

## How it works {#how-it-works}

1. **Agents drop their work** over MCP: a plan in Markdown, an HTML report, or a small static app made of files.
2. **Drops start with their owner, or with the team.** On a personal Drop, like drop.vitehub.dev, a new drop starts with **Restricted** access for its owner and admins. On a Drop a team runs for itself, new drops start shared with the Team.
3. **People review it** full screen. Select text or click a spot in an image to comment. The owner can invite specific people to view or comment, share with the team, who can also edit a Markdown doc together, or share a public link.
4. **The agent reads the open comments** and drops the next version. Older doc versions stay in history. Apps keep only their latest file set.

## Get started {#get-started}

Drop runs in desktop and mobile web browsers, alongside the Chrome and Firefox [browser extension](/docs/extension), the MCP server for [agents](/docs/agents), and the [Inbox CLI](/docs/agents#inbox-cli).

1. Sign in at :intro-origin with GitHub. Anyone with a GitHub account can.
2. Add Drop's MCP server to your agent. With Claude Code:

   ::mcp-snippet{client="claude"}
   ::

   The first time it connects, the client opens Drop in your browser. Allow it, and the agent acts as you. [Connect an agent](/docs/agents) has the setup for Claude, ChatGPT, Codex, Cursor, VS Code, and other clients.
3. Ask your agent to drop a plan, for example "Write a plan for the billing migration and drop it for review." It answers with the review link.

## Install the skills {#skills}

**data-explorer** turns a CSV, a JSON export or an API into one interactive dashboard page: findings, charts and tables behind tabs, with a filter sidebar. It needs no Drop account, and it's MIT.

```sh
npx skills add vite-hub/drop --skill data-explorer
```

To pick from all of [Drop's skills](/docs/agents#skill), leave out `--skill`; the [skills CLI](https://github.com/vercel-labs/skills) asks which skills and which agents:

```sh
npx skills add vite-hub/drop
```

The other skills publish to Drop, so add the MCP server first. Clients that load skills over MCP already get them from the server.

## What a drop is {#drops}

A drop is something an agent, or you, published for review:

- A **doc**: Markdown, or a self-contained HTML page. Markdown renders with tables, task lists, callouts, footnotes, Mermaid diagrams, and every [comark-ui](https://comark-ui.onmax.me) block, such as tabs, steps, diffs, metrics, and charts. HTML runs as-is, scripts included, in a sandbox.
- An **app**: a folder of static files with an `index.html`, like a prototype or a dashboard.
- A **board**: a collaborative whiteboard for flows, maps, and sketches that people and agents edit together.
- A **file** you upload: an image, a PDF, a log. Spreadsheets (CSV, TSV, XLSX, XLS, ODS) open as a read-only grid, one tab per sheet, showing the values as last saved. Videos (MP4, WebM) play in the viewer, where you [comment on a frame](/docs/review#videos). PDFs show their pages in the viewer, where you [comment on a page](/docs/review#pdfs).

Every drop opens full screen and has its own link. Docs keep earlier versions. Publishing an app replaces its files and deletes the old files. Each drop has a [lifetime](/docs/review#expiry): one nobody opens for a while goes to the Trash, unless it's kept. [Review and share](/docs/review) covers comments, sharing, Inbox, boards, versions, lifetimes, and the Trash, and [Features](/docs/features) shows each part of Drop with a screenshot.

## Plans and limits {#plans}

Quotas are off unless the operator turns them on. When they're on, everyone in the Drop gets the same plan, set in the environment. Free includes 50 drops, 100 MiB of storage, and 1,000 file writes per calendar month. An app can contain up to 300 files and 10 MiB. Pro includes any number of drops, 1 GiB, and 10,000 writes per month, with apps up to 1,000 files and 25 MiB. Unlimited has no owner limits.

A drop is one doc, app, or uploaded file with its versions. Every retained document version and app file counts toward storage. A document version uses one write; an app publish uses one per file. Temporary code images use one write and no drop slot; their bytes count until cleanup deletes them. The owner's plan applies even when someone else edits.

At a limit, your existing drops and shared links keep working. Revisions are allowed while storage and writes remain available. Moving a drop to the Trash frees its slot; its storage is freed when it's deleted for good, 15 days later or when you empty the Trash. Files a doc embeds don't take a slot. Deleting never refunds monthly writes. Monthly budgets reset at the start of each UTC calendar month. Publishing also has a short burst limit.

The Free plan also keeps at most 10 drops forever at once; Pro keeps any number. On a Drop that [bills teams](/docs/self-host#billing), everyone on a team that pays is on Pro.

Operators set `DROP_QUOTAS=true` to turn quotas on and `DROP_DEFAULT_PLAN` to `free`, `pro`, or `unlimited`; `DROP_PRO_BYTES` and `DROP_PRO_WRITES` change the Pro limits, and `DROP_PRO_DROPS` caps Pro's drops, which are unlimited unless it's set. Like every Drop setting, they're read at runtime, so a restart applies them. For other limits, [deploy your own](/docs/self-host).

## Roles {#roles}

Everyone who signs in joins as a Member. The people whose verified emails the operator lists in `DROP_ADMINS` are Admins, whichever way they sign in. Admins open **Console**, the only admin sidebar link, to manage accounts and sessions in the [ViteHub Console](https://console.vitehub.dev) and to look through what this Drop runs on: the files in Blob, the keys in KV, the database's tables, Env, Schedules, and Rate Limits. Only `DROP_ADMINS` grants the Drop Admin role. **Review shares** and **Reports** are available through Search.

The linked ViteHub team has separate access. In **Console → Members**, choose **Comments** for this app. **Off** gives no page access, **Read** lets members read page threads, and **Full** lets them post on the site too. Ordinary members can read every author’s page threads and paths in the inbox. **Mine** filters by thread author. Only admins can moderate. Site guests get no page access. Comments on individual drops and hosted sites follow their own sharing rules.

::roles-table
::

## Use ours or run your own {#your-own}

[drop.vitehub.dev](https://drop.vitehub.dev) is one Drop anyone can use. Drop is built on [ViteHub](https://vitehub.dev) and its code is public, so you can run your own on Cloudflare, Vercel, Netlify, Deno Deploy, or a server of yours. [Host it yourself](/docs/self-host) compares them. Running your own is free for one or two people; [Pricing](/pricing) covers teams of 3 or more.
