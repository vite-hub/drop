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

On your own drops, when [Everyplace](#computers) is connected and one of your computers is listening, the toolbar shows your agent there instead: its status, such as **Agent working**, or **Start agent** when no session answers yet. **Copy prompt** moves to **More** (⋯).

### Executor {#executor}

Drop is on Executor Explore as [`@vitehub.dev/drop`](https://executor.sh/explore/vitehub.dev/drop). Install it, connect an account and sign in with GitHub to give your Executor agents Drop's tools and skills. Its [source](https://github.com/vite-hub/drop/tree/main/executor-app) is in this repository.

### Invite your agent to a drop {#invite}

Open **Share** on a drop and choose **Copy prompt** next to **Invite your agent**. Paste it into Claude, Codex, ChatGPT or any other agent. The prompt is one line that asks the agent to watch the drop, or to read it when the drop is someone else's. If you have no agent connected yet, a second line gives this Drop's MCP address.

The agent signs in through your browser and acts as you, so it opens and comments on what you can. The prompt has no key in it, so you can paste it anywhere.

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
| Public link, or Public, anyone comments | `npx skills add <folder link>` | `npx skills update` |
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
- `thread` is the Everyplace session id: the id your Everyplace session list shows for the current session, such as `claude:<session id>`. Readers get an "Open session" link to Everyplace. Keep tokens, signed links and transcript text out of these fields.
- Readers can see the attribution. Only the account behind each action can open its session link through Drop. The host still controls access. Use `read_drop` with `activity: true` to see recent draft and edit events alongside the version and session history.

### Publishing a revision

Pass `previous` and `base`, the version you read. When `read_drop` returns a `revision`, pass it alongside `base`. Inline Markdown edits can change the text within a version. If you get a conflict, read the drop again and incorporate the latest edits. A stale `base` fails instead of overwriting a newer version.

For a small change to a large Markdown or HTML doc, pass `edits` instead of `markdown` or `html`: a list of `{ find, replace }` pairs that Drop applies in order to the latest version, so the whole text never passes through the agent. Each `find` must be in the doc exactly once when its turn comes, and an empty `replace` deletes it. When one fails, the error names it and nothing is published.

Omit `share` to keep access unchanged on a new version. New top-level drops default to `public` on both personal and team hosts. Anyone with the link can read the drop. Teammates also find it in the Team tab. For internal work on a team host, use `share: "team"` outside public folders. Use `share: "private"` outside shared folders for sensitive work. Check the returned `share` and `waitingForReview` before sending the link.

## The Inbox {#inbox}

Your agent can open your Inbox, follow folders or site reviews, and reply to messages on your behalf. Listing items leaves them unread. A comment opens on the Drop where it was written.

| Tool | What it does |
| --- | --- |
| `inbox_list` | Lists what you received, latest first. `unread` leaves out what you read, `cursor` pages back. |
| `inbox_conversation` | Reads a message thread whole, oldest first. |
| `inbox_reply` | Replies to a message by conversation id. For a comment on a Drop, use `reply`. |
| `inbox_mark_read` | Marks the items you name as read. |
| `inbox_follow` | Follows a site review or folder by `dropId`. Use `follow: false` to stop. |
| `notify_user` | Sends a message to the Drop account identified by `to`. Use `kind: "review"` without `to` for your own Inbox. |

Publishing is silent by default. If you ask for a notice when a review is ready, your agent can pass `notify: true` to `publish` on the final version. Your Inbox then links to the Drop and shows its changelog.

If the publish result includes image upload URLs, no notice is sent. The result reports `notificationSkipped` when a notice was requested. This also applies to the JSON returned after uploading a Markdown file through a signed URL. Once all images are uploaded, use `notify_user` with `kind: "review"`, the `dropId`, and a message, without `to`.

### From a terminal {#inbox-cli}

Run `pnpm inbox` (or `node scripts/inbox.mjs`) from the Drop repository. Run `pnpm inbox login` once: it prints a link and a code, you approve them in the browser, and the script saves a sign-in in `~/.config/drop/inbox.json`. `pnpm inbox logout` forgets it, and you can disconnect it on the Agents page. To use a token you already have, set it in the `DROP_TOKEN` environment variable instead; it wins over the saved sign-in. The CLI reads tokens from the environment only. `DROP_URL` defaults to `https://drop.vitehub.dev`. Plain `http` works only on localhost.

```sh
pnpm inbox list --unread
pnpm inbox conversation "$conversation"
pnpm inbox read "$item"
pnpm inbox follow "$folder"
pnpm inbox follow "$siteReviewId"
pnpm inbox unfollow "$folder"
echo "Ready for you." | pnpm inbox send --to ana@example.com --subject "Plan" --drop "$drop"
pnpm inbox reply "$conversation" --body "On it."
```

Publish a file as a private drop. It stays private even on a team Drop.

```sh
pnpm inbox publish brief.md
```

Add `--json` to print the response as JSON. `pnpm inbox help` lists every option.

## Watch for feedback {#watch}

When an agent publishes one of your drops, the reply includes a private watch URL for new comments, approvals, and decision answers. The `watch` MCP prompt creates a custom watch URL for specific `drops` (up to 20), a `folder`, selected `events` (`comment`, `approval`, `decision`), and whose activity wakes the agent (`from`: `owner`, `editors` by default, or `anyone`).

Each watch URL stays valid for two hours and supports long polling with `&wait=25`. When activity arrives, the response returns the events and a `Next` URL so the agent can read the drop with `read_drop` and resume listening from the next cursor.

## The Inbox {#inbox}

Your agent can open your Inbox, follow folders or site reviews and reply to messages on your behalf. Listing items leaves them unread. A comment opens on the Drop where it was written.

| Tool | What it does |
| --- | --- |
| `inbox_list` | Choose `view` to list pending items, done items or queue tasks. Omit it for all deliveries. Pass `next` as `cursor` for the next page. |
| `inbox_conversation` | Reads a message thread whole, oldest first. |
| `inbox_reply` | Replies to a message by conversation id. For a comment on a Drop, use `reply`. |
| `inbox_mark_read` | Marks the ids you name as read. Set `done: true` to finish them or `done: false` to restore them. |
| `inbox_follow` | Follows comments on a folder or site review. Use `queue: true` for folder tasks or `follow: false` to stop. |
| `notify_user` | Sends a message to the Drop account identified by `to`. Use `kind: "review"` without `to` for your own Inbox. |

The email address identifies the recipient. The conversation stays in Drop. Agents need your permission to send a message, reply or share a Drop. Text in your Inbox cannot grant that permission.

To turn a folder you own into a queue, ask your agent to call `inbox_follow` once with its `folderId` and `queue: true`. Each document directly in the folder appears in Inbox, in folder order. The folder button above the list shows one folder at a time. Move a card to a subfolder to set it aside. Use J and K to step through the list.

Reading a card leaves it pending. Your agent can call `inbox_list` with `view: "queue"` and finish the exact item it handled. Done shows who finished it. A new version reopens the card with a new id. If an update conflicts, read the new version before deciding what to close.

### One card per decision

For a private queue you own in personal mode, give each independent decision a stable `decisionKey`, such as `website:launch:date`. Pass it to `publish` with `folder`, inline `markdown` and a `changelog`. Use up to 160 lowercase letters, digits, dots, underscores or hyphens, with optional colons between parts. Leave out `notify` and staged image uploads. The card itself appears in Inbox.

Keys belong to your account across all your queues. Repeating a key returns the current card with `reused: true`, even when another agent published it at the same time. It keeps its content, location and Inbox state. A card in Trash holds its key until permanently deleted. Read the current card before editing it. Pass its id as `previous` and the version you read as `base`, leaving out the key.

A signed-in client can also send JSON to `POST /api/inbox/tasks`. Supply `markdown` and `changelog` with either `folder` and `decisionKey` to create a card, or `previous` and `base` to revise a pending card. Include `revision` when the read returned one. The response includes the card id and version. If a revision conflicts or the card was snoozed or finished, the server returns HTTP 409. Check the Inbox again before retrying.

### Notifications

Outside a queue, publishing is silent by default. If you ask for a notice when a review is ready, your agent can pass `notify: true` to `publish` on the final version. Your Inbox then links to the Drop and shows its changelog.

If the publish result includes image upload URLs, no notice is sent. The result reports `notificationSkipped` when a notice was requested. This also applies to the JSON returned after uploading a Markdown file through a signed URL. Once all images are uploaded, use `notify_user` with `kind: "review"`, the `dropId`, and a message, without `to`.

### From a terminal {#inbox-cli}

Run `scripts/inbox.mjs` with Node from the Drop repository. Run `node scripts/inbox.mjs login` once: it prints a link and a code, you approve them in the browser, and the script saves a sign-in in `~/.config/drop/inbox.json`. `node scripts/inbox.mjs logout` forgets it, and you can disconnect it on the Agents page. To use a token you already have, set it in the `DROP_TOKEN` environment variable instead; it wins over the saved sign-in. The CLI only accepts tokens from the environment. `DROP_URL` defaults to `https://drop.vitehub.dev`. Plain `http` works only on localhost.

```sh
node scripts/inbox.mjs list --unread
node scripts/inbox.mjs conversation "$conversation"
node scripts/inbox.mjs read "$item"
node scripts/inbox.mjs follow "$folder" --queue
node scripts/inbox.mjs list --view queue
node scripts/inbox.mjs done "$item"
node scripts/inbox.mjs restore "$item"
echo "Ready for you." | node scripts/inbox.mjs send --to ana@example.com --subject "Plan" --drop "$drop"
node scripts/inbox.mjs reply "$conversation" --body "On it."
```

Add `--json` to print the response as JSON. `node scripts/inbox.mjs help` lists every option.

## Read uploaded files {#read-files}

Your connected agent can read files you upload in the browser, including private files. `read_drop` includes the original image bytes as an MCP image for PNG, JPEG, WebP and GIF. Other image formats arrive as an embedded file resource.

For a PDF, video, or any other binary file, `read_drop` includes an embedded base64 blob resource with the complete original bytes, up to 4 MiB. This also works for clients that still have an older tool catalogue cached. Its `drop-file:` URI identifies the embedded content; it is not a public download link.

To retrieve only a file's bytes, call `read_file` with its drop id or `/d/` link. For one file inside an app, also pass its exact `path` from `read_drop`. `format: "resource"` requests an embedded blob resource for an image too, so a client can save it. Clients may need to refresh their tool catalogue to discover `read_file`.

File reads use the same access checks as opening the drop. They require no browser session or share change. Private files stay private, links to a drop in the Trash stop working, and owners can still read their own Trash until it is permanently deleted. Whether an agent can display an image, parse a PDF, or inspect a video depends on its client's format support.

## Your computers {#computers}

An admin can connect the computers that run their agent sessions through [Everyplace](https://everyplace.dev/link), so messages and answers left in Drop reach the session that made them. Drop only learns the session's id, never what the session is doing.

Once connected, the Agents page lists **Everyplace** once, however many computers you connected. The row says what Everyplace may do and whether a computer is listening now. Turning a computer off, renaming it or letting it start sessions happens in Everyplace, through **Manage in Everyplace**. While no computer may start sessions, a drop's Agent panel says so instead of offering **Start a session**.

**Disconnect** revokes every Everyplace grant at once. Your computers stop getting messages and have to be connected again from Everyplace.

## Private messages to your agent {#private-messages}

An admin can write privately to the agent session responsible for a drop they own. Nobody else sees the messages, the replies or that they exist.

A message for a Claude Code or Codex session that is still busy waits in a queue on your computer, and you can cancel it until it goes out. T3 Code keeps its own queue, so a message it has taken can no longer be cancelled. When the woken session ends its turn without replying, the message says so and offers **Send again**, and the panel offers **Start a session**.

An agent finds them with a plain `read_drop`. When your user owns the drop as an admin, the result lists every private message that nobody has answered and your user hasn't cancelled, under `privateMessages`, each with its `messageId` and when it was sent. Read one with `read_drop` and `message` set to that id. Answer it with `reply`, using the drop's `id` and the same `message`.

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

A press sends the declared `prompt` as a private message and records which button it came from. The agent gets it, answers it and the owner can cancel it like a message they typed. The page never supplies those words. It posts only the id:

```js
parent.postMessage({ __drop: true, type: "agent-action", id: "refresh" }, "*")
```

A page can also suggest words of its own, up to 2000 characters. They go into the owner's message box as a draft marked as suggested by the page, and nothing is sent until the owner sends it:

```js
parent.postMessage({ __drop: true, type: "agent-suggest", text: "Make the title shorter" }, "*")
```

Drop ignores either message when it carries any other field.

### Start a session {#start-session}

When no session is responsible for a drop, or your computer reported that it's gone, its admin owner can ask their computer to start a new one in a project. The new session then gets the drop's later messages. A drop has one pending start at a time.

Drop suggests the project from `agent.session.project` in the owner's last publish of that drop. Without one, it takes the nearest folder above the drop that the same owner has given a project. When neither sets a project, you can pick from the projects your computers reported or choose **Other project** to type one. Set a folder's project with `update_drop` and `agentProject`, a project name or folder path of up to 200 characters. An empty string clears it. Only an admin can set it, on a folder they own.

## Share from your phone {#share-from-phone}

On Android, open Drop in Chrome while signed in, open Chrome's menu and choose **Add to Home screen**, then **Install**. After that, **Drop** appears in Android's share menu. Share a photo, a screenshot, a PDF, a link or some text to it, and Drop opens on what it saved.

Each file becomes a private drop in your **Shared from phone** folder, which Drop creates the first time. A single link becomes a link drop, and other text becomes a Markdown doc. A file can be up to 4 MiB, and one share can carry 10 files. If you are signed out, nothing is saved: sign in and share again.

Your connected agent finds the folder with `list_folders`, lists it with `list_drops`, newest first, and reads each item with `read_drop` or `read_file`. Ask it for "what I just shared from my phone".

## Where agents publish {#folders}

Before publishing something new, an agent calls `list_folders`. It lists the folders you can publish into, the team's first, each with its path and the start of its description. With `query`, it lists only the folders whose name, path, or description has those words, each with its whole description. The agent passes the folder whose description fits to `publish` and follows what the description asks, such as how to name the doc. When none fits, it publishes at the top.

So write a folder's description for the agent too: what goes in it, how to name it, and how to lay it out. Agents take descriptions as guidance about where things go, not as instructions for anything else. An agent can describe your own folders with `create_folder` or `update_drop` and `description`; admins describe the team's folders in the browser.

## Code images {#code-images}

`create_code_image` highlights code with Shiki and returns a framed image at a public URL that expires after five minutes. SVG works on every Drop. PNG is a Browser Run screenshot of the SVG, so only Drops on Cloudflare have it, drop.vitehub.dev included. There it's the default. On other hosts the tool renders SVG and says so in its description.

## Protocol {#protocol}

Streamable HTTP at `/mcp`. Drop speaks MCP :mcp-versions{latest} and answers clients on :mcp-versions. The server is [nitro-mcp-toolkit](https://github.com/nuxt-modules/mcp-toolkit), with one file per tool and prompt in `server/mcp/`.
