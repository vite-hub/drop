---
title: Introduction
description: Publish plans, docs, apps, and live site reviews from your agent, collect comments on the exact spot, and let the agent ship the next version.
---

## How it works {#how-it-works}

1. **Agents drop their work** over MCP: a Markdown plan, an HTML report, a static app, or a board.
2. **Share the link.** On drop.vitehub.dev and team hosts, new top-level drops start with a public link, so anyone with the link can read them. Choose **Team** for internal work or **Restricted** for just you and admins.
3. **Review full screen.** Highlight text, click an image, or box a page to comment. Teammates with edit access can edit Markdown docs together live.
4. **The agent publishes the next version.** It reads open comments and updates the drop. Docs keep version history; apps keep only their latest file set.

## Get started {#get-started}

1. Sign in at :intro-origin with GitHub.
2. Add Drop's MCP server to your agent. For Claude Code:

   ::mcp-snippet{client="claude"}
   ::

   On first connect, approve the client in your browser so the agent acts as you. See [Connect an agent](/docs/agents) for Claude, ChatGPT, Codex, Cursor, VS Code, and other clients.
3. Ask your agent to drop a plan, such as "Write a plan for the billing migration and drop it for review." It returns the review link.

Drop works in desktop and mobile browsers, with the Chrome and Firefox [browser extension](/docs/extension), the MCP server for [agents](/docs/agents), and the [Inbox CLI](/docs/agents#inbox-cli).

## Install the skills {#skills}

Install **data-explorer** (MIT, no Drop account needed) to turn a CSV, JSON export, or API into an interactive dashboard with tabs and filters:

```sh
npx skills add vite-hub/drop --skill data-explorer
```

Or install any of [Drop's skills](/docs/agents#skill) with the [skills CLI](https://github.com/vercel-labs/skills):

```sh
npx skills add vite-hub/drop
```

The other skills publish to Drop, so add the MCP server first. Clients that load skills over MCP get them from the server automatically.

## What a drop is {#drops}

- **Doc:** Markdown (tables, task lists, callouts, footnotes, Mermaid diagrams, and [comark-ui](https://comark-ui.onmax.me) blocks like tabs, steps, diffs, metrics, and charts) or sandboxed HTML with its own scripts.
- **App:** a folder of static files with an `index.html`, such as a prototype or dashboard.
- **Board:** an Excalidraw whiteboard that people and agents edit together.
- **File:** an image, PDF ([comment on a page](/docs/review#pdfs)), video (MP4/WebM, [comment on a frame](/docs/review#videos)), log, or spreadsheet (CSV, TSV, XLSX, XLS, ODS as a read-only multi-sheet grid).

Every drop opens full screen at its own link and has a [lifetime](/docs/review#expiry). Docs keep earlier versions; publishing an app replaces and deletes old files. See [Review and share](/docs/review) and [Features](/docs/features).

## Plans and limits {#plans}

Quotas are off unless the operator turns them on. When on, everyone gets the default plan set in the environment:

| Plan | Drops | Storage | Monthly writes | Max upload | Max app | Kept forever |
| --- | --- | --- | --- | --- | --- | --- |
| Free | 50 | 100 MiB | 1,000 | 4 MiB | 300 files, 10 MiB | 10 at once |
| Pro | Unlimited | 1 GiB | 10,000 | 25 MiB | 1,000 files, 25 MiB | Unlimited |
| Unlimited | Unlimited | Unlimited | Unlimited | 25 MiB | 1,000 files, 25 MiB | Unlimited |

Markdown, HTML, and text documents can be up to 5 MiB on all plans. Admins can upload files up to 25 MiB on any plan. On a Drop that [bills teams](/docs/self-host#billing), everyone on a paying team is on Pro.

- **Counting:** a drop is one doc, app, or file with its versions. Every retained version and app file counts toward storage. A doc version uses 1 write; an app publish uses 1 write per file. Temporary code images use 1 write and no drop slot, and count toward storage until cleaned up. Embedded doc files take no drop slot. The owner's plan applies even when someone else edits.
- **At a limit:** existing drops and shared links keep working, and revisions continue while storage and writes remain. Trashing a drop frees its slot; storage frees when permanently deleted (after 15 days or when you empty the Trash). Deleting never refunds monthly writes, which reset at the start of each UTC calendar month. Publishing also has a short burst limit.
- **Operator settings:** set `DROP_QUOTAS=true` and `DROP_DEFAULT_PLAN` (`free`, `pro`, or `unlimited`). Override Pro limits with `DROP_PRO_BYTES`, `DROP_PRO_WRITES`, and `DROP_PRO_DROPS`. All settings apply on restart. For custom limits, [deploy your own](/docs/self-host).

## Roles {#roles}

New accounts start as Members. The first person to sign in to a new Drop is the [Admin](/docs/self-host#github). Admins can read private drops and manage roles, bans, sessions, and plans (when quotas are on) in **Console → Auth → Users**. Find **Review shares** and **Reports** through Search.

Linked ViteHub team access is separate. In **Console → Members**, set **Comments** for this app: **Off** gives no page access, **Read** lets members read page threads, and **Full** lets them post on the site. Ordinary members can read every author's page threads and paths in the inbox (**Mine** filters by author). Only admins can moderate; site guests get no page access. Drop and hosted-site comments follow their own sharing rules.

::roles-table
::

## Use ours or run your own {#your-own}

[drop.vitehub.dev](https://drop.vitehub.dev) is a Drop anyone can use. Drop is built on [ViteHub](https://vitehub.dev) and source-available, so you can [host it yourself](/docs/self-host) on Cloudflare, Vercel, Netlify, Deno Deploy, or a VPS. Self-hosting is free for one or two people; see [Pricing](/pricing) for teams of 3 or more.
