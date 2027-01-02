---
title: Review and share
description: Docs, apps, videos, PDFs, folders, comments, sharing, live editing, versions, and lifetimes in Drop.
---

## Docs {#docs}

A **doc** is Markdown, sandboxed HTML, or an uploaded file (image, video, PDF, spreadsheet). Markdown, HTML, and text files can be up to 5 MiB; other files up to 25 MiB (4 MiB on Free). Agents publish via `publish` with `markdown`, `html`, or `file`; people upload from the Drops page.

Markdown supports tables, task lists, callouts, footnotes, Mermaid diagrams, and [comark-ui](https://comark-ui.onmax.me) blocks (tabs, steps, diffs, metrics, charts). HTML runs with its own scripts in a sandbox isolated from your session (with its own origin for storage and history when the Drop configures a separate app domain).

Embedded Drop images belong to their doc, inherit its access, and trash with it. Agents can attach up to 30 PNG, JPEG, GIF, or WebP images per `publish` call by referencing `./A.png` and passing `images`.

Click **#** beside a Markdown heading to copy a section link; the URL tracks outline navigation. Use an image's corner button to copy its URL, or video settings to copy a timestamped link (`#t=`) or frame.

## Videos {#videos}

Uploaded MP4 and WebM videos play in the viewer. Append `?t=` to jump to a timestamp (`?t=75`, `?t=1:15`, or `?t=1m15s`).

| Button in the player | What it does |
| --- | --- |
| **Comment on this frame** | Pauses and opens a frame still to click a spot or drag an area. See [Comments](#comments). |
| **Copy link** | Copies the link at the current second. |
| **Copy frame** | Copies the current frame as PNG. |

## PDFs {#pdfs}

Uploaded PDFs render page by page with selectable text and working links. Use the top bar to jump by page number or adjust zoom (click the percentage to fit width).

| Button in the bar | What it does |
| --- | --- |
| **Comment on page** | Opens the current page as a still to click a spot or drag an area. See [Comments](#comments). |

### Rules for HTML plans

::plan-rules
::

## Apps {#apps}

An **app** is a folder of static files with an `index.html`, up to 1,000 files and 25 MiB (300 files and 10 MiB on Free). Publish small apps inline with `publish` and `files`:

```js
publish({
  title: "Launch board",
  files: { "index.html": "…", "app.js": "…", "data.json": "[…]" },
  changelog: "First board with the launch checklist",
  lifetime: "temporary"
})
```

Relative links, CSS, ES modules, and `fetch("data.json")` work as on a static host.

- **Built archives** (Vite `dist/`, prerendered Nuxt, Slidev): call `publish` with `archive: {}`, then run `tar -czf - -C dist . | curl -T - '<uploadUrl>'`. Requires a wildcard `DROP_CONTENT_ORIGIN` ([Give apps their own domain](/docs/self-host#content-origin)). Build for `/` since each app runs at its own origin root. Each archive replaces all files.
- **Large multipart apps** (self-hosted with `DROP_APP_MULTIPART=true`): call `publish` with `archive: { multipart: true }`, download `/upload-app.mjs`, and run `node upload-app.mjs dist '<uploadUrl>'` within one hour. Re-running resumes interrupted uploads; updates upload only changed files while the live version stays up until completion.
- **Deep links:** open any route via `?path=/guide/setup#install` or `/d/<key>/<slug>/guide/setup#install`. The address bar tracks in-app navigation so **Copy link** keeps the current page. Missing routes fall back to `404.html` or `index.html` (SPA). `publish` and `read_drop` return each page link.
- **Presenting & standalone tabs:** press **Present** in the review bar for Slidev presenter view + projector window. For other apps/HTML, use **Open in new window** in :kbd[⌘K] (**Ctrl+K**) or **More** (⋯). On Pro or quota-free self-hosted Drops with a [wildcard content origin](/docs/self-host#content-origin) sharing a site (such as `https://*.drop-usercontent.example.com`), choose **Open app in new tab** or **Open with cross-origin isolation** (for `SharedArrayBuffer`; external assets must allow cross-origin loading). Each mode has separate storage/service workers and keeps access for 12 hours (reopen from Drop when expired).

### Server apps

Publish a built Node server (Nitro/Nuxt `.output`, or any `PORT` server) via `publish` with `archive: { server: {} }`. Drop starts Nitro with `node server/index.mjs`; otherwise pass `server: { command: ["node", "server.js"] }` and public `env`. The app reads its URL from `DROP_APP_URL`.

The server runs in each reader's browser on the app's own origin (never on Drop), so API routes, form posts, and cookies work while data stays in that tab and resets on visit. Limits: unpacks up to 4× app size, 100 MiB (40 MiB on Free), `.tar.gz` under ~30 MiB. Only the latest version runs. On failure, the viewer shows logs and **Restart** (mobile waits for **Start**; also **Restart server** in :kbd[⌘K] and **Open app in new tab**).

Requires a [wildcard content origin](/docs/self-host#content-origin) and a recent Chrome, Edge, Firefox, or Safari (Firefox and Safari use cross-origin isolation, so external images must allow it).

To call operator-configured [API connections](/docs/self-host#connections), pass `server: { connections: { API_URL: "crm" } }` and call `process.env.API_URL` (same-origin gateway; Drop adds credentials server-side). Connections return 403 until a Drop admin clicks **Approve** (per version; revocable with **Remove approval**; disabled while public). In Safari, open the app in its own tab so the connection cookie works.

Apps needing a hosted database or backend belong on a preview reviewed as a [site](/docs/sites).

## Folders {#folders}

Group related drops in a folder via **New › Folder** or `create_folder` + `publish({ folder })` (up to 8 levels deep; move drops via **Move to Folder** in the menu or Details). Sharing a folder shares everything inside. Individual drops can have wider access. Folders expire, move to Trash, and restore with their contents. Folders don't count toward drop quotas; their drops do.

- **Public editing:** in **Share**, lets signed-in users and their agents publish new versions of docs, HTML, apps, files, and images inside the folder and subfolders (not live Markdown editing or replacing comment attachments; boards, site reviews, and links stay comment-only; guests can comment). Switching back to **Public comments** revokes edit access.
- Use the arrows beside the count below the toolbar or press :kbd[J] for the next drop and :kbd[K] for the previous one. In Zen mode, press the handle to reveal the controls. On phones, tap the dots below the toolbar.
- Click the count or press <kbd>[</kbd> to list drops in folder order. Choose a drop or open the folder. If you can add drops, **+** beside the count creates a doc, board, or site.
- Below the list, **Copy folder** copies the folder name and drops as Markdown links. **Copy folder link** copies its share link. Neither changes who can open them.
- Tabs show related drops in title order or canvas options. Adding a drop to a folder doesn't give it a tab.
- Browse images with arrows, thumbnails, <kbd>←</kbd>/<kbd>→</kbd>, or a swipe. Open **Canvas** to pan and zoom across drops. **Fit** shows all drops again. This browser remembers each folder's view.
- **Status & links:** folder lists show unanswered questions (`+N` if more) or the latest answer/approval (with version for older ones). Agents can link a drop from another folder (marked ↗) without copying it and read answers via `read_drop` on the folder.
- **Folder descriptions:** add up to 2,000 characters in Details stating what belongs there and how to name/format it (for example: "Notes from calls, one doc per meeting, named YYYY-MM-DD-topic. Start with who was there, then decisions, then action items."). Agents read descriptions with `list_folders` before publishing.

### Team folders

On a team Drop, admins create team folders with the team switch under **New › Folder**. Everyone on the team and their agents can add drops (each counts toward its publisher's plan).

- Team folders never expire and cannot be Restricted.
- Only admins rename, describe, share, trash, or add subfolders.
- Any teammate can trash a drop in a team folder from the browser; it goes to its owner's Trash, where the owner or an admin can restore it.

Find drops across folders with [Search](/docs/features#search).

## Comments {#comments}

| To comment on | Do this |
| --- | --- |
| Text | Select it and pick **Comment** to quote it in **Chat**. |
| Text you'd word differently | Select it and pick **Suggest**, then enter replacement text (or clear it to suggest deletion). Editors click **Accept** to publish a new version and resolve it; **Undo** restores the prior text and reopens it. |
| An image | On a Markdown doc or image drop, click to zoom, then click a spot or drag an area. On HTML/apps, use **Box**. |
| A video's frame | Click **Comment on this frame** in the player, then click or drag on the still. A seek-bar marker reopens the frame and thread; agents receive the frame image. |
| A PDF's page | Click **Comment on page** in the bar, then click or drag on the page. The pin stays on that page; agents receive page number and image. |
| An element or area | Choose **Box** above the chat message or press :kbd[C]. Click an element or drag a rectangle to attach it in chat. A new pick replaces the previous one. Click **X** to remove it. |
| Freehand markup | Pick **Draw** in **Chat** (or press :kbd[B] while hovering). See [Draw](#marker). |
| The whole page | Open **Chat** and write a message. |

Comments appear immediately with a clock icon until saved. **Offline**, they queue in the browser across reloads, show **Waiting to send** after a couple of seconds, and warn before closing the tab or signing out.

If Drop rejects a comment, the draft stays with a reason:

| It says | What you can do |
| --- | --- |
| **Sign in to send** | Sign in again to send automatically, or **Discard**. |
| The plan's limit | Click **Send again** once space is available. |
| **This drop no longer takes comments** | **Copy** or **Discard** the draft. |
| Why (such as an oversized image) | **Edit** to retry, or **Discard**. |

Click the toolbar clock (or **Unsent comments** at the bottom outside the viewer) to manage queued comments across drops, click **Send all**, or **Discard**. If your session expired, sign back in with the same account to recover drafts. When a drop no longer accepts comments, expand **Recover draft** to download images or discard it.

Click a pin to open its thread in a tab beside **Chat**. Use **Copy link** to share it. The author, owner, or admin can choose **Mark as done** above the reply field to close the thread and hide its pin. **Undo**, **Reopen**, or a human reply reopens it, while an agent reply leaves it closed. Guests see their own comments in the browser they used, but resolving or deleting requires signing in.

Agents read threads with `read_drop` or `address_feedback`, apply suggestions with `accept_suggestion`, and resolve addressed threads on publish (replying only to answer questions or note blockers). **Copy feedback for your agent** exports open comments as Markdown.

Reply to or [mention your agent](/docs/agents#mentions) to trigger edits at the same link; add **"just notify me"** if you only want updates without edits or resolutions. **Copy prompt** copies a link targeting only the comments waiting when copied (pass it to `read_drop` or `curl`; append `.md` for the doc alone).

Live presence updates replies, resolutions, and versions without reload on Realtime hosts for signed-in users with access; others see updates on tab focus or reload.

For running websites and previews, see [Review a live site](/docs/sites).

### Review toolbar {#toolbar}

Docs and apps show a review pill at the bottom starting with **Chat**, **Share**, Inbox, and **More** (⋯ or :kbd[I]). Click a picture or quote in chat to return to its spot.

Hover a message for **Reply** to quote it in chat or **Start a thread** to open a separate conversation. Further replies go in the thread, as do replies to comments on the page. Each thread shows its reply count and how many are new. Click **new** at the top to open the next unread thread. Each thread has its own tab with **Box**, **Draw**, and **Design** where available. Click **+** to open another thread. Press :kbd[Esc] to return to chat.

Read-only viewers see **Comments** in place of **Chat**. **Copy prompt** appears to the left of **Chat** when unresolved comments wait for an answer. **More** holds Activity, Download original, Copy as Markdown, Pin, Move to folder, Lifetime, Width, Marker, Rulers and guides, Measure, Design mode, X-ray, Device mode, Zen mode, All comments, and **Customize pill…** (pick bar actions, toggle labels with **Aa**, drag or arrow-reorder, or reset). Shortcuts work while the page has focus (in apps, only once a tool is active).

| Tool | Key | What it does |
| --- | --- | --- |
| Browse | :kbd[V] | Page handles its own clicks. |
| Box | :kbd[C] :kbd[R] | Click a highlighted element or drag an area to attach a picture. |
| Draw | :kbd[B] | Freeze the page and draw on a snapshot. See [Draw](#marker). |
| Measure | :kbd[S] | Inspect size, padding, margin, font, colors, gap, and radius. Click one element and hover another for distances. |
| Design mode | :kbd[M] | Move, restyle, and reword HTML/app elements as a comment ([Design mode](#move)). On Markdown docs, copies as Markdown. |
| Rulers and guides | :kbd[U] | Top/left pixel rulers (works on images and Markdown). Drag guides out; drag back or double-click to remove. |
| X-ray | :kbd[X] | Outline every element without shifting layout. |
| Hide comments | | Choose it under **More** to hide pins and highlights. |

:kbd[Esc] unpicks Measure, then returns to Browse.

- **Zen mode** (:kbd[Z] or under **More**): hides the Markdown outline and properties box, folding the toolbar into a small handle with open comment count and presence dots. Saved per browser; press :kbd[Z] or :kbd[Esc] to exit.
- **Export as PDF** (Markdown header or :kbd[⌘K]): waits for lazy images, videos, embeds, and PDFs to load, then opens print in light colors without pins (browser :kbd[⌘P] does not wait for unloaded media).
- **Include comments** (menu beside **Copy** on Markdown docs with open comments): appends open threads and replies to Copy as Markdown, download, and Export as PDF (excludes resolved threads; resets off on reopen).

### Draw {#marker}

Press :kbd[B] while hovering what you want to mark to freeze the page (including open menus or tooltips) and draw. **Chat** shows three colors and **Undo**. On phones or with chat closed, the toolbar shows all drawing tools.

| Tool | Key | What it does |
| --- | --- | --- |
| Marker | :kbd[B] | Translucent highlighter (:kbd[Shift] for straight line). |
| Pen | :kbd[P] | Thin stroke (:kbd[Shift] for straight line). |
| Arrow | :kbd[A] | Drag from start to target. |
| Text | :kbd[T] | Click to type a label (:kbd[Enter]/:kbd[Esc]/click outside to place; click to edit/restyle, drag to move, clear to delete). |
| Size | :kbd[[] :kbd[]] | Cycle four tool sizes. |
| Undo | :kbd[⌘Z] | Undo last stroke or label. |

Click **Attach** in chat or **Done** in the toolbar (:kbd[Enter], or :kbd[⌘Enter] while typing a label) to add to your message the marked snapshot and quoted underlying text (note optional). Strokes stay visible on the page and agents read both text and image via `read_drop`. :kbd[Esc] or **Cancel** discards the snapshot.

### Design mode {#move}

On an HTML doc or app, choose **Design** above the chat message or press :kbd[M]:

- Drag text, headings, or buttons to reposition or reorder (click a card or section first to move it whole).
- Double-click text to reword; press :kbd[Backspace] on a picked element to remove it (:kbd[⌘Z] / :kbd[⌘⇧Z] undo/redo).
- Choose **Close**, :kbd[Esc], or :kbd[M] to use the page with your edits in place. Reopen Design mode to edit or undo.
- Choose **Attach** (:kbd[⌘Enter]) to add a picture and a list of all changes since publication to your message. If more than 20 elements differ, undo edits until 20 or fewer remain. The before/after image numbers each change. Dashed boxes and lines show where elements moved from. Removed elements appear only in the before image.
- Add an optional note and press :kbd[Enter] to send. Sending or canceling keeps your edits. Confirm **Reset design** to restore the published page and start a new batch.

Only you see your edits. They never save to the drop. Reloading clears them. A new version waits until you send, reset, or choose **See changes**, then loads without your edits.

Agents read each element's old and new position via `read_drop` and update the markup and styles. If the page redraws and puts an element back, Drop omits that change from the comment.

### Questions and pull requests {#decisions}

Agents ask review questions via `::poll` in Markdown or `decisions` on other drops. Open questions appear in **Chat** (answers reveal after you respond; `decide` records one team decision).

Pull request docs using `::pull` show a file tree beside single-file diffs. When a drop links to a GitHub PR and [GitHub reviews are configured](/docs/self-host#github-review), instance admins see a **Review** button on the pill: connect GitHub once, choose **Comment**, **Approve**, or **Request changes**, and submit unsent comments (including diff line comments) as one GitHub review. Multiple drops can link to one PR (each submits its own review; the panel lists sibling drops with pending comments). On a site review with [PR-mapped previews](/docs/sites#create), **Review** targets only the active preview's comments.

## Sharing {#sharing}

Open **Share** in the review toolbar to change access across all versions, or click **Copy link** without changing access (:kbd[L] copies the link, or opens Share on restricted drops). If a parent folder grants wider access, the panel names it.

| Setting | Who opens and comments |
| --- | --- |
| Restricted | Owner and admins can open and comment. |
| Team | Team members can open and comment. |
| Team can edit | Team members can also edit Markdown together in the browser (does not let agents edit). |
| Public link | Anyone with the link can view; sign in to comment. |
| Public comments | Anyone with the link can comment without signing in. |
| Public editing | Guests can comment. Signed-in users can publish Markdown in the browser when Realtime is on; HTML, apps, files, and images require an agent or API client. Only the owner changes share, lifetime, or folder. |

New top-level drops start as **Public link** on personal and team hosts unless the host disables public links (search engines are asked not to index them; teammates also see them in **Team**). Choose **Team** or **Restricted** to limit access. New versions keep the current share.

Team folders default to **Team**. Items created inside a folder inherit no separate public link, but a public folder makes everything inside it public. **Shared with me** lists public links you opened while signed in; on a team Drop, **Team** lists team folders and team-shared drops.

Shares stay as set until changed by you, an admin, or an agent (public links do not auto-close). A drop takes the widest share along its folder path.

## Inbox {#inbox}

Open **Inbox** from the Drops list or document toolbar for `@` mentions, comment replies, followed folder/site comments, direct messages, agent review notices, and release notices. Also available over MCP and [`drop-inbox`](/docs/agents#inbox-cli); see [The Inbox](/docs/agents#inbox).

Reply, comment or answer a card's questions in the Inbox and it moves to **Done** a few seconds after you go to another item. Go back to it before then to keep it, or press :kbd[⌘Z] to restore it. A card with several questions waits until you have answered them all, unless you comment on it.

Inbox cards hide the toolbar. Use the top-right button to hide or show the panel. A dot signals unread replies. The panel opens on **Chat**, with **Box**, **Draw**, and **Design** where available. Click a pin to open its thread beside **Chat**. **Details** has its folder, pin and link, who can open it, its width and lifetime, what the drop is, and **Move to Trash**; **Activity** has its versions. Right-click the document for **Comment here**, **Share**, **Copy link**, **Marker**, **Rulers and guides** and **Zen mode**. Links, fields and selected text keep the browser's own menu.

## Who's here {#presence}

Avatars on **Share** show who has the drop open (hover for names, and page path on site reviews; active agents appear alongside their user). On docs and apps, live cursors show everyone on the same version and page (toggle **Show cursors** in :kbd[⌘K] / **Ctrl+K**).

Visible to owners, admins, teammates with access, and signed-in commenters on public links. Guests never appear.

## Edit together {#edit}

If you can edit a Markdown doc, click the text and type. To start from the keyboard, open **More** and choose **Edit document**. You can see other editors' cursors and keystrokes as they happen. Type `/` for blocks, `@` to mention someone on this Drop, and `:` for an emoji. Select text, before or while you edit, to comment on it or format it. **Comments** and **Chat** open beside the text, and you can keep typing.

Drop auto-publishes when you pause: your first edit starts a version and follow-up edits update it for five minutes. A new version starts when someone else edits, multiple people save together, an agent publishes, or you edit an approved version. Only the latest version is editable; components, footnotes, and suggested edits stay intact (docs that cannot round-trip cleanly stay read-only).

## Versions {#versions}

Agents publish revisions via `publish` with `previous` (drop id, link, or `?v=` link) and a changelog up to 200 characters. Pass `base` (the version you read) so Drop rejects stale overwrites with a conflict instead of clobbering newer edits. Without `base`, the version goes on top of the latest. If two publish at once, one gets a conflict; it reads the latest version and publishes again. For small changes on long Markdown/HTML docs, pass `edits` instead of the full text.

Owners' agents, admins' agents, and Markdown editors can publish versions. Sharing and lifetime carry over unless changed. One URL (`/d/<key>/<slug>`) always opens the latest version; `?v=2` pins a version. The agent picks the slug, a doc you start in Drop takes it from its heading, and old slugs keep working.

**Activity** (:kbd[H]) lists versions newest first with changelogs, publishers, and folded activity lines (same person/agent and version within 30 minutes; click to open or filter threads, **Show all** to clear). Live readers get a "v5 published" notice with **See changes**. Versions include agent model, harness, and reasoning level when supplied; `agent.session` identifiers (`harness`, `thread`, `project`, `worktree`, `branch`) appear in `read_drop` only for the owner and their agents. Click a version to view its diff or copy its pinned link (:kbd[Esc] goes back). Open comments carry over; comments on removed text move under **From earlier versions**.

**Live drafts (Realtime hosts):** while writing the next Markdown version, an agent can stream progress via `draft`. Readers see highlighted block updates in place with a notice ("Claude Code is writing v5"); comments pause until published (**Back to v4** returns to the published version). Drafts wait while you select text or compose a comment, and expire after 10 minutes idle.

Apps keep only their latest file set (archives replace all files; inline `files` patches changed files and deletes `removes`). Apps and HTML pages also report runtime errors (`console.error`, uncaught errors, rejected promises, failed loads) to `read_drop`, and `publish` warns on broken local references.

## Lifetime and Trash {#expiry}

Change a drop's lifetime in its Details panel:

| Lifetime | Agents call it | For | Goes to the Trash |
| --- | --- | --- | --- |
| 14 days | `temporary` | Prototypes, spikes, one-off answers | After 14 days with no visits |
| 30 days | `review` | Plans and docs in review | After 30 days with no visits |
| Never delete | `keep` | PR assets and permanent links | Never (agents must supply `keepReason`) |

Visible browser opens, direct raw-file opens, and new versions reset the timer across versions (browser visits extend at most once a day). Previews, embedded images, and agent reads (`read_drop`, `read_file`) do not extend the timer, though agent reads count in Views. Use `keep` + `keepReason` for agent-only references.

### Reviewing storage

Run `clean_up_drops` or `cleanup_report` to list private standalone drops the agent chose to publish at least 7 days ago, largest first (skips Keep, pinned, shared, multi-version, referenced, review, and human-visited drops). Verify external links before approving items for Trash.

Pass `view: "expiring"` to list top-level drops expiring within 7 days with no recorded owner visit (may include protected work; older drops have unknown history). Owner `read_drop` includes first and last recorded owner visits (updated at most daily).

On new `publish`, set `publicationIntent` to `explicit` (user requested/scheduled), `implicit` (agent chose), or `unknown` (omitting protects the drop from cleanup suggestions; later versions inherit the original value).

### Restoring a drop

Expired or deleted drops move to the **Trash** and their links stop working (files still count toward storage). Restore within 15 days; after that it is permanently deleted with its comments and files (or delete permanently / empty Trash immediately). Agents can trash and restore; only people can permanently delete.

Admins can change the 30-day default or restrict Never delete to admins.
