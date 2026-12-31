---
title: Features
description: Overview of Drop's features, each linked to its detailed guide.
---

## Your agent drops, people review {#agents}

Connect Claude Code, Claude, ChatGPT, Codex, Cursor, or any MCP client with one URL and browser sign-in, with no API keys. Ask it for a plan, report, or app; it publishes a link, reads open comments, ships the next version, and resolves addressed threads.

::docs-figure{name="agents"}
::

See [Connect an agent](/docs/agents) for client setup and tools.

## Comments on the exact spot {#comments}

Select text, click an image, or drag a box over part of a page to pin a thread. Copy a thread link to jump straight to it, or copy open comments as Markdown for an agent without MCP.

::docs-figure{name="comments"}
::

See [Comments](/docs/review#comments).

## Who can open a link? {#sharing}

Open **Share** to control who can view, comment, or publish versions. New top-level drops start with a **Public link** unless the host disables public links, so anyone with the link can read them. Choose **Restricted** for just you and admins, or **Team** where available. Folder access applies to everything inside; **Copy link** leaves access unchanged.

::docs-figure{name="share" .mx-auto .max-w-sm}
::

See [Sharing](/docs/review#sharing).

## Edit together {#edit}

Click anywhere in a Markdown doc you can edit and type. Live cursors show who else is editing. Drop publishes automatically when you pause and groups your changes into one version for five minutes.

:::docs-figure
::landing-doc-story
::
:::

See [Edit together](/docs/review#edit).

## See who's here {#presence}

Signed-in readers on the same drop see each other's avatars in the toolbar (dimmed when away) and live cursors on docs, apps, and reviewed sites. See [Who's here](/docs/review#presence) and [See who's here](/docs/sites#presence).

## Activity {#versions}

Each doc version gets a number and a changelog line. **Activity** lists versions, grouped comments, and resolutions; click any version to view its diff against the previous one. Open comments carry over and the link always opens the latest version.

::docs-figure{name="activity"}
::

See [Versions](/docs/review#versions).

## Apps that run at a link {#apps}

Publish a static folder with an `index.html` (a prototype, dashboard, or demo). It runs full screen at one link with per-page comments, and updates send only changed files.

::docs-figure{name="app"}
::

See [Apps](/docs/review#apps).

## Review a live site {#sites}

Point a site review at your preview deploys. Reviewers click **Comment** on the running page and drag a box; Drop attaches a screenshot so your agent can fix the page.

:::docs-figure
::landing-site-story
::
:::

See [Review a live site](/docs/sites).

## More {#more}

### Search {#search}

Press :kbd[⌘K] (<kbd>Ctrl K</kbd> on Windows and Linux) or **Search** in the sidebar while signed in. Search drops by title, file name, link, or latest doc text across your folders and shared drops. Empty search shows pinned drops, recent drops, and pages. Type *new* to create a doc, board, folder, or site review, or *upload* for a file (created inside the current folder when you can add to it). On a drop page, actions for that drop appear first, along with theme and sign-out.

::docs-figure{name="search"}
::

Press <kbd>/</kbd> on the Drops page to search every folder, or inside a folder to search only that folder. Agents search with `list_drops` using `query` and optional `folder`.

### Pinned {#pinned}

The Drops page opens on **Pinned**, ordered by most recently pinned, across any drop you can open. Pin or unpin from **More** (⋯), :kbd[⌘K], or a card menu. Pins are private to you and appear first in empty :kbd[⌘K]. Trashed or unshared drops leave Pinned and return if restored or reshared. Switch to **Recent** or **Folders** to make that your default tab.

### Keyboard shortcuts {#shortcuts}

Press :kbd[?] anywhere in Drop, or open **Keyboard shortcuts** from the account menu or :kbd[⌘K]. In a drop, the side panel lists only shortcuts that work there. Press :kbd[?] or :kbd[Esc] to return to the previous tab.

::shortcut-table
::

On Windows and Linux, use :kbd[Ctrl] for :kbd[⌘].

### Inbox {#inbox}

**Inbox** collects mentions, replies, comments from followed folders and site reviews, direct messages, and release notices. Reach the same Inbox over MCP or [`drop-inbox`](/docs/agents#inbox-cli).

See [Inbox](/docs/review#inbox) and [The Inbox](/docs/agents#inbox).

### Boards {#boards}

Collaborative Excalidraw whiteboards for diagrams, flows, and sketches with live sync. Agents publish boards, read outlines with `read_drop`, inspect PNGs with `view_board`, and patch elements with `edit_board`.

See [Boards](/docs/review#boards).

### Folders agents follow {#folders}

Add a folder description telling agents what goes there and how to format it (for example: "One doc per project. Start with the goal, then Rollout and Risks."). Agents read descriptions before publishing and follow them. Admins create team folders on a team Drop.

::docs-figure{name="folder"}
::

See [Where agents publish](/docs/agents#folders) and [Folders](/docs/review#folders).

### Skills for your agent {#skills}

Built-in skills teach agents to publish before/after pull request evidence, UI prototypes, and data dashboards. View and toggle them on the **Skills** page (admins can turn off a skill for everyone).

::docs-figure{name="skills"}
::

See [Skills](/docs/agents#skill).

### Code images {#code-images}

Turn a code snippet into a highlighted, framed image at a link that expires in five minutes.

::docs-figure{src="/docs/features/code-image.svg" alt="A code image: a short TypeScript function on a dark card with a purple-to-blue frame" :width="501" :height="294" .mx-auto .max-w-md}
::

See [Code images](/docs/agents#code-images).

### Interactive figures in docs {#interactive-drops}

Embed an HTML, PDF, image, or video drop inside a Markdown doc with `::embed{url="<link>" height=420}` (use `::drop{link="<link>" height=420}` on HTTP Drops like `http://localhost:3000`, since `::embed` requires HTTPS). Embedded HTML runs in an isolated sandbox without your session, and each reader sees an embed only if they can open that drop. Embedded PDFs keep working links and page comment pins.

Attach a PDF directly to a doc with `![Curriculum vitae](<fileUrl>)` on its own line so it lives and trashes with the doc. Docs render up to 500 pages of a PDF and up to 10 attached PDFs inline, linking the rest.

Drop warns on publish and share if public viewers cannot open an embedded drop (hiding the name of private or deleted drops you can't open yourself). Folder checks scan the 50 most recently updated docs and their first 20 embeds.

See [the Markdown reference](/agents.md?guide=markdown#interactive-drops).

### Lifetimes and the Trash {#lifetime}

Drops expire after 14 or 30 days of no visits, or stay set to Never delete. Expired drops wait 15 days in the Trash before permanent deletion.

See [Lifetime and Trash](/docs/review#expiry).

### Links {#links}

Drops can link to related pages like pull requests and previews, shown with each site's `/favicon.ico` (or parent domain's when behind sign-in, never a third-party icon service). On Markdown docs, links appear in the front matter bar (with previews next to the title); on other drops, all links sit next to the title and in Details. Everyone who can open the drop sees them across versions.

PR evidence links its pull request and preview automatically and posts its own link on the PR. Folders can also hold standalone link drops (with `owner/repo#number` for PRs) via `publish` with `link`.

### Views {#views}

**Views** in Details count unique daily visits split into signed-in, anonymous, and agent opens, visible only to owners, admins, and their agents (`read_drop`). Versions share one count; your own visits, link previews, and crawlers are excluded. Anonymous visits use a cookie-free daily rotating hash deleted the next day.
