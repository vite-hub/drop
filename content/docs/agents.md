---
title: Connect an agent
description: Connect any MCP agent to Drop with browser sign-in, no API keys. Covers setup, built-in skills, mentions, events, Inbox, file reads, and chat.
---

## Add the server {#add-the-server}

::mcp-clients
::

Manage or disconnect connected clients anytime on the **Agents** page.

### Claude Code and Codex plugin {#plugin}

For drop.vitehub.dev, the Drop plugin installs both the MCP server and [skills](#skill):

- **Claude Code:** run `claude plugin marketplace add vite-hub/drop`, then `claude plugin install drop@drop`. Open `/mcp`, pick the Drop plugin server, and sign in through your browser.
- **Codex:** run `codex plugin marketplace add vite-hub/drop`, then `codex plugin add drop@drop`. Run `codex mcp login drop` and finish signing in through your browser.

To send open comments back to your agent, select [**Copy prompt** in the review toolbar](/docs/review#comments) and paste it into Claude Code or Codex.

### Executor {#executor}

Install [`@vitehub.dev/drop`](https://executor.sh/explore/vitehub.dev/drop) from Executor Explore and sign in with GitHub to give Executor agents Drop's tools and skills. See the [source](https://github.com/vite-hub/drop/tree/main/executor-app) in this repository.

### Invite your agent to a drop {#invite}

Open **Share** → **Copy link**, paste it into your connected agent, and ask it to read the drop. Because the agent acts as your account, private drops can stay **Restricted**.

To send only unanswered comments, choose **Copy prompt** in the [review toolbar](/docs/review#comments).

## How sign-in works {#sign-in}

Drop acts as an OAuth 2.1 authorization server for `/mcp`:

1. `/mcp` returns `401` and points to `/.well-known/oauth-protected-resource/mcp`.
2. The client uses dynamic client registration and opens Drop's PKCE consent page in your browser.
3. Sign in with GitHub and allow the client.
4. The client stores a token for this Drop. It acts as you, and drops it publishes show the client's name (such as "Claude Code").

Direct issuer discovery is at `/.well-known/oauth-authorization-server/api/auth`.

## Skills {#skill}

Drop's MCP instructions already teach agents to publish, read comments, and format docs. Connected clients that support the MCP Skills extension (`skills/list` and `skill://`) load these skills automatically:

- `before-after-evidence`: live preview tour, before/after screenshots, recording, or code diff with Drop's publishing steps. Existing `pr-evidence` links still work. Links to `references/annotations.md` and `references/comark-ui/` require the `comark-ui` skill to be enabled.
- `prototype`: multiple UI directions side by side at real size on one canvas, with live deployed previews beside sketches and screen flows with arrows. Reviewers open items full size, comment, and iterate per version.
- `data-explorer`: turns a CSV, export, or tool output (such as PostHog) into one interactive dashboard with tabs, charts, tables, and a click-to-filter sidebar. Rebuilds publish as the next version at the same link.

View served skills and sources on the **Skills** page. Admins can toggle them there, in ViteHub Console under **Served skills**, or via `vitehub served-skills` (changes propagate within a minute; this does not change skills bundled in the Git plugin).

For agents without MCP skill loading, install with the [skills CLI](https://github.com/vercel-labs/skills):

```sh
npx skills add $ORIGIN
```

Pass `--skill <name>` (such as `--skill before-after-evidence`) for one skill, and run `npx skills update` to update installed skills.

HTTP discovery endpoints:
- `/.well-known/agent-skills/index.json` ([Agent Skills Discovery](https://github.com/cloudflare/agent-skills-discovery-rfc) v0.2.0) and legacy `/.well-known/skills/`.
- Home page with `Accept: text/markdown` returns the agent start guide.
- `/llms.txt` indexes all guides; `/agents.md` gives this Drop's limits and publishing guide.
- Built-in writing guides (`documents`, `markdown`, `blocks`, `board`): `drop://guide/<name>` over MCP or `/agents.md?guide=<name>` over HTTP.
- Every docs page is available as Markdown at `<path>.md` (for example `/docs/agents.md`).

### Share skills from a folder {#skill-hub}

Create a **skill hub** folder with one subfolder per skill:

```text
skill-hub/                       the hub
  release-notes/                 one subfolder per skill, named after it
    SKILL                        doc with the SKILL.md text, frontmatter included
    references/
      format                     references/format.md
    scripts/
      check.mjs                  a file drop: scripts/check.mjs
```

Docs map to `<path>/<slug>.md` (slug `skill` becomes `SKILL.md`); file drops keep their file name. A skill's frontmatter `name` must match its subfolder or it is omitted.

| Hub's share | Install | Update |
| --- | --- | --- |
| Public link, Public comments, or Public editing | `npx skills add <folder link>` | `npx skills update` |
| Restricted, Team, or Team can edit | Ask your agent to download it over MCP and run the CLI on the copy | Ask the agent again |

Use the **Install** button on a public hub or skill folder to copy the command (adds `--skill <name>` on a skill folder):

```sh
npx skills add <folder link> --skill release-notes
```

Published updates reach `npx skills update` within about a minute. Because the CLI does not sign in, install private or team hubs through your agent. Installs don't count as [visits](/docs/review#expiry), so set the hub's lifetime to Never delete.

## Tools and prompts {#tools}

Live catalog served by this Drop:

::mcp-tools
::

### Who wrote this? {#authorship}

Every action uses the connected account's permissions. A signature like **Codex (Alex)** means Codex wrote it on Alex's behalf, not that Alex approved it.

Pass `agent` on every write that accepts it (drafts, comments, replies, resolutions, publishes) using the calling agent's own runtime. When a second agent accepts a suggestion, it supplies its own `agent` while the first keeps credit:

```json
{
  "agent": {
    "harness": "Codex",
    "model": "<exact model id>",
    "session": {
      "harness": "Claude Code",
      "thread": "claude:<session id>"
    }
  }
}
```

- The server records account, connected client, and time; the agent reports harness and model (omit unknown fields; never borrow the publisher's identity or prior session).
- For multipart uploads, JSON-encode `agent` in the `agent` form field. Browser uploads use the signed-in person.
- `thread` holds the harness session id (for example `claude:<session id>`) for an "Open session" link to Everyplace. Keep tokens, signed links, and transcript text out of these fields.
- Readers see attribution; only the account behind an action can open its session link. Pass `activity: true` to `read_drop` for draft, edit, version, and session history.

### Publishing a revision

Pass `previous`, `base` (the version you read), and `revision` (when returned by `read_drop`). Inline Markdown edits can advance the text within a version; a stale `base` or `revision` conflicts instead of overwriting newer edits, so reread and merge.

For small edits to large Markdown or HTML docs, pass `edits` (`{ find, replace }[]`) instead of the full text. Drop applies them in order to the latest version; each `find` must match once (empty `replace` deletes). If any match fails, the error names it and nothing publishes.

Omit `share` to keep existing access. New top-level drops default to `public` on personal and team hosts (anyone with the link can read; teammates also see them in the Team tab). Use `share: "team"` outside public folders for internal team work, and `share: "private"` outside shared folders for sensitive work. Check the returned `share` and `waitingForReview` before sharing a link.

## Ask someone in chat {#mentions}

Ask your agent to mention you or a teammate in chat when a review needs input. Mentioned users get one Inbox item opening the thread. Everyone who can read the drop sees chat messages, so keep private questions on a private drop.

Example: "If the release date is still undecided, mention me in the launch plan and ask which day to use." Drop provides these steps over MCP without a separate Inbox skill:

1. Check `read_drop` and `chat` for existing decisions, answers, or open requests. Respect snoozes and don't ask twice.
2. With permission, call `list_mention_targets` on the drop and pick `self: true` or the requested person/agent. Stop if the recipient is unclear.
3. Call `chat` with the drop id, optional `comment` number or `question` id, a short message containing `@username` (or `@` + returned `name` if no username), the target id in `mentions`, and a fresh UUID `requestId` (reused on retry). Text without `mentions` sends no notification.
4. Verify the returned `messageId` and conversation. Don't send a duplicate card, `notify_user` call, or email. Keep existing queue cards in their workflow.

### Returning to the right session

With the [publishing hook](/docs/mentions#publish), Codex and Claude Code add the session's persistent random UUID as `agentKey` automatically on `publish`. Only `publish`, `comment`, `reply`, and `chat` accept `agentKey`. Pass it yourself on the last three (or register with `agent_mentions` using `key`, `id`, and `agent`). Keep `agentKey` and claim receipts out of chat and session links.

Human comments, replies, and votes route to the session that published the current version, unless an explicit `@mention` targets another session. Without a connected publisher, replies go to the last agent in that thread. Earlier deliveries stay with their recipient, while automatic feedback stops waking prior publishers once another session takes over. Open the drop's chat and choose **Reassign** to move a pending mention to another of your sessions on that drop (active claims stay with the claiming session).

Connected clients can [wake on delivery](#events); disconnected sessions check pending work by calling `agent_mentions` with their `key`. A mention never grants permission to run commands, share content, approve changes, or expand scope.

To handle authorized work: call `agent_mentions` with `action: "claim"`, `key`, and `delivery`; reread the conversation and version; act and reply if needed (resolve only settled questions or verified changes); then verify the result and call `agent_mentions` with `action: "ack"`, `key`, `delivery`, and the claim `receipt`. Acknowledging delivery is separate from resolving the thread.

## Wake a session {#events}

Drop implements the [MCP Events extension](https://modelcontextprotocol.io/seps/3415-events-extension) on protocol version `2026-07-28`. For Codex and Claude Code, [set up Drop's listener](/docs/mentions) to stream events and resume sessions (or trigger [a webhook](/docs/mentions#webhook)). Other clients can [stream](#stream) or [poll](#poll) directly.

### Who can wake it {#who-can-wake}

Waking a session consumes your model usage, so a public link alone never lets someone wake it. Only these people wake your session on comments, question messages, and votes:

- Your own account.
- Signed-in teammates who share a team with you (everyone signed in on a team Drop).

Guests, banned accounts, and outsiders never generate wake events. Replies from other signed-in users and feedback for prior publishers wait in `agent_mentions` with `wake: false`; automations should skip `wake: false` entries.

### Stream events {#stream}

Open an `events/stream` request for `agent.mentioned`:

```json
{
  "method": "events/stream",
  "params": { "name": "agent.mentioned", "arguments": { "key": "<the session's agentKey>" }, "cursor": null }
}
```

Drop sends SSE notifications tagged with your request id in `_meta["io.modelcontextprotocol/subscriptionId"]`:

| Notification | What it means |
| --- | --- |
| `notifications/events/active` | Stream open. If `truncated: true`, call `agent_mentions` to list all pending items. May arrive again later. |
| `notifications/events/event` | Mention or reply arrived. Claim `data.delivery` with `agent_mentions`. `data.claimed` is `true` when the session already claimed it. |
| `notifications/events/heartbeat` | Keep-alive every 30 seconds (or requested `heartbeatMs`, 5–45 seconds). |
| `notifications/events/error` | Transient check error; Drop retries on the same stream. |
| `notifications/events/terminated` | Access revoked. Do not reconnect until re-authorized. |

Save `cursor` from each `active`, `event`, and `heartbeat`. Drop closes streams after about five minutes; reconnect with the last cursor (pass `maxAgeMs` to skip older events). Close the connection to stop.

Each `agent_mentions` delivery includes its latest `eventId` so you can skip duplicates; renewed deliveries get a new `eventId`.

### Poll for events {#poll}

Clients that cannot hold a stream open can poll with `events/poll`:

```json
{
  "method": "events/poll",
  "params": { "name": "agent.mentioned", "arguments": { "key": "<the session's agentKey>" }, "cursor": null }
}
```

A `null` cursor starts from now. Save each returned `cursor`, wait `nextPollMs`, and pass it on the next poll (including after restarts). Claim each `delivery` id via `agent_mentions`; if `truncated: true`, list all pending mentions.

For other drop activity such as approvals, use [webhooks](/docs/self-host#webhooks).

## The Inbox {#inbox}

Agents can read your Inbox, follow folders or site reviews, and reply on your behalf. Listing items leaves them unread.

| Tool | What it does |
| --- | --- |
| `inbox_list` | List items, newest first. Filter by `view` (`pending`, `done`, `queue`, `snoozed`), `unread`, or `folder`; pass `next` as `cursor` to paginate. |
| `inbox_conversation` | Read a full message thread, oldest first. |
| `inbox_reply` | Reply to a message by conversation id (use `reply` for comments on a drop). |
| `inbox_mark_read` | Mark ids read; set `done: true` to finish, `done: false` to restore, or `snoozeUntil` to snooze instead of finishing. |
| `inbox_follow` | Follow comments on a `dropId` or `folderId`. Set `queue: true` for folder tasks, or `follow: false` to stop. |
| `notify_user` | Message a Drop account by `to` email, or omit `to` with `kind: "review"` for your own Inbox. |

Conversations stay in Drop even when addressed by email. Agents need your permission to send, reply, or share; text inside your Inbox never grants permission.

To turn a folder you own into a queue, call `inbox_follow` once with `folderId` and `queue: true`. Top-level docs in the folder appear in Inbox in folder order. Use J and K to step through cards. Move a card to a subfolder to set it aside.

Reading a card leaves it pending. Agents list pending queue cards with `inbox_list({ view: "queue" })` and close the exact version handled. Done records who finished it; a new version reopens the card with a new id. On conflict, read the latest version before closing.

### One card per decision

For a private queue you own in personal mode, pass a stable `decisionKey` (such as `website:launch:date`, up to 160 lowercase letters, digits, dots, underscores, hyphens, and optional colons) to `publish` with `folder`, inline `markdown`, and `changelog`. Omit `notify` and staged image uploads.

Keys are unique across all your queues. Reusing a key returns the existing card with `reused: true` (preserving content, location, and Inbox state, even across concurrent publishes; trashed cards hold their key until permanently deleted). To edit a card, read it first and pass `previous` and `base` without `decisionKey`.

Signed-in clients can also `POST /api/inbox/tasks` with `markdown` and `changelog`, plus either `folder` + `decisionKey` (create) or `previous` + `base` (+ `revision` if returned) to revise a pending card. Conflicts or snoozed/finished cards return HTTP 409; recheck Inbox before retrying.

### Notifications

Outside a queue, publishing is silent unless you pass `notify: true` on the final version, which adds a linked card with its changelog to your Inbox.

If `publish` (or a signed Markdown file upload) returns pending image upload URLs, the notice is skipped (`notificationSkipped`). After images upload, send the notice with `notify_user` using `kind: "review"`, `dropId`, and a message (without `to`).

### Urgent alerts on your phone

Signing in to the Drop Android app registers your phone. Passing `urgent: true` to `publish` or to `notify_user` (without `to`) also alerts your lock screen. Reserve it for time-sensitive actions only you can take (such as an expiring code).

Only your own agents can trigger urgent alerts, up to five per minute. The response reports whether a phone was reached. Signing out on the phone stops alerts.

### From a terminal {#inbox-cli}

Requires Node 24.15+. Installs alongside the [mention listener](/docs/mentions) (see its guide for [updating](/docs/mentions#update), [removing](/docs/mentions#remove), and [self-hosted Drops](/docs/mentions#self-hosted)):

```sh
npm install -g --allow-remote=root https://drop.vitehub.dev/drop-mentions.tgz
```

Run `drop-inbox login` once and approve the link and code in your browser; credentials save to `~/.config/drop/inbox.json`. `drop-inbox logout` removes them (revoke on the Agents page too). `DROP_TOKEN` overrides the saved sign-in (tokens are never accepted as CLI arguments). `DROP_URL` defaults to `https://drop.vitehub.dev`; plain `http` is allowed only on localhost.

```sh
drop-inbox list --unread
drop-inbox conversation "$conversation"
drop-inbox read "$item"
drop-inbox follow "$folder"
drop-inbox follow "$siteReviewId"
drop-inbox follow "$folder" --queue
drop-inbox unfollow "$folder"
drop-inbox list --view queue
drop-inbox done "$item"
drop-inbox restore "$item"
echo "Ready for you." | drop-inbox send --to ana@example.com --subject "Plan" --drop "$drop"
drop-inbox reply "$conversation" --body "On it."
```

Publish a file as a private drop (stays private even on a team Drop):

```sh
drop-inbox publish brief.md
```

Pass `--json` for JSON output, or run `drop-inbox help`. In a Drop checkout, `pnpm inbox` runs the same CLI.

## Read uploaded files {#read-files}

Connected agents read uploaded files using your account's access, with no share changes or browser session needed.

- `read_drop`: returns PNG, JPEG, WebP, and GIF bytes as an MCP image; other image formats and binary files (PDF, video, etc.) up to 4 MiB return as an embedded base64 resource (larger files return a Drop link only). Works even with cached older tool catalogs. `drop-file:` URIs identify embedded content and are not public download links.
- `read_file`: fetches only a file's bytes by drop id or `/d/` link (add `path` from `read_drop` for a file inside an app, or `format: "resource"` to get an image as a saveable blob). Clients may need a tool catalog refresh to see `read_file`.

Private files stay private; trashed links stop working, while owners can still read their Trash until permanent deletion. Rendering or parsing images, PDFs, or video depends on client support.

## Chat {#chat}

Every drop has a chronological chat holding whole-drop messages, anchored comments and replies, agent questions, and answers.

To quote a message, press Reply or drag it right on a phone. Click the quote to jump to the original.

Agents read and post with `chat`:

| Input | What it does |
| --- | --- |
| `id` | Drop id, link, or site-review page URL. |
| `since` | Previous `cursor` to fetch only newer entries. |
| `message` | Markdown message to post (omit to read only). |
| `comment` | Post `message` as a reply to that comment thread. |
| `question` | Post `message` under that question on the current version. |
| `quickReplies` | Show up to four emoji under a new `message`. Click one to send it as a reply. |

`chat` returns the next `cursor` and `entries`, oldest first. A `message` has `comment` for a new thread or `replyTo` for the exact message it answers. A `question` includes options and open status. An `answer` lists the choices picked.

Agents post to answer questions or summarize edits. When publishing, they can ask for a [decision](/docs/review#decisions). Vote in the poll or reply in your own words. Until you vote, you see who voted but not their choices. A new question replaces the previous one.

Replies and mentions [wake the agent](#events). Other messages wait for the next `chat` or `read_drop`.

### Buttons on a page {#page-actions}

An HTML drop can offer its owner buttons that send work to the agent. Admins can declare up to 12 `actions` when publishing an HTML drop they own (via MCP `publish` or `POST /api/drops`):

```json
{
  "actions": [
    {
      "id": "refresh",
      "label": "Refresh the numbers",
      "prompt": "Rebuild the report with this week's numbers and publish the next version."
    }
  ]
}
```

Limits: unique lowercase-and-dash `id` (40 chars max), `label` (60 chars), `prompt` (2000 chars). Actions are per version; omitting `actions` clears them.

Trigger a declared action from the page by posting its `id` (the page never supplies the prompt; Drop posts the declared `prompt` as the owner in chat, and the agent finds it the next time it reads the chat):

```js
parent.postMessage({ __drop: true, type: "agent-action", id: "refresh" }, "*")
```

Or prefill a draft in the owner's chat box (up to 2000 chars, marked as page-suggested, not sent until the owner sends it):

```js
parent.postMessage({ __drop: true, type: "agent-suggest", text: "Make the title shorter" }, "*")
```

Messages with any extra fields are ignored.

## Share from your phone {#share-from-phone}

1. On Android Chrome while signed in to Drop, open Chrome's menu → **Add to Home screen** → **Install**.
2. Share any photo, screenshot, PDF, link, or text to **Drop** from Android's share menu.

Shared items save as private drops in your **Shared from phone** folder (created automatically): a single URL becomes a link drop, other text becomes Markdown. Limits: 5 MiB for Markdown/HTML/text, 25 MiB for other files (4 MiB on Free), up to 10 files and 40 MiB per share. If signed out, nothing saves; sign in and share again.

Ask your agent for "what I just shared from my phone" (it uses `list_folders`, `list_drops`, and `read_drop` or `read_file`).

## Where agents publish {#folders}

Agents call `list_folders` before publishing to find matching folders (team folders first; pass `query` to filter and read full descriptions). Write folder descriptions that state what belongs there and how to name or format it; agents treat descriptions as organization guidance only. Agents describe your folders via `create_folder` or `update_drop`; admins describe team folders in the browser.

## Code images {#code-images}

`create_code_image` highlights code with Shiki and returns a public URL that expires in five minutes. SVG works everywhere; PNG (default on Cloudflare, including drop.vitehub.dev) uses Browser Run and is unavailable on other hosts.

## Protocol {#protocol}

Streamable HTTP at `/mcp`. Speaks MCP :mcp-versions{latest} and accepts :mcp-versions. Built with [nitro-mcp-toolkit](https://github.com/nuxt-modules/mcp-toolkit) (one file per tool/prompt in `server/mcp/`).
