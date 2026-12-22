# Chrome Web Store listing

## Store listing

| Field | Value |
| --- | --- |
| Name | Drop |
| Short description | The manifest's `description` in `wxt.config.ts`, 132 characters at most: Comment on HTTPS sites: click anything on a page and save a note with a screenshot to a site review or your private notes. It changes with the next upload, not in the dashboard. |
| Category | Workflow & Planning |
| Language | English |
| Homepage | https://drop.vitehub.dev/docs/extension |
| Support | https://github.com/vite-hub/drop/issues |
| Privacy policy | https://drop.vitehub.dev/docs/extension#privacy |

### Description

The same text as [Firefox's](AMO-LISTING.md#description) in plain text, without the Firefox-only lines. The dashboard locks the listing while a version is in review: ⋯ → Cancelar reseña, edit, Guardar borrador, then Enviar a revisión.

```text
Drop puts a review toolbar on any website, even one you don't run.

Press Drop next to the address bar, then click anything on the page and write a note about it. Drop saves the note with a screenshot of what you saw, so you can find it later, share it, and hand it to the people who fix it.

What you can do
- Comment: click an element and write a note. Each note keeps a screenshot, the page's address and the element you picked.
- Highlight: draw on the page with a marker, a pen or arrows, and comment on it.
- Start capture follows links on one site in background tabs, two levels deep by default. Choose Save private drop to send the HTML copy, including personal data, to your Drop.
- Measure: check sizes and gaps between elements.
- See your notes on the page again when you come back.

Where comments go
If someone made a review of the site and shared it with you, your comments go to that review, and everyone on it sees them. Otherwise they go to your private notes in your Drop, one set of notes per site. Drop honors choices saved in earlier versions.

Your Drop
The extension works with drop.vitehub.dev, or with your team's own Drop: type its address on the welcome page.

Privacy
The extension asks for no website when you install it. It runs on a page only after you press it, or on sites you choose. It talks only to your Drop: no analytics, no ads, no tracking. A screenshot leaves your browser only when you press Send.

Comments work on HTTPS and local HTTP pages. On other HTTP pages, measure and highlight still work. If the browser needs permission to take a screenshot, press Drop in the browser toolbar and retry it, or send without one.

Guide: https://drop.vitehub.dev/docs/extension
Privacy policy: https://drop.vitehub.dev/docs/extension#privacy
```

### Screenshots

1280×800 PNGs in [`public/shots/extension/`](../../../public/shots/extension/), listed in `shared/shots.json` (`pnpm shots:sync` rewrites the table), made by `node harness/store-shots.mjs` from the E2E build
(`pnpm run build:e2e` first; it uses port 47830, so don't run it beside another harness). The shots load live sites
whose pages change, so look over each one before uploading it. Upload #1 to #5 in this order, five at most. For Firefox Add-ons,
see [AMO-LISTING.md](AMO-LISTING.md); the PDF shot is for Chrome only.

<!-- shots:start -->
| # | File | Shows | Caption |
| --- | --- | --- | --- |
| 1 | `wiki-comment.png` | A Wikipedia article with three reviewer avatars pinned to it; one note is open on a highlighted word, with its reply box, and the Drop toolbar sits at the bottom of the page | Take notes on any page while you read |
| 2 | `pdf-mark.png` | A research paper open in Chrome's PDF viewer with its title circled in pink, and Drop's marker toolbar at the bottom: pens, colors, Cancel and Done | Mark up PDFs too |
| 3 | `jira-comment.png` | A Jira bug report with a note pinned to its Priority field: "Raise to Medium: support had three more reports this week", with a reply box | Leave notes on the tools your team already uses |
| 4 | `github-comment.png` | The vuejs/core README on GitHub with a note pinned to a line: "Link the migration guide from Vue 2 here", with a reply box | Review docs and READMEs where they live |
| 5 | `popup.png` | The extension's toolbar window over a Wikipedia page: switches to show the Drop hand on every page or on this site, and the signed-in Drop account | Choose where Drop shows up |
| 6 | `wiki-list.png` | The comment list over a Wikipedia article: a folder picker, a Resolved filter, Open in Drop, and three notes from one reader | See your notes for a page in one place |
<!-- shots:end -->

#6, `wiki-list.png` (the comment list), replaces the PDF shot on Firefox Add-ons.

## Privacy practices

### Single purpose

```text
Drop lets people review websites by saving comments, screenshots and private HTML copies of the pages they choose to their Drop.
```

### Permission justifications

| Permission | Justification |
| --- | --- |
| `activeTab` | Puts the review toolbar on the current tab after the person presses the toolbar button, the keyboard shortcut or the "Comment with Drop" menu item, and takes the screenshot of the visible tab for a comment. Reads the tab during a user-started capture, and photographs drawings the page won't hand over, such as WebGL canvases, for that copy. |
| `scripting` | Injects the review toolbar's script into the tab the person pressed Drop on, or into a site they chose to keep Drop on. Reads rendered screens and their files during capture. In the background tabs of a capture, tells the page that its content is in view, so it shows. |
| `storage` | Keeps the address of the person's Drop, their sign-in to it, and their settings (where the hand shows, kept sites, any comment destinations saved by earlier versions) in the browser. Keeps capture drafts in session storage. |
| `identity` | Opens the sign-in window of the person's Drop (OAuth with PKCE) when they connect the extension. |
| `contextMenus` | Adds "Comment with Drop" to the page's right-click menu. |
| Host permissions (optional, `<all_urls>`) | None at install. The browser asks for one site when the person starts an automatic capture or turns on "On this site", for the sites that hold a capture's missing files when they press "Get missing files", for the person's Drop address when they connect it, and for all sites only when they turn on "On every page"; then the hand shows on every page, and comments load only on sites where they have notes or a review. Turning a switch off gives the permission back. |
| Remote code | No. Every script the extension runs is in the package. |

### Data usage

Tick these data types. All of them go only to the Drop the person connects (drop.vitehub.dev unless they choose
another), and only for the single purpose above.

| Data type | Collected | What and when |
| --- | --- | --- |
| Website content | Yes | When the person presses Send: the comment's screenshot of the visible tab, the description of the element they picked. On Save private drop, rendered page text, visible field values except password, one-time-code and card fields, images, fonts and styles. |
| Web history | Yes | The address of a site and page the person comments on, or opens Drop on where they have notes or a review. The hostname of a site when they save a copy. |
| User activity | Yes | Where the person clicked for a comment. On a review shared with others, their cursor position while the toolbar is open, shown to the others on that review. |
| Personal communications | Yes | The comments and replies the person writes, and images they attach. On a shared review the others on it read them and reply. |
| Authentication information | Yes | The sign-in tokens the person's Drop issues, kept in the browser and sent only back to that Drop. Saving a copy uses their signed-in Drop session. |
| Personally identifiable information | Yes | The account name and email the Drop returns at sign-in, kept in the browser and shown in the extension. The email confirms ownership when saving a copy. |
| Health, financial and payment, location | No | |

Certify all three:

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.
