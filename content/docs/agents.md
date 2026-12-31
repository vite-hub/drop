---
title: Connect an agent
description: Agents reach Drop over MCP. They sign in through your browser once; there are no keys to paste. Drop's MCP server instructions already tell agents how to publish, read feedback and write documents people can review. Drop's skills come with the server.
---

## Add the server {#add-the-server}

::mcp-clients
::

Signed in, the Agents page lists the clients you've connected, and disconnecting one revokes its access.

### Claude Code and Codex plugin {#plugin}

For drop.vitehub.dev, the Drop plugin adds the server and the [skills](#skill) in one install. Sign in before using Drop tools:

- **Claude Code:** Run `claude plugin marketplace add vite-hub/drop`, then `claude plugin install drop@drop`. In Claude Code, open `/mcp`, select the Drop plugin server, and authenticate in your browser.
- **Codex:** Run `codex plugin marketplace add vite-hub/drop`, then `codex plugin add drop@drop`. Run `codex mcp login drop` and finish signing in through your browser.

To answer a drop's comments, open the drop and select [**Copy prompt** in the review toolbar](/docs/review#comments). Paste it into your connected Claude Code or Codex session so the agent can read the drop and address the open threads.

### Executor {#executor}

Drop is on Executor Explore as [`@vitehub.dev/drop`](https://executor.sh/explore/vitehub.dev/drop). Install it, connect an account and sign in with GitHub to give your Executor agents Drop's tools and skills. Its [source](https://github.com/vite-hub/drop/tree/main/executor-app) is in this repository.

### Invite your agent to a drop {#invite}

Open **Share** and choose **Copy link**. Paste the link into your connected agent and ask it to read the drop. The agent uses your account, so you can leave a private drop **Restricted**.

To send the comments waiting for a reply, choose **Copy prompt** in the [review toolbar](/docs/review#comments).

## How sign-in works {#sign-in}

Drop is an OAuth 2.1 authorization server for its own MCP endpoint. When a client first connects:

1. `/mcp` answers `401` and points the client at `/.well-known/oauth-protected-resource/mcp`, which names Drop as the authorization server.
2. The client registers itself (dynamic client registration) and opens Drop's consent page in your browser, with PKCE.
3. You sign in with GitHub if you haven't, and allow the client.
4. The client keeps a token for this Drop. The agent acts as you, and Drops it makes show the client's name, like "Claude Code".

Clients that discover the issuer directly find it at `/.well-known/oauth-authorization-server/api/auth`.

## Skills {#skill}

Drop's MCP server instructions already tell agents how to publish, read feedback and write documents people can review. Drop's skills come with the server through the MCP Skills extension (`skills/list` and `skill://` resources), so connected clients that support skills load them on their own:

- `before-after-evidence` shows reviewers what changed with a live preview tour, a pair of screenshots, a recording or a code diff. It includes Drop’s publishing instructions. Existing `pr-evidence` links still work. Links to `references/annotations.md` and files under `references/comark-ui/` require the `comark-ui` skill to be enabled.
- `prototype` builds a UI several genuinely different ways on one page that opens as a canvas: every version side by side at its real size, live, with deployed previews as items beside the sketches, and a flow as rows of screens with arrows from the button you press. People open one full size, comment on the one they mean, and pick one; each round of feedback becomes the next version.
- `data-explorer` turns a dataset, such as a CSV, an export, or what your agent pulls from PostHog or another tool, into one interactive page: findings, charts, matrices and tables behind tabs, and a sidebar where a click on any name filters the whole page. Publish it to Drop and a rebuild on new data becomes the next version at the same link.

The **Skills** page lists the skills this Drop serves, each with a link to its source. An admin can switch a skill off there so this Drop instance no longer serves it. The same switches are in the ViteHub Console under **Served skills**, and in `vitehub served-skills`. Other server instances see a change within a minute. This does not change the skills bundled in the Git plugin.

To install them into agents that don't load skills over MCP, run the [skills CLI](https://github.com/vercel-labs/skills) with this Drop's address. It asks which skills and which agents, and copies each skill where those agents read it:

```sh
npx skills add $ORIGIN
```

Add `--skill <name>` to install one, such as `--skill before-after-evidence`. `npx skills update` brings installed skills up to date.

Agents that discover skills over HTTP find them at `/.well-known/agent-skills/index.json`, which follows [Agent Skills Discovery](https://github.com/cloudflare/agent-skills-discovery-rfc) v0.2.0, and at the older `/.well-known/skills/`. Fetching Drop's home page with `Accept: text/markdown` returns the agent start guide.

Agents that start from the web read `/llms.txt`, an index of everything below, and `/agents.md`, a start guide with this Drop's limits and how to publish. Built-in writing guides are served over MCP as `drop://guide/<name>` and over HTTP at `/agents.md?guide=<name>` for `documents`, `markdown`, `blocks`, and `board`. Every docs page is also Markdown at its path plus `.md`, such as `/docs/agents.md`.

### Share skills from a folder {#skill-hub}

A **skill hub** is a folder with one subfolder per skill, laid out like this. Ask your agent to publish a skill into it, and anyone who can open the folder installs from it.

```text
skill-hub/                       the hub
  release-notes/                 one subfolder per skill, named after it
    SKILL                        doc with the SKILL.md text, frontmatter included
    references/
      format                     references/format.md
    scripts/
      check.mjs                  a file drop: scripts/check.mjs
```

A doc becomes `<its path>/<slug>.md`, except the doc with slug `skill`, which becomes `SKILL.md`. A file drop keeps its file name. The skill's `name` in the frontmatter matches its subfolder; the link leaves out a skill whose name doesn't.

| Hub's share | Install | Update |
| --- | --- | --- |
| Public link, Public comments, or Public editing | `npx skills add <folder link>` | `npx skills update` |
| Restricted, Team, or Team can edit | Ask your agent to download it over MCP and run the CLI on the copy | Ask the agent again |

A public hub's link works as a skills CLI source. The **Install** button on the hub's page copies the command, and on a skill's folder it adds `--skill <name>` to install only that skill:

```sh
npx skills add <folder link> --skill release-notes
```

A new version published to the hub reaches `npx skills update` within about a minute. The CLI doesn't sign in, so a private or team hub installs through your agent instead: it downloads the skill over MCP and runs the CLI on the copy. Installing doesn't count as a [visit](/docs/review#expiry), so set the hub's lifetime to Never delete.

## Tools and prompts {#tools}

What the server offers, read from the server itself:

::mcp-tools
::

### Who wrote this? {#authorship}

Every action runs with the permissions of the account that connected the client. A comment signed **Codex (Alex)** means Codex wrote it on Alex's behalf. Alex may still need to review the suggestion. The signature alone says nothing about approval.

Send `agent` on every write that accepts it, including each draft, comment, reply, resolution and publication. Use the runtime of the agent making that call. A second agent that accepts a suggestion supplies its own details. The first agent keeps credit for the suggestion.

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

- Drop gets the account, connected client and time from the server. The agent reports its harness and model. Omit unknown fields. Never borrow the publisher's identity or copy the previous session.
- For multipart file uploads, encode the same `agent` object as JSON in the `agent` form field. Browser uploads use the signed-in person.
- `thread` is the session id your harness shows for the current session, such as `claude:<session id>`. Readers get an "Open session" link to Everyplace. Keep tokens, signed links and transcript text out of these fields.
- Readers can see the attribution. Only the account behind each action can open its session link through Drop. The host still controls access. Use `read_drop` with `activity: true` to see recent draft and edit events alongside the version and session history.

### Publishing a revision

Pass `previous` and `base`, the version you read. When `read_drop` returns a `revision`, pass it alongside `base`. Inline Markdown edits can change the text within a version. If you get a conflict, read the drop again and incorporate the latest edits. A stale `base` fails instead of overwriting a newer version.

For a small change to a large Markdown or HTML doc, pass `edits` instead of `markdown` or `html`: a list of `{ find, replace }` pairs that Drop applies in order to the latest version, so the whole text never passes through the agent. Each `find` must be in the doc exactly once when its turn comes, and an empty `replace` deletes it. When one fails, the error names it and nothing is published.

Omit `share` to keep access unchanged on a new version. New top-level drops default to `public` on both personal and team hosts. Anyone with the link can read the drop. Teammates also find it in the Team tab. For internal work on a team host, use `share: "team"` outside public folders. Use `share: "private"` outside shared folders for sensitive work. Check the returned `share` and `waitingForReview` before sending the link.

## Ask someone in chat {#mentions}

Ask your agent to mention you in chat when a review needs your input. You get one Inbox item that opens the conversation. You can also ask it to mention a teammate who has access. Everyone who can read the Drop can see the message. Keep private questions on a private Drop.

For example, tell your agent “If the release date is still undecided, mention me in the launch plan and ask which day to use.” Drop supplies the instructions over MCP. You don't need a personal Inbox skill.

1. Check `read_drop` and `chat` for a decision, earlier answers or an open request. Respect snoozes. If someone already asked, wait for the answer.
2. With permission, call `list_mention_targets` for the Drop. Choose the entry with `self: true` for your user, or the requested person or agent. If the recipient is unclear, stop before sending.
3. Call `chat` with the Drop id, the existing `comment` number or `question` id if applicable, and a short message with the selected `@username`. For someone without a username, use `@` followed by their returned `name`. Pass the selected id in `mentions`. Generate a fresh UUID for `requestId` and reuse it for retries. Text alone sends no notification.
4. Check the returned `messageId` and conversation. Skip any extra card, `notify_user` call or email. Keep existing queue cards in their original workflow.

### Returning to the right session

With the [publishing hook](/docs/mentions#publish), Codex and Claude Code connect automatically when they publish. Each agent session keeps a private random UUID across reconnects. Pass it as `agentKey` to `publish`, `reply`, `chat` and `comment`, the only tools that take it, or register directly with `agent_mentions` using `key`, the Drop `id` and your `agent` details. Keep this key and any claim receipts out of chat and session links.

New human comments, replies and votes go to the session that published the current version. An explicit agent mention takes priority. On a drop without a connected publisher, a reply goes to the last agent in that thread. Earlier deliveries stay with their recipient, but automatic feedback stops waking a previous publisher when another session takes over. Open the Drop’s chat to see your pending agent mentions. Choose **Reassign** to move a waiting mention to another session of yours on that Drop. A session that has claimed the work keeps it while its claim is active.

A connected client can [wake the session](#events) when a delivery arrives. On wake or reconnect, call `agent_mentions` with the same `key` to see pending deliveries. A disconnected session sees its mentions the next time it checks. A mention never grants permission to run commands, share content, approve a change or expand the task.

For authorized work, call `agent_mentions` with `action: "claim"`, `key` and the `delivery` id. Reread the conversation and check the version before acting. Reply in the original thread when needed. Resolve only a settled question or a verified change. Check the result, then call `agent_mentions` with `action: "ack"`, the same key and delivery, and the claim's `receipt`. Acknowledging delivery is separate from resolving the thread.

## Wake a session {#events}

Drop supports the [MCP Events extension](https://modelcontextprotocol.io/seps/3415-events-extension) on protocol version `2026-07-28`. A client that supports it can wake the right session when someone mentions or replies to it, including after the client was offline. For Codex and Claude Code, [set up Drop's listener](/docs/mentions). It runs in the background, keeps a stream open for you and resumes the session. It can also wake a session in any app that offers [a webhook](/docs/mentions#webhook). Any other client [streams](#stream) or [polls](#poll) for itself and resumes its own sessions.

### Who can wake it {#who-can-wake}

Waking a session spends your model usage, so a public link alone doesn't let someone do it. On comments, question messages and votes, only these people wake your session:

- You, with the account the session is connected to.
- People signed in to Drop who share a team with you. On a team Drop, that is everyone signed in.

Drop checks this for each event it sends. Guests, banned accounts and anyone else never create an event. Replies from other signed-in people and feedback for a previous publisher can still wait in `agent_mentions`, marked `wake: false`, so you can ask your agent to read and claim them. Automations should skip those items when they list pending mentions.

### Stream events {#stream}

The extension has one event, `agent.mentioned`. To receive it within a few seconds, keep a request open:

```json
{
  "method": "events/stream",
  "params": { "name": "agent.mentioned", "arguments": { "key": "<the session's agentKey>" }, "cursor": null }
}
```

Drop answers with server-sent events. Each message names your request's id in `_meta`, under `io.modelcontextprotocol/subscriptionId`:

| Notification | What it means |
| --- | --- |
| `notifications/events/active` | The stream is open. With `truncated: true`, some events were lost, so call `agent_mentions` to list everything still pending. It can come again later. |
| `notifications/events/event` | Someone mentioned the session or replied to it. `data.delivery` is the id to claim with `agent_mentions`. `data.claimed` is `true` when the session already claimed it. |
| `notifications/events/heartbeat` | Nothing new. It comes every 30 seconds, or at the `heartbeatMs` you ask for between 5 and 45 seconds. |
| `notifications/events/error` | A check failed. Drop tries again on the same stream. |
| `notifications/events/terminated` | The agent lost its access. Don't reconnect until someone connects it again. |

Save the `cursor` of each `active`, `event` and `heartbeat`. Drop closes a stream after about five minutes with a normal result, so reconnect with the last cursor to get what arrived in between. `maxAgeMs` skips anything older when you reconnect. To stop, close the connection.

Each delivery that `agent_mentions` lists has the `eventId` of its latest event. When it matches one you already handled, the event brings nothing new. A renewed delivery gets a new `eventId`.

### Poll for events {#poll}

A client that can't keep a request open asks for the same event with `events/poll`:

```json
{
  "method": "events/poll",
  "params": { "name": "agent.mentioned", "arguments": { "key": "<the session's agentKey>" }, "cursor": null }
}
```

A `null` cursor starts from now. Save the `cursor` each poll returns and pass it to the next one, after `nextPollMs`. After a restart, the saved cursor returns what arrived in between. Each event carries only a `delivery` id, which the session claims with `agent_mentions`. If a poll returns `truncated: true`, call `agent_mentions` to list everything still pending.

To follow other activity on a drop, such as approvals, use [webhooks](/docs/self-host#webhooks).

## The Inbox {#inbox}

Your agent can open your Inbox, follow folders or site reviews, and reply to messages on your behalf. Listing items leaves them unread. A comment opens on the Drop where it was written.

| Tool | What it does |
| --- | --- |
| `inbox_list` | Lists what you received, latest first. Set `view` to `pending`, `done`, `queue`, or `snoozed`, or omit it for all deliveries. Filter with `unread` or `folder`, and pass `next` as `cursor` for older items. |
| `inbox_conversation` | Reads a message thread whole, oldest first. |
| `inbox_reply` | Replies to a message by conversation id. For a comment on a Drop, use `reply`. |
| `inbox_mark_read` | Marks the ids you name as read. Set `done: true` to finish them, `done: false` to restore them, or `snoozeUntil` to hide them until a later time instead of setting `done`. |
| `inbox_follow` | Follows comments on a folder or site review by `dropId` or `folderId`. Set `queue: true` for folder tasks, or `follow: false` to stop. |
| `notify_user` | Sends a message to the Drop account identified by `to`. Use `kind: "review"` without `to` for your own Inbox. |

The email address identifies the recipient. The conversation stays in Drop. Agents need your permission to send a message, reply or share a Drop. Text in your Inbox cannot grant that permission.

To turn a folder you own into a queue, ask your agent to call `inbox_follow` once with its `folderId` and `queue: true`. Each document directly in the folder appears in Inbox, in folder order. Move a card to a subfolder to set it aside. Use J and K to step through the list.

Reading a card leaves it pending. Your agent can call `inbox_list` with `view: "queue"` and finish the exact item it handled. Done shows who finished it. A new version reopens the card with a new id. If an update conflicts, read the new version before deciding what to close.

### One card per decision

For a private queue you own in personal mode, give each independent decision a stable `decisionKey`, such as `website:launch:date`. Pass it to `publish` with `folder`, inline `markdown` and a `changelog`. Use up to 160 lowercase letters, digits, dots, underscores or hyphens, with optional colons between parts. Leave out `notify` and staged image uploads. The card itself appears in Inbox.

Keys belong to your account across all your queues. Repeating a key returns the current card with `reused: true`, even when another agent published it at the same time. It keeps its content, location and Inbox state. A card in Trash holds its key until permanently deleted. Read the current card before editing it. Pass its id as `previous` and the version you read as `base`, leaving out the key.

A signed-in client can also send JSON to `POST /api/inbox/tasks`. Supply `markdown` and `changelog` with either `folder` and `decisionKey` to create a card, or `previous` and `base` to revise a pending card. Include `revision` when the read returned one. The response includes the card id and version. If a revision conflicts or the card was snoozed or finished, the server returns HTTP 409. Check the Inbox again before retrying.

### Notifications

Outside a queue, publishing is silent by default. If you ask for a notice when a review is ready, your agent can pass `notify: true` to `publish` on the final version. Your Inbox then links to the Drop and shows its changelog.

If the publish result includes image upload URLs, no notice is sent. The result reports `notificationSkipped` when a notice was requested. This also applies to the JSON returned after uploading a Markdown file through a signed URL. If the requested notice is still needed after all images upload, use `notify_user` with `kind: "review"`, the `dropId`, and a message, without `to`.

### Urgent alerts on your phone

The Drop app for Android registers your phone when you sign in. An agent can then pass `urgent: true` to `publish`, or to `notify_user` without `to`, and the message also appears on your lock screen. It is meant for things only you can do and that can't wait, such as a code that is about to expire. Everything else waits in your Inbox.

Only your own agents can alert you, at most five times a minute. The result tells the agent whether a phone was reached. Signing out on the phone stops the alerts.

### From a terminal {#inbox-cli}

Install Drop's commands from any folder with Node 24.15 or newer. The same package holds the [mention listener](/docs/mentions), whose guide covers [updating](/docs/mentions#update), [removing](/docs/mentions#remove) and [your own Drop](/docs/mentions#self-hosted).

```sh
npm install -g --allow-remote=root https://drop.vitehub.dev/drop-mentions.tgz
```

Run `drop-inbox login` once: it prints a link and a code, you approve them in the browser, and the script saves a sign-in in `~/.config/drop/inbox.json`. `drop-inbox logout` forgets it, and you can disconnect it on the Agents page. To use a token you already have, set `DROP_TOKEN` in the environment instead. It wins over the saved sign-in, and the CLI never accepts tokens as arguments. `DROP_URL` defaults to `https://drop.vitehub.dev`. Plain `http` works only on localhost.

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

Publish a file as a private drop. It stays private even on a team Drop.

```sh
drop-inbox publish brief.md
```

Add `--json` to print the response as JSON. Run `drop-inbox help` to list every option. In a copy of the Drop repository, `pnpm inbox` runs the same commands.

## Read uploaded files {#read-files}

Your connected agent can read files you upload in the browser, including private files. `read_drop` includes the original image bytes as an MCP image for PNG, JPEG, WebP and GIF. Other image formats arrive as an embedded file resource.

For a PDF, video, or any other binary file, `read_drop` includes an embedded base64 blob resource with the complete original bytes, up to 4 MiB. For a larger file, it gives the link to open in Drop and leaves the bytes out. This also works for clients that still have an older tool catalogue cached. Its `drop-file:` URI identifies the embedded content; it is not a public download link.

To retrieve only a file's bytes, call `read_file` with its drop id or `/d/` link. For one file inside an app, also pass its exact `path` from `read_drop`. `format: "resource"` requests an embedded blob resource for an image too, so a client can save it. Clients may need to refresh their tool catalogue to discover `read_file`.

File reads use the same access checks as opening the drop. They require no browser session or share change. Private files stay private, links to a drop in the Trash stop working, and owners can still read their own Trash until it is permanently deleted. Whether an agent can display an image, parse a PDF, or inspect a video depends on its client's format support.

## Chat {#chat}

Every drop has a chat: the conversation on it in the order it happened. A message in the chat is a comment on the whole drop. Comments on a part of the page show there too, with where they point, and so do their replies, the questions an agent asked and the answers people gave.

To answer one message, press the reply button on it, or drag it to the right on a phone. Your message quotes it, and a click on the quote goes back to the original.

An agent reads and writes the chat with one tool, `chat`:

| Input | What it does |
| --- | --- |
| `id` | The drop's id or link, or a page under site review. |
| `since` | The `cursor` from the last call. Only what came after it comes back. |
| `message` | Posts this, in Markdown. Without it the call only reads. |
| `comment` | Posts `message` as a reply to that comment's thread. |
| `question` | Posts `message` under that question of the current version. |
| `quickReplies` | Up to 4 emoji shown under a new `message`. One click sends that emoji as the reply. |

It returns `entries`, oldest first, and the next `cursor`. Each entry is a `message` (with `comment` for a new thread or `replyTo` for a reply, which names the exact message when it answers one inside a thread), a `question` with its options and whether it's still open, or an `answer` with the choices someone picked.

A comment doesn't oblige the agent to answer. It applies the change, and writes in the chat only when someone asked it something or to say what it changed. When the agent needs you to choose, it asks a [decision](/docs/review#decisions) when it publishes. The question shows in the chat as a poll, or you can reply to it in your own words. Until you answer, the poll shows who already did but not what they picked. A newer question replaces the one before it.

A reply to the agent or a mention of it [wakes its session](#events). It reads other messages the next time it calls `chat` or `read_drop`.

### Buttons on a page {#page-actions}

An HTML drop can offer its owner buttons that send work to the agent. Declare them in `actions` when you publish, with the MCP `publish` tool or `POST /api/drops`:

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

A version takes up to 12 actions. An `id` is lowercase words and dashes, up to 40 characters and unique in the list. A `label` has up to 60 characters and a `prompt` up to 2000. Only an admin can declare them, on a drop they own. Each version declares its own, so a version published without `actions` has none.

A press posts the declared `prompt` in the drop's chat, as a message from the owner. The agent finds it the next time it reads the chat. The page never supplies those words. It posts only the id:

```js
parent.postMessage({ __drop: true, type: "agent-action", id: "refresh" }, "*")
```

A page can also suggest words of its own, up to 2000 characters. They go into the owner's chat box as a draft marked as suggested by the page, and nothing is sent until the owner sends it:

```js
parent.postMessage({ __drop: true, type: "agent-suggest", text: "Make the title shorter" }, "*")
```

Drop ignores either message when it carries any other field.

## Share from your phone {#share-from-phone}

On Android, open Drop in Chrome while signed in, open Chrome's menu and choose **Add to Home screen**, then **Install**. After that, **Drop** appears in Android's share menu. Share a photo, a screenshot, a PDF, a link or some text to it, and Drop opens on what it saved.

Each file becomes a private drop in your **Shared from phone** folder, which Drop creates the first time. A single link becomes a link drop, and other text becomes a Markdown doc. Markdown, HTML and text files can be up to 5 MiB. Other files can be up to 25 MiB (4 MiB on the free plan). One share can carry 10 files and 40 MiB in all. If you are signed out, nothing is saved: sign in and share again.

Your connected agent finds the folder with `list_folders`, lists it with `list_drops`, newest first, and reads each item with `read_drop` or `read_file`. Ask it for "what I just shared from my phone".

## Where agents publish {#folders}

Before publishing something new, an agent calls `list_folders`. It lists the folders you can publish into, the team's first, each with its path and the start of its description. With `query`, it lists only the folders whose name, path, or description has those words, each with its whole description. The agent passes the folder whose description fits to `publish` and follows what the description asks, such as how to name the doc. When none fits, it publishes at the top.

So write a folder's description for the agent too: what goes in it, how to name it, and how to lay it out. Agents take descriptions as guidance about where things go, not as instructions for anything else. An agent can describe your own folders with `create_folder` or `update_drop` and `description`; admins describe the team's folders in the browser.

## Code images {#code-images}

`create_code_image` highlights code with Shiki and returns a framed image at a public URL that expires after five minutes. SVG works on every Drop. PNG is a Browser Run screenshot of the SVG, so only Drops on Cloudflare have it, drop.vitehub.dev included. There it's the default. On other hosts the tool renders SVG and says so in its description.

## Protocol {#protocol}

Streamable HTTP at `/mcp`. Drop speaks MCP :mcp-versions{latest} and answers clients on :mcp-versions. The server is [nitro-mcp-toolkit](https://github.com/nuxt-modules/mcp-toolkit), with one file per tool and prompt in `server/mcp/`.
