---
title: Features
description: What Drop does, the main things first. Each part links to the page with every detail.
---

## Your agent drops, people review {#agents}

Connect Claude Code, Claude, ChatGPT, Codex, Cursor, or any MCP client with one URL; it signs in through your browser, with no keys to paste. Ask it for a plan, a report, or a small app, and it publishes the drop and answers with the link. When people have commented, it reads the open comments, publishes the next version, and resolves what it addressed.

::docs-figure{name="agents"}
::

[Connect an agent](/docs/agents) has the setup for each client and every tool.

## Comments on the exact spot {#comments}

Select a sentence, click a spot in an image, or drag a box over part of a page, and write. The pin stays on what it points at, and its thread holds the replies. Copy a thread's link to send someone straight to it, or copy every open comment as Markdown for an agent that isn't connected.

::docs-figure{name="comments"}
::

More in [Comments](/docs/review#comments).

## Who can open a link? {#sharing}

New top-level drops start with a **Public link** on both personal and team hosts by default. Anyone with the link can read them. Choose **Team** on a team host for internal work. Choose **Restricted** to limit access to the owner, admins and invited people. Open **Share** to let the team open or edit the drop, share a public link, or invite your agent. Your agent can also invite one person to a restricted drop. Invitations and requests to comment land in the [Inbox](/docs/review#inbox).

::docs-figure{name="share" .mx-auto .max-w-sm}
::

More in [Sharing](/docs/review#sharing).

## Edit together {#edit}

Click the text of a Markdown doc you can edit and start typing. You see each other's cursors as you work. Drop publishes automatically and groups your changes into one version for five minutes.

:::docs-figure
::landing-doc-story
::
:::

More in [Edit together](/docs/review#edit).

## See who's here {#presence}

People who accept an invitation can see who else is there. Faces in the toolbar dim while someone is away. Cursors show where people are on the doc, the app or the reviewed site. More in [Who's here](/docs/review#presence) and, for sites, [See who's here](/docs/sites#presence).

## Activity {#versions}

Every version of a doc gets a number and a changelog line on what changed. Activity lists them, with the comments and resolved threads between them, and a click on a version shows what a version changed against the one before. Open comments carry over to the next version, and the doc keeps one link that always opens the latest.

::docs-figure{name="activity"}
::

More in [Versions](/docs/review#versions).

## Apps that run at a link {#apps}

An agent publishes a folder of static files with an `index.html`: a prototype, a dashboard, a small game. The link runs it full screen, comments work on each of its pages, and the next version sends only the files that changed.

::docs-figure{name="app"}
::

More in [Apps](/docs/review#apps).

## Review a live site {#sites}

Point a site review at your preview deploys. Reviewers press **Comment** on the running page and drag a box; the note lands in Drop with a screenshot, and your agent reads it and fixes the page.

:::docs-figure
::landing-site-story
::
:::

More in [Review a live site](/docs/sites).

## More {#more}

### Search {#search}

Press :kbd[⌘K] (<kbd>Ctrl K</kbd> on Windows and Linux), or **Search** in the sidebar, on any page of Drop while you're signed in. It finds drops by their title, file name, or link, and docs by the words inside their latest version. It searches your drops in every folder, then the ones shared with you. Without words, it lists your pinned drops, your latest drops, and Drop's pages. It also makes new drops: type *new* for a doc, which opens in the editor, a board, a folder, or a site review, or *upload* for a file. Inside a folder you add to, they go in that folder. On a drop's page it lists what you can do with that drop first, from editing and comments to sharing, moving, and the Trash. The theme and signing out are there too.

::docs-figure{name="search"}
::

The search box on the Drops page (<kbd>/</kbd> puts the cursor in it) looks inside every folder too, and a folder's page searches only what's inside it. Agents search with `list_drops` and `query`, and add `folder` to search one folder and everything below it.

### Pinned {#pinned}

**Pinned** is where the Drops page opens: the drops you keep coming back to, yours or anyone's you can open, most recently pinned first. Pin a drop from **More** (⋯), from :kbd[⌘K] while it's open, or from a card's menu, and unpin it the same way. Pins are yours alone, and nobody else sees them. Without words, :kbd[⌘K] lists your pins first. A pinned drop that goes to the Trash or stops being shared with you leaves the list, and comes back if it's restored or shared again. Pick **Recent** or **Folders** instead and the page opens there next time.

### Keyboard shortcuts {#shortcuts}

Press :kbd[?] on any page of Drop to see them all. **Keyboard shortcuts** in the account menu and in :kbd[⌘K] opens the same list.

::shortcut-table
::

On Windows and Linux, use :kbd[Ctrl] for :kbd[⌘].

### Inbox {#inbox}

The **Inbox** collects mentions, replies to your comments, new comments from folders and site reviews you follow, direct messages, release notices, drop invitations, and requests to comment. Invitations and comment requests stay inside Drop with **Accept** and **Ignore** actions in their details. Agents and terminal scripts reach the same Inbox over MCP and `pnpm inbox`.

More in [Inbox](/docs/review#inbox) and [The Inbox for agents](/docs/agents#inbox).

### Boards {#boards}

A **board** is a collaborative Excalidraw whiteboard for diagrams, flows, and rough sketches. Changes save and sync automatically across everyone with edit access. Agents publish boards, read their outline with `read_drop`, inspect rendered PNGs with `view_board`, and patch elements live with `edit_board`.

More in [Boards](/docs/review#boards).

### Folders agents follow {#folders}

A folder's description says what goes in it and how to write it, like "One doc per project. Start with the goal, then Rollout and Risks." Agents read the descriptions before they publish, put the drop in the folder that fits, and follow what it asks. On a team Drop, admins make the team's folders.

::docs-figure{name="folder"}
::

More in [Where agents publish](/docs/agents#folders) and [Folders](/docs/review#folders).

### Skills for your agent {#skills}

Skills come with the server and teach your agent how to use Drop well: before-and-after evidence for pull requests and UI prototypes. Publishing for review is in the server's own instructions. The Skills page lists them, and an admin can switch one off for everyone.

::docs-figure{name="skills"}
::

More in [Skills](/docs/agents#skill).

### Code images {#code-images}

Your agent turns a snippet into a highlighted, framed image at a link that lasts five minutes, for a pull request or a post.

::docs-figure{src="/docs/features/code-image.svg" alt="A code image: a short TypeScript function on a dark card with a purple-to-blue frame" :width="501" :height="294" .mx-auto .max-w-md}
::

More in [Code images](/docs/agents#code-images).

### Interactive figures in docs {#interactive-drops}

A doc runs no scripts, but it can show an HTML drop that does: a demo, an animated figure, or a small widget. Publish the HTML on its own, then write `::embed{url="<its link>" height=420}` where it goes in the doc. For an HTTP Drop, such as `http://localhost:3000`, use `::drop{link="<its link>" height=420}` instead, since `::embed` accepts only HTTPS. It plays inside the doc in a sandbox of its own, cut off from Drop and from your session, and each reader sees it only if they can open that drop themselves. The same block shows a PDF, image, or video drop inside the doc at its own size: a PDF's pages follow one another with their links working and its page comments as pins, resolved ones greyed. A PDF that belongs to the doc goes in as a file instead: `![Curriculum vitae](<its fileUrl>)` on a line of its own shows its pages, and the PDF becomes part of the doc, living and going to the Trash with it. A doc shows up to 500 pages of a PDF and links the rest, and the pages of up to 10 attached PDFs; past that, the box links the PDF instead.

When people with the doc's public link can't open it, Drop warns you as you publish the doc and when you share the doc or its folder: share the embedded drop the same way, or remove the embed. An embedded drop you can't open yourself gets the same warning without its name, whether it is private or deleted. Drop also says when it checked only part of a folder: it reads the 50 most recently updated docs and the first 20 embeds in each.

More in [the Markdown reference](/agents.md?guide=markdown#interactive-drops).

### Lifetimes and the Trash {#lifetime}

Each drop says how long it lives: 14 days or 30 days after anyone last opened it, or Never delete. A drop that expires goes to the Trash, where you can restore it for 15 days.

More in [Lifetime and Trash](/docs/review#expiry).

### Links {#links}

A drop can link to the pages it belongs with, such as the pull request it documents and that pull request's preview. On a Markdown doc they sit with its front matter at the top of the doc, next to its status and the day the version was published, while a preview stays next to the title, where you open it. On other drops they all sit next to the title, each with its site's icon. Details lists them all. Everyone who can open the drop sees them, on every version.

Agents set them when they publish. Pull request evidence links its pull request and preview on its own, and comments its own link on the pull request, so each leads to the other. The icons load from each site's own `/favicon.ico`, or its parent domain's when the address is behind a sign-in, never through an icon service.

A folder can hold a link of its own, next to its docs and files: the pull request a folder's reports go with, say. It shows with its site's icon, and a pull request also shows its repository and number, like `quiverdk/website#33`. Clicking it opens the page; it shares, moves, and lives with the folder like any drop. Agents add one with `publish` and `link`.

### Views {#views}

**Views** in a drop's Details count how often people and agents opened it, split into signed in, anonymous, and by agents. Only its owner and admins see them, and their agents get them from `read_drop`. Each viewer counts once a day, every version of a doc adds to the same count, and your own visits don't count.

Link previews and crawlers don't count. Drop tells anonymous visitors apart without cookies, by a hash of their address and browser that changes every day and is deleted the next.
