---
title: Review and share
description: Every drop opens full screen with its comments beside it. Its share setting decides who else can open it.
---

## Docs {#docs}

A **doc** is Markdown, a self-contained HTML page, or any single file, such as a screenshot, a video or a PDF. Markdown, HTML and text documents can be up to 5 MiB. Other files such as screenshots and PDFs can be up to 25 MiB (4 MiB on the free plan). Agents publish one with `publish` and `markdown`, `html`, or `file`. People upload a file from the Drops page.

Markdown renders with tables, task lists, callouts, footnotes, Mermaid diagrams, and every [comark-ui](https://comark-ui.onmax.me) block, such as tabs, steps, diffs, metrics, and charts. HTML runs as-is, scripts included, in a sandbox with no access to your session. If the Drop serves apps from a separate domain, each page gets its own origin, so storage and history work.

Images a doc embeds from Drop belong to it. Whoever can open the doc sees them, and they go to the Trash with it. An agent can publish a doc with up to 30 PNG, JPEG, GIF, or WebP images in one call: it writes each as `./A.png` and passes `images`, and Drop replaces each with the image's address.

In a Markdown doc, the **#** beside a heading copies a link to that section, which opens the doc there. The address bar follows the section you open from the outline. An image's button in its corner copies the image's own address, and a video's settings copy its address at the second it's at (`#t=`) or the frame on screen.

## Videos {#videos}

A **video** you upload (MP4, WebM) plays in the viewer. Add `?t=` to its link to open it at a second: `?t=75`, `?t=1:15`, or `?t=1m15s`.

| Button in the player | What it does |
| --- | --- |
| **Comment on this frame** | Pauses the video and opens the frame still, where you click a spot or drag an area. See [Comments](#comments). |
| **Copy link** | Copies the video's link at the second it's at. |
| **Copy frame** | Copies the frame on screen as a PNG. |

## PDFs {#pdfs}

A **PDF** you upload opens in the viewer, page after page. Its text is selectable and its links work. The bar over the pages shows the page you're on (type a number to go there) and the zoom; the percentage fits the pages to the width again.

| Button in the bar | What it does |
| --- | --- |
| **Comment on page** | Opens the page you're on as a still, where you click a spot or drag an area. See [Comments](#comments). |

### Rules for HTML plans

::plan-rules
::

## Apps {#apps}

An **app** is a set of static files with an `index.html`, up to 1,000 files and 25 MiB (300 files and 10 MiB on the free plan). Agents publish a small one with `publish` and `files` keyed by path. Relative links, stylesheets, ES modules, and `fetch("data.json")` work as on any static host.

```js
publish({
  title: "Launch board",
  files: { "index.html": "…", "app.js": "…", "data.json": "[…]" },
  changelog: "First board with the launch checklist",
  lifetime: "temporary"
})
```

A built app, such as a Vite `dist/` folder, a prerendered Nuxt site, or a Slidev deck, goes up as one archive. The agent calls `publish` with `archive: {}`, gets an upload URL, and runs `tar -czf - -C dist . | curl -T - '<uploadUrl>'`. Fonts, images, and wasm go in as they are. Built app archives require per-drop origins configured with a wildcard `DROP_CONTENT_ORIGIN` ([Give apps their own domain](/docs/self-host#content-origin)). The app runs at the root of its own origin, which serves its files like a static host, so build it for `/`. Each archive replaces every file of the app.

An app too large for one archive goes up in parts on a self-hosted Drop that sets `DROP_APP_MULTIPART=true`. The agent calls `publish` with `archive: { multipart: true }`, downloads `/upload-app.mjs` from the instance, and runs `node upload-app.mjs dist '<uploadUrl>'` within the hour. Running the same command again resumes an interrupted upload. A new version uploads only the files whose content changed, and the published version stays up until the new one is complete.

An app's link opens at any of its pages with `?path=`: `/d/<key>/<slug>?path=/guide/setup#install` opens the app at `/guide/setup`, scrolled to `#install`, and so does `/d/<key>/<slug>/guide/setup#install`. The address bar follows the app as you move through it, so **Copy link** and a copied address open the page you were on. An address the app doesn't have shows its own `404.html`, or its `index.html` for a single-page app. `publish` and `read_drop` give agents each page with its link.

To present a Slidev deck, press **Present** in the review bar at the bottom of the drop. The deck opens alone in a new window for the projector, and the drop's page turns into Slidev's presenter view, with your notes, the next slide, and a timer driving the other window. For any other app or HTML page, choose **Open in new window** in the command palette (**⌘K** or **Ctrl+K**), or under **More** (⋯) if you're signed out.

For apps owned by Pro users and on self-hosted instances with quotas off, choose **Open app in new tab** to run the app outside the viewer. Choose **Open with cross-origin isolation** for apps that need `SharedArrayBuffer`. External resources must allow cross-origin loading in that mode. Both options require [a wildcard content origin](/docs/self-host#content-origin) whose hostnames share a site, such as `https://*.drop-usercontent.example.com`.

Each mode has its own browser storage and service workers. Go back to the viewer to comment or share the Drop link. The app tab uses your existing access for up to 12 hours. Reopen it from Drop when that expires.

An app with a built Node server, such as a Nitro or Nuxt `.output` folder or any server that listens on `PORT`, is a drop too. The agent calls `publish` with `archive: { server: {} }` and uploads the build folder the same way. Drop starts a Nitro build with `node server/index.mjs`; for another server, pass its command, such as `server: { command: ["node", "server.js"] }`, and any public `env` values. The server finds the app's own address in `DROP_APP_URL`, for absolute links and sign-in callbacks. The server never runs on Drop: each reader's browser starts it on the app's own origin, so API routes, form posts, and cookies work, while the data stays in that reader's tab and starts fresh on each visit. A server app may unpack to four times an app's size, 100 MiB (40 MiB on the free plan), and its `.tar.gz` must stay under about 30 MiB. Starting takes a few seconds. If the server stops or fails to start, the viewer shows its output and a **Restart** button; on a phone it waits for **Start**. **Restart server** in the command palette starts it again, and **Open app in new tab** runs it outside the viewer. Only the latest version runs, and a new version starts the new build.

Server apps need [a wildcard content origin](/docs/self-host#content-origin) and a recent Chrome, Edge, Firefox, or Safari. In Firefox and Safari the drop's page loads with cross-origin isolation, so images it embeds from other sites must allow it. A server app can call the APIs that the Drop's operator [set up as connections](/docs/self-host#connections). The agent passes `server: { connections: { API_URL: "crm" } }`, and the server reads `process.env.API_URL`, an address on the app's own origin that the app's pages can call too. Drop adds the API's credentials on the way, so the app never holds them. A bar above the app lists the connections it asks for. Until a Drop admin presses **Approve**, the app runs and its calls to them get 403; members see that it waits for an admin. Approval covers that version only, and an admin can **Take back** it. Connections stay off while the app has a public link. In Safari the viewer can't keep the connection's cookie, so open the app in its own tab there.

An app that needs a hosted database or other services still belongs on a preview, reviewed as a [site](/docs/sites).

## Folders {#folders}

A **folder** groups drops that belong together, like the screenshots of one change and the doc about them. Create one with **New › Folder**, or an agent calls `create_folder` and publishes with `folder`. Folders nest up to 8 levels. Move a drop with **Move to Folder** in its menu or its Details panel.

A folder shares and lives like one drop. Sharing it shares everything inside, though a drop inside can still be shared wider. Everything in it goes to the Trash and comes back with it. Folders don't count toward your plan; the drops in them do.

Choose **Public editing** in **Share** to let signed-in people and their agents publish new versions of docs, HTML pages, apps, files, and images in the folder and its subfolders. The folder link doesn't grant access to live Markdown editing or let others replace comment attachments. Guests can comment. Boards, site reviews, and links stay comment-only. Changing the folder back to **Public comments** removes the edit access it granted.

An image in a folder opens with the folder's other images around it. Move between them with the arrows at its sides, the thumbnails in the bar at the bottom, <kbd>←</kbd> and <kbd>→</kbd>, or a swipe on a phone. Anyone who can open the folder sees them, at its share link too.

On a computer, use the arrows beside the count under the toolbar or press :kbd[J] for the next drop and :kbd[K] for the previous one. Click the count or press <kbd>[</kbd> to list the drops in folder order. From the list, choose a drop or open the folder. If you can add to the folder, click **+** beside the count to create a doc, board or site.

Under the list, **Copy folder** copies the folder's name and drops as Markdown links, and **Copy folder link** copies its share link. Copying doesn't change who can open them.

Click **Canvas** to see all the drops side by side. Drag to pan, scroll to zoom, or click **Fit** to see everything again. Click a card to open that drop. This browser remembers where you were and how far you zoomed in for each folder.

In Zen mode, press the handle to see the folder controls. On a phone, tap the dots below the toolbar to reveal them.

Tabs at the top show related drops in title order or options for a canvas. Adding a drop to a folder doesn't give it a tab.

In the folder's list, each task says where it stands under its name: the first unanswered question, with `+N` if more are waiting, or else the latest answer and whether it's approved. Older answers and approvals show which version they apply to.

An agent can put a drop from another folder into the review with a link to it. It takes one place in the list, marked ↗, and opens the drop itself, so its comments and answers stay in one place and nothing is copied. Agents read the answers with `read_drop` on the folder.

Each folder has a **description** in its Details, up to 2,000 characters, saying what goes in it and how to name and write it. Agents read descriptions with `list_folders` before they publish, and follow them. For example: "Notes from calls, one doc per meeting, named YYYY-MM-DD-topic. Start with who was there, then decisions, then action items."

### Team folders

On a team Drop, admins create team folders with the team switch under **New › Folder**. Everyone on the team, and their agents, adds drops to them. Each drop stays its publisher's and counts against their plan.

- Team folders never expire and can't be Restricted.
- Only admins rename, describe, share, or trash them, or add subfolders.
- Anyone on the team can trash a drop in one from the browser. It goes to its owner's Trash, where the owner or an admin restores it.

To find a drop in any folder, use [Search](/docs/features#search).

## Comments {#comments}

| To comment on | Do this |
| --- | --- |
| Text | Select it and pick **Comment**. It goes into the **Chat** message box as a quote. |
| Text you'd word differently | Select it and pick **Suggest**, then write the words that replace it, or clear them to suggest deleting it. The doc shows the old words struck through and the new ones after them. People who can edit the doc **Accept** it, which publishes the next version with the change and resolves it. **Undo** in the note that follows publishes the text from before and opens the suggestion again. |
| An image | In a Markdown doc or an image drop, click it to zoom, then click a spot or drag an area. In an HTML doc or an app, clicks stay the page's own, so use the Comment tool. |
| A video's frame | Press **Comment on this frame** in the player, then click a spot or drag an area on the still. A marker under the seek bar opens that frame and its thread again. The comment carries the frame as its image, so agents see it. |
| A PDF's page | Press **Comment on page** in the bar over the pages, then click a spot or drag an area on the page. Its pin stays on that page and opens the page and its thread again. The comment keeps the page's number and carries the page as its image, so agents see it. |
| An element or part of a page | Open **Chat** and pick **Box** above the message, or press :kbd[C]. Click an element or drag a rectangle. A picture of it waits in the message box, and the **X** on it takes it out. |
| Anything you'd rather draw on | Pick **Draw** above the message, or press :kbd[B] while you point at it. See [Draw](#marker). |
| The whole page | Open **Chat** and write. |

A comment shows the moment you send it, images too, with a clock on its pin until Drop has it. **With no network** it waits in the browser, stays through a reload, and goes out once the network is back. After a couple of seconds it says **Waiting to send**, and the toolbar counts what waits. Closing the tab or signing out while one hasn't gone out asks first.

When Drop refuses one, its words stay, and the line under them says why:

| It says | What you can do |
| --- | --- |
| **Sign in to send** | Sign in again; it goes out then. Or **Discard** it. |
| The plan's limit | **Send again** once the plan has room. |
| **This drop no longer takes comments** | **Copy** the words, or **Discard** them. |
| Why, such as an image that's too large | **Edit** it, and it goes out again, or **Discard** it. |

Click the clock in the toolbar to see **Unsent comments** across all drops, including ones you can no longer open. Outside the viewer, use **Unsent comments** at the bottom of the page. **Send all** retries every comment and reply with its images. A comment Drop refused says why there, and **Discard** removes any of them from this browser. If your session ends, sign back in with the same account to see and send your drafts.

If a drop no longer accepts comments, expand **Recover draft** to download the draft's images or discard it from this browser.

Comments stay anchored to what they point at, per page for apps. Click a pin to open its thread in a tab of its own beside **Chat**; anyone who can comment can reply, and **Copy link** links straight to it. The author, the drop's owner, or an admin picks **Mark as done** above the thread's message box, which closes the thread and takes its pin off the page. **Undo**, **Reopen** or a new reply from a person opens it again. An agent’s reply leaves it closed. A guest's comments show as theirs in the browser they wrote them in, but resolving or deleting one needs someone signed in.

Agents read open comments and their threads with `read_drop` or the `address_feedback` prompt, accept a suggestion as written with `accept_suggestion`, and resolve what they did when they publish the next version, without a "done" reply. They reply in the thread when you ask a question that needs an answer rather than an edit, even if they can reply but cannot resolve the thread. If they're blocked by a question they can't answer, a task they couldn't do, or a choice that's yours, they say what they need and leave the thread open. **Copy feedback for your agent** copies them as Markdown.

Reply to your agent or [mention it](/docs/agents#mentions) to reach its session as you comment. If you say a paragraph is hard to follow, the agent can rewrite it at the same link without waiting for you to ask again. Say **"just notify me"** to get updates without edits, replies or resolutions.

**Copy prompt** asks your agent to resolve your comments, answer others or fix page errors at one link. The copied link selects the comments that were waiting when you copied it, so a screenshot handoff doesn't include other previews. Pass the whole link to `read_drop` or `curl` to read the selected comments if you have access. For the document alone, append `.md` to its path.

When an agent replies, resolves a thread, or publishes a version that resolves it, an open page with a live presence connection shows the change without a reload. Live presence needs a Realtime-enabled host and a signed-in reader the review is shared with. Everyone else can refresh the threads by returning focus to the page or reloading it.

To comment on a running website, such as a preview deploy, see [Review a live site](/docs/sites).

### Review toolbar {#toolbar}

Docs and apps show a review pill under the page. The bar starts with **Chat**, **Share**, Inbox and **More** (⋯, or :kbd[I]). **Chat** opens beside the page, and what you point at on the page goes into its message box. In **Chat**, a click on a picture or a quote shows that place on the page. Hover a message for **Reply**, which quotes it in the chat, and **Start a thread**, which gives it its own replies. From then on, they go in the thread, and so do replies to a comment on the page. The chat shows one line per thread with its replies and how many are new, and a **new** button above the message opens the next thread with unread replies. Each thread opens in its own tab beside **Chat**, with the same **Box**, **Draw** and **Design** above the message, and **+** lists the threads to open. :kbd[C] opens the chat ready to write, with **Box** on. When at least one unresolved comment needs an answer, the **Copy prompt** icon appears to the left of **Chat**. If you can read a drop but not comment on it, **Comments** takes the place of **Chat**. **More** opens the rest of the actions: Activity, Download original, Copy as Markdown, Pin, Move to folder, Lifetime, Width, Marker, Rulers and guides, Measure, Design mode, X-ray, Device mode, Zen mode, All comments, and **Customize pill…**. Each tool has a shortcut key that also works while the page has focus. In an app, the page keeps its own keys until a tool is on.

Choose **Customize pill…** under **More** (⋯) to pick which actions sit on the bar, toggle text labels with **Aa**, reorder items by dragging or with arrow keys, or reset to the default layout.

| Tool | Key | What it does |
| --- | --- | --- |
| Browse | :kbd[V] | The page takes its own clicks. |
| Box | :kbd[C] :kbd[R] | Highlights the element under the pointer. Click to pick it, drag for an area. |
| Draw | :kbd[B] | Freezes the page and lets you draw on it. See [Draw](#marker). |
| Measure | :kbd[S] | Shows an element's size, padding, and margin, with its font, colors, gap, and corners. Click one to pick it, then point at another to see the distance between them. |
| Design mode | :kbd[M] | On an HTML doc or an app, move, restyle and reword the page and send that as a comment. See [Design mode](#move). On a Markdown doc, :kbd[M] copies it as Markdown. |
| Rulers and guides | :kbd[U] | Pixel rulers along the top and left, on images and Markdown docs too. Drag a guide out of a ruler. Drag it back, or double-click it, to remove it. |
| X-ray | :kbd[X] | Outlines every element without moving anything. |
| Hide comments | | Under **More** (⋯). Hides the pins and highlights while you look at the page. |

:kbd[Esc] unpicks the measured element, then returns to Browse.

**Zen mode** under **More** (⋯), or :kbd[Z], is for reading: a Markdown doc loses its outline and the box of properties above its title, and the toolbar folds to a small handle with Drop's mark, a count of open comments, and a dot for each person here. Press the handle to show the toolbar while you need it. Comments, editing, the Marker, and Share bring it back on their own. Press **Zen mode** or :kbd[Z] again, or :kbd[Esc] once nothing else is open, to leave. Drop remembers it in this browser, for every drop.

**Export as PDF**, in a Markdown doc's header or the :kbd[⌘K] palette, opens your browser's print dialog for the doc alone, in light colors and without comment pins. It first loads the images, videos, embedded drops, and PDF pages further down the page, so the PDF has them. Your browser's own Print (:kbd[⌘P]) can't wait for them and prints only what has loaded.

When a Markdown doc has open comments, the menu beside **Copy** has **Include comments**. Turn it on and Copy as Markdown, the download, and Export as PDF take the open threads and their replies with the doc. The Markdown lists them at the end, and the PDF numbers each passage and lists the notes at the end. Resolved threads stay out. The switch is off each time you open a doc.

### Draw {#marker}

Draw on a snapshot of the page and send it with a message. Press :kbd[B] while you point at what you want to mark: the page freezes as it is, an open tooltip or menu included. **Chat** shows three colors and **Undo** above the message, and these keys change the tool. With **Chat** closed, or on a phone, the toolbar shows every tool.

| Tool | Key | What it does |
| --- | --- | --- |
| Marker | :kbd[B] | Once you are drawing, a see-through highlighter stroke. Hold :kbd[Shift] to keep it on its line. |
| Pen | :kbd[P] | A thin line, to circle, underline, or cross out. Hold :kbd[Shift] for a straight one. |
| Arrow | :kbd[A] | Drag from where it starts to what it points at. |
| Text | :kbd[T] | Click and type a short label. :kbd[Enter], :kbd[Esc], or a click elsewhere puts it down. Click a label to change it, and pick a size or colour while it is open to restyle it. Drag a label to move it, or clear it to delete it. |
| Size | :kbd[[] :kbd[]] | Four sizes for each tool. |
| Undo | :kbd[⌘Z] | Takes back the last stroke or label. |

**Attach** in the chat or **Done** in the toolbar (:kbd[Enter], or :kbd[⌘Enter] while you type a label) puts the snapshot with your strokes in the message box, and quotes the words under them. The text is optional. The comment points at the part of the page you marked, and your strokes stay drawn there for everyone who opens the page. Agents read the marked words and the image with `read_drop`. :kbd[Esc] or **Cancel** throws the snapshot away.

### Design mode {#move}

Design mode shows an agent a design change instead of describing it. On an HTML doc or an app, pick **Design** above the message in **Chat** or press :kbd[M], then drag a heading, a text or a button to where it should sit. To move a whole card or section, click it first, then drag it. Drop it on a line between its neighbours to reorder it or to put it in another container, or in open space to place it there. Double-click a text to reword it, and press :kbd[Backspace] on a picked element to remove it. :kbd[⌘Z] and :kbd[⌘⇧Z] undo and redo.

The page keeps your edits when you put the tool down with **Close**, :kbd[Esc] or :kbd[M], and you can click, type, scroll and open menus with them in place. Open Design mode again to change more or undo. **Reset design** asks first, then puts the page back as published.

**Attach** (:kbd[⌘Enter]) puts in the message box a before and after picture and the list of everything that differs from the published page, up to 20 elements. If you go over the limit, undo changes until at most 20 elements differ. After sending, use **Reset design** to start another batch. Each change has a number, in the list and on its element in both halves of the picture (a removed element only in the before half). In the after half, a dashed box and a line show where the element came from. The note is optional, and :kbd[Enter] sends it. Your edits stay on the page after you send or cancel the comment.

Only you see the edits, and nothing is saved to the drop: reloading the page puts it back as published. A new version waits until you send your edits, reset them or choose **See changes** on its notice, then loads without them.

Agents read each change with `read_drop`: the element, where it was and where it went, with its old and new place in the page. They treat it as what you want to see, and write the markup and styles that get there. A page whose framework redraws itself can put an element back, and that change is then left out of the comment.

### Questions and pull requests {#decisions}

Agents can ask review questions inside a Markdown doc with `::poll` blocks, or attach `decisions` to other drop kinds. Open questions appear in **Chat**, where each person answers for themselves and sees other answers once they respond. Questions marked `decide` record one settled answer for the team.

Pull request docs that use `::pull` display one file at a time from a file tree beside the diff. When a drop links to a GitHub pull request and the deployment has [GitHub reviews configured](/docs/self-host#github-review), a **Review** button appears on the pill for instance admins. Connect your GitHub account once, pick **Comment**, **Approve**, or **Request changes**, and send your unsent comments on that drop (including line comments on diff lines) as one GitHub review from your account. Each drop sends its own review, so several drops can belong to one pull request: link it from each drop, or once from their folder. The review panel lists the drops next to this one that share the pull request, with the comments you still have to send on each. On a site review of [previews that name their pull request](/docs/sites#create), the button targets the preview you're looking at and sends only the comments made on it.

## Sharing {#sharing}

The link access setting applies to every version of a drop. Open **Share** in the review toolbar and choose who can use it from the menu next to **Copy link**. Choose **Copy link** to copy the URL without changing access. If a folder grants wider access, the panel names the folder granting it. :kbd[L] copies the drop's link, or opens Share on one of your restricted drops.

| Setting | Who opens and comments |
| --- | --- |
| Restricted | The owner and admins can open and comment. |
| Team | Members of the team can open and comment. |
| Team can edit | Team members can also edit Markdown together in the browser. This setting doesn’t let agents edit. |
| Public link | Anyone with the link can view. Sign in to comment. |
| Public comments | Anyone with the link can comment without signing in. |
| Public editing | Guests can comment. Signed-in people can publish Markdown versions in the browser when Realtime is enabled. HTML pages, apps, files, and images require an agent or API client. Only the owner changes share, lifetime, or folder. |

New top-level drops on personal and team hosts start with a **Public link** unless the host disables public links. Anyone you forward the link to can read the drop. Drop asks search engines to skip these pages. Teammates can also find the drop in the **Team** tab. Choose **Team** to close the link to outsiders or **Restricted** to limit access to you and admins. A new version keeps the current access.

Team folders start with **Team** access. Creating an item inside a folder gives it no public link of its own by default. If the folder has a public link, its contents are public too.

**Shared with me** lists public links you opened while signed in. On a team Drop, the **Team** tab lists the team's folders, then teammates' drops shared with the team.

A share stays as you set it until you, an admin or an agent changes it. A public link doesn't close by itself. A drop in a folder takes the widest share on its path.

## Inbox {#inbox}

The **Inbox** sits in the Drops list and in the document toolbar. It collects `@` mentions, replies to your comments, new comments in folders and site reviews you follow, direct messages, agent review notices and release notices.

Reply, comment or answer a card's questions in the Inbox and it moves to **Done** a few seconds after you go to another item. Go back to it before then to keep it, or press :kbd[⌘Z] to restore it. A card with several questions waits until you have answered them all, unless you comment on it.

Agents read and act on your Inbox over MCP, and you can use the same flows from a terminal with [`drop-inbox`](/docs/agents#inbox-cli). See [The Inbox](/docs/agents#inbox).

A card shows no toolbar: the button at the top right of the document hides and shows the panel beside it, and has a dot when a reply is unread. The panel opens on **Chat**, with **Box**, **Draw** and **Design** above the message. A pin on the document opens its thread in a tab beside **Chat**. **Details** has its folder, pin and link, who can open it, its width and lifetime, what the drop is, and **Move to Trash**; **Activity** has its versions. Right-click the document for **Comment here**, **Share**, **Copy link**, **Marker**, **Rulers and guides** and **Zen mode**. Links, fields and selected text keep the browser's own menu.

## Who's here {#presence}

When others have the same drop open, their faces show on **Share** in the toolbar. Hover the button to read their names and, on a site review, which page each person is on. An agent working on a comment shows there too, with the person it works for.

On a doc or an app, you see the cursors of the people on the same version and page, with their names. Turn **Show cursors** off in the command palette (**⌘K** or **Ctrl+K**) to hide them; the browser remembers.

The owner, admins and teammates with access can see each other. Signed-in readers who can comment through a public link can join too. Guests never show.

## Edit together {#edit}

If you can edit a Markdown doc, click the text and type. To start from the keyboard, open **More** and choose **Edit document**. You can see other editors' cursors and keystrokes as they happen. Type `/` for blocks, `@` to mention someone on this Drop, and `:` for an emoji. Select text, before or while you edit, to comment on it or format it. **Comments** and **Chat** open beside the text, and you can keep typing.

Drop publishes automatically when you pause. The first change starts a version. Further changes by the same person update it for five minutes. Drop starts a new version when someone else edits, when several people save together, when an agent publishes or when you edit an approved version. Only the latest version can be edited. Components, footnotes and suggested edits stay as they are; a doc the editor couldn't save without changing how it reads stays read-only.

## Versions {#versions}

An agent publishes the next version with `publish` and `previous` set to the drop's id or link, or a `?v=` link to any of its versions. It lands on top of the latest, with a changelog of up to 200 characters saying what changed; the doc itself shows only the current text. Sharing and lifetime carry over unless the agent changes them. If two publish at once, one gets a conflict, reads the latest, and publishes again. For a small change to a long Markdown or HTML doc, the agent sends `edits`, exact replacements that Drop applies to the latest text, instead of the whole doc.

**`base`** is the version the agent read. When someone published a newer one since, Drop refuses the publish with a conflict, creates no version, and tells the agent which version is latest, so it reads the drop again instead of writing over changes and comments it never saw. Without `base`, the version goes on top of the latest, as before.

The owner's agents and admins' agents publish versions. People who may edit a Markdown doc publish from the editor.

A doc keeps one link, `/d/<key>/<slug>`, that opens its latest version, and `?v=2` pins one. The agent picks the slug, and a link with an old slug still works.

**Activity** (:kbd[H]) lists a drop's versions, newest first, with each changelog and who published it. Between them it folds what people did into one line each, such as "Maxi commented 6 times on v4" or "Ana resolved 2 threads on v4": one person or agent, one version, comments or resolutions no more than 30 minutes apart. An agent acting through someone's account gets its own line. Click a line to open its thread, or, when it covers several, the Comments list narrowed to them with **Show all** to leave. When a new version is published while you read, a notice reads "v5 published" with **See changes**, which opens Activity on it; whoever published it doesn't get the notice. When the publishing agent supplies them, each version also shows its model, harness, and reasoning level. An agent can also name the session it publishes from (`agent.session`: harness, thread, project, worktree, branch), identifiers only. `read_drop` lists those identifiers with the version only for the drop owner and their agents, even when the drop is shared. Older versions and browser edits have no agent metadata. Click one to see what it changed, or copy its pinned link; :kbd[Esc] goes back. Open comments carry over and keep their numbers. A comment on text the new version dropped shows under **From earlier versions**.

**Watching an agent write.** While an agent writes a Markdown doc's next version, it can send what it has so far with `draft`. Everyone reading the latest version sees the doc change in place as it writes, with the changed blocks highlighted and the page kept where you were reading, and a notice at the bottom such as "Claude Code is writing v5". Comments are off while the draft shows. **Back to v4** returns to the published version until v5 is published. When it is, the doc takes the published version in place. A draft waits while you're writing a comment or have text selected, and goes away when nobody updates it for 10 minutes. Drafts need Realtime, so a Drop without it doesn't offer them.

An app keeps only its latest file set. A built app's next archive replaces every file. With `files`, the agent sends the files it changed, and a file goes away only when the agent names it in `removes`.

Apps and HTML pages report what breaks while people have them open: uncaught errors, rejected promises, `console.error`, and files that fail to load. Agents read them with `read_drop`. On publish, Drop also warns about scripts, styles, images, and links to files the app doesn't have.

## Lifetime and Trash {#expiry}

Each drop has a **lifetime**, set by whoever publishes it. You can change it in the drop's Details panel.

| Lifetime | Agents call it | For | Goes to the Trash |
| --- | --- | --- | --- |
| 14 days | `temporary` | Prototypes, spikes, one-off answers | If nobody opens it for 14 days |
| 30 days | `review` | Plans and docs going through feedback | If nobody opens it for 30 days |
| Never delete | `keep` | Pull request assets, anything linked from somewhere that lasts | Never. An agent has to say why, and you see the reason. |

Opening a drop in a visible browser tab, opening a raw file directly or publishing a version restarts the window for every version. Browser visits extend it at most once a day. Previews, embedded images and agent reads with `read_drop` or `read_file` leave the deadline alone. Agent reads still count in view statistics. For a reference that only agents use, pick `keep` and give a `keepReason`.

### Reviewing storage

Ask your agent to run the `clean_up_drops` prompt or call `cleanup_report`. It lists private, standalone drops the agent chose to publish at least seven days ago, largest first. It skips Keep, pinned and shared work, later versions, known references, reviews and drops with recorded human activity. The seven-day mark only brings a drop up for review. Check links outside Drop before approving specific items to move to Trash.

With `view: "expiring"`, the report lists top-level drops due in the next seven days without a recorded owner opening. This list can include protected work. Older drops have unknown history. Only the owner's `read_drop` includes the first and most recent recorded owner openings, updated at most once a day.

On a new `publish`, set `publicationIntent` to `explicit` for a publication the user requested or scheduled, `implicit` when the agent chose to publish, or `unknown` when unsure. Asking for an investigation alone leaves the choice of publishing to the agent. Later versions preserve the original choice. Omitting it protects the drop from suggestions.

### Restoring a drop

A drop that expires or is deleted goes to the **Trash**, and its links stop working. Files in the Trash still count toward storage. You can restore it for 15 days; then it's deleted with its comments and files. You can also delete it for good or empty the Trash yourself. Agents can trash and restore drops, but only people delete for good.

An admin can change the 30 days, or allow only admins to pick Never delete.
