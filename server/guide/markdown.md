# Markdown in Drop

Drop renders only the syntax on this page and the [blocks](blocks.md) it links. Comark supports more, but here the rest shows up as plain text or as an "Unsupported component" box. Publish `html` when a doc needs its own layout.

| To show | Write |
| --- | --- |
| A note, tip, decision, or risk | [an alert](#alerts) |
| A flow, a sequence, or how parts relate | [a Mermaid diagram](#mermaid) |
| Where a claim comes from | [a footnote](#footnotes) |
| An equation or a formula | [LaTeX math](#math) |
| Code | [a fenced block with its language](#code) |
| Progress on a list of steps | a task list: `- [x] done`, `- [ ] next` |
| A screenshot with marks, or a before and after | [an annotated screenshot](#annotated-screenshots) |
| Something interactive: a demo, an animated figure, a small widget | [another drop shown in the doc](#interactive-drops) |
| A review of copy or a doc, each change or question with its reason | `:suggestion` and `:comment` from [comark-comments](https://comark-ui.onmax.me/comments/). Read [their syntax](https://drop.vitehub.dev/.well-known/skills/pr-evidence/references/comark-ui/references/comments.md) first |
| Steps, tabs, cards, a diff, metrics, a data table, a chart, test results, and more | [a block](blocks.md) |

Headings, lists, tables, links, `~~strikethrough~~`, and `![alt](https://…)` images work as in GitHub. A bare `https://` URL becomes a link, and every web link shows as a chip with its site's icon ([links](blocks.md#links)). `#1719` in the text links to that pull request or issue when the doc links to it, or to the doc's only GitHub repository, so link the repository once.

## Live editing

People can edit a doc together in the browser (`share: team_edit`), components, footnotes and [suggested edits](blocks.md#suggested-edits) included. Click the text to edit it. Drop publishes automatically when you pause. The first save may reformat the source, such as padding table cells, without changing what readers see. If the editor can't preserve the document, it stays read-only. Choose **More** → **Why can't I edit?** for details.

## Alerts

```md
> [!IMPORTANT]
> **Decision:** keep the existing endpoint. Clients pin its response shape.
```

| Kind | Use it for |
| --- | --- |
| `NOTE` | Context the reader needs before the next step |
| `TIP` | A shortcut or a better way to do something |
| `IMPORTANT` | A decision or requirement. Start with a bold label such as `**Decision:**` |
| `WARNING` | A risk the reader should check |
| `CAUTION` | An action that loses data or can't be undone |

An alert can hold several paragraphs, lists, and code. The components `::alert`, `::callout`, `::caution`, `::important`, `::info`, `::note`, `::tip`, and `::warning` draw the same box without the label, so write an alert instead.

## Code

````md
```ts {2}
const drop = await publish({ markdown })
const url = drop.url
```
````

Use a common language name or alias such as `ts`, `py`, or `sh`. An unknown language or a missing one gives plain text. `{2}` highlights line 2. `{1,3-5}` highlights lines 1 and 3 to 5.

## Code changes

````md
::diff{line=14}
```ts [server/api/drops.get.ts]
const limit = 20
```
```ts
const limit = Number(getQuery(event).limit ?? 20)
```
::
````

`::diff` shows one file's lines before and after, with the file, line numbers, and the changed words marked. Copy real lines from the change. The full syntax is in [the annotation reference](https://drop.vitehub.dev/.well-known/skills/pr-evidence/references/annotations.md#diff).

## A whole pull request

`````md
::pull{title="Page the drops list" href="https://github.com/acme/drop/pull/42"}
:::scope{title="Page the list"}
The list reads its page size from the query, so a long list loads in pages.
````diff
diff --git a/server/api/drops.get.ts b/server/api/drops.get.ts
--- a/server/api/drops.get.ts
+++ b/server/api/drops.get.ts
@@ -12,3 +12,3 @@ export default defineEventHandler(async (event) => {
   const user = await requireUser(event)
-  const limit = 20
+  const limit = Number(getQuery(event).limit ?? 20)
   return listDrops(user, { limit })
````
:::
::
`````

`::pull` shows a pull request's whole `git diff`, closed to one line with its counts until a reader opens it. Paste the output of `git diff` or `gh pr diff` into a `diff` fence. With more than one intent, split the diff by file into `:::scope`s, each with a title of four words or fewer, a line on why its files change, and a fence containing only those files' diffs.

## Mermaid

````md
```mermaid
graph LR
  Draft --> Review --> Published
```
````

Drop draws the diagram on the server. Use one per doc when you can: a doc shows at most 4 diagrams and 8,000 characters of Mermaid. Past that, or when the source is invalid, the diagram shows as its source text, and past the limits the box above the doc says why.

## Math

```md
Each pair of the $n$ ducks shares one roll, so the bakery bakes

$$
\binom{n}{2} = \frac{n(n-1)}{2}
$$

rolls a day.
```

Write inline math between single `$` signs and display math between `$$` signs, as in LaTeX. A fence with the language `math` is display math too. Drop typesets each formula on the server as MathML, so it's real text that readers can select, copy, and comment on, and a doc without math loads nothing for it. "Copy as Markdown" gives the LaTeX as written.

A `$` before a digit or a space stays text, so `$5 and $10` are prices. To write a dollar sign before a letter, escape it as `\$x`. A formula that doesn't typeset shows its TeX, and the box above the doc says why. [comark-mathml](https://comark-ui.onmax.me/math/)

## Footnotes

```md
Cold starts dropped to 40 ms.[^bench]

[^bench]: Median of 200 requests on the staging Worker, 2026-10-14.
```

Drop numbers them in order and lists them under a Footnotes heading at the end. A definition can hold links, bold, and code. [comark-footnotes](https://comark-ui.onmax.me/footnotes/)

## Annotated screenshots

```md
::screenshot{src="https://example.com/settings.png" alt="Settings page with the Save button below the fold" viewport="1440x900"}
:::annotation{x=72 y=88 w=20 h=8 color="red"}
Save sits below the fold on a laptop screen.
:::
::
```

`::screenshot` marks areas of an image, and `::compare` puts two screenshots side by side as before and after. `src` takes an `https://` URL or the `fileUrl` of an image published with `file`. Before you write marks or a comparison, read the full syntax in [the annotation reference](https://drop.vitehub.dev/.well-known/skills/pr-evidence/references/annotations.md). When the syntax is wrong, `publish` fails and lists every problem. [comark-annotate](https://comark-ui.onmax.me/annotate/)

## Preview tours

Use one top-level `::before-after` per change. It renders a comparison and links to a tour on the live after preview. Publish both captures as doc `images`. Take the first on the base deployment and the second on the new preview. Give each its actual page URL in `href`. Leave the after URL's fragment free for Drop.

Capture the same section at the same size both times. Include a landmark such as a heading or the adjacent field so reviewers can locate the change. Check that the earlier state still makes sense at 300 pixels wide. Name what changed in the title.

```md
::before-after{title="Filter by status" target="#status-filter" priority=10}
:::screenshot{src="./before.png" alt="Order list with search" href="https://main.preview.example.com/orders"}
:::
:::screenshot{src="./after.png" alt="Order list with a status filter" href="https://pr12.preview.example.com/orders"}
:::
::
```

`target` is a stable CSS selector for one visible element on the after page. Drop measures it each time. `title` defaults to the after screenshot's alt text. Higher `priority` comes first, with document order breaking ties and a default of 0. Keep one preview origin across pages. Anyone who can open the doc and connect to that preview through `review.js` or the extension can take the tour. Only use trusted previews, since the preview receives these steps and their before images.

## Drafts

A draft is a person's notes for a part of the doc that isn't written yet. It shows tinted and in italics, with a Draft label and a **Copy prompt** button that copies `Address draft #d1 in <the doc's link>`. The person pastes that line into a chat with any agent.

People who can edit the doc add drafts in place: they turn on **Draft** in the bottom bar (or press D), click a paragraph, and write in Drop's Markdown editor. Enter saves, Ctrl+Enter starts a new paragraph, and Esc discards. A click on a draft's notes edits them. The block lands under that paragraph and each save publishes a new version. You find it in the Markdown like any other draft.

Once a draft has a reply, the person decides what stays. **Use** puts the reply in the doc as normal text in place of the whole draft, **Use notes** does the same with the notes, **Edit** opens the reply in the editor, and the trash by the Draft label deletes the draft. Each of these publishes a new version, so the draft is still in the history.

```md
::draft{#d1 author="Fran"}
Something small near the beach, not a big hotel. Needs parking.

#reply
A guesthouse in a village outside the main town, with its own parking.
::
```

When a prompt asks you to address a draft:

- **Read the latest version** with `read_drop` and find `::draft{#d1}`.
- **Never change the notes.** They are the person's words: don't reword, shorten, fix, move, or delete them, and leave every other draft as it is.
- **Write your paragraph in the `#reply` slot** of that draft, after the notes, and set `agent` to your name: `::draft{#d1 author="Fran" agent="Claude"}`. Replace an earlier reply; don't add a second one, and remove `stale` and `edited` from the draft when you publish.
- **`stale`** means the notes changed after the last reply was written: write the reply again from the notes as they are now.
- **`edited="Name"`** means that person rewrote the reply and is asking you for another pass: start from their version, keep their changes, and check it against the notes.
- **Write from the notes only.** Keep every point they make and add none they don't. Where they ask a question or leave something open, keep it open.
- **Publish the next version** with `previous` and `base`, and say in the changelog which draft you addressed.

`id` names the draft in the prompt: letters, digits, `-` and `_`, up to 40. Give each draft a unique ID in the document. Drafts without a valid, unique ID show their notes and reply but offer no Copy prompt. `author` names who wrote the notes. Drop sets `stale` and `edited` itself when people change the notes or the reply in the viewer.

## Interactive drops

A doc runs no scripts. To show something that does, publish it as its own `html` drop first, then embed that drop's link in the doc:

```md
::embed{url="https://drop.vitehub.dev/d/k7f2q9m4x8wd" height=420 title="How a rebuild uses the snapshots"}
::
```

`url` is the drop's HTTPS `/d/` address, as `publish` returns it. `height` is the box's height in pixels, 120 to 1600 (default 480): set it to what the drop needs, since the box doesn't grow with it. `title` names the frame for screen readers and is the link text where the drop can't show. Outside Drop, such as in `comark-lint` or a local render, the block is a link card to the drop.

For a Drop served over HTTP, such as `http://localhost:3000`, use Drop's legacy `::drop` block with the address returned by `publish`, since `::embed` accepts only HTTPS:

```md
::drop{link="http://localhost:3000/d/k7f2q9m4x8wd" height=420 title="How a rebuild uses the snapshots"}
::
```

To lint this fallback with `comark-lint`, include `"drop"` in your `comark-lint.config.mjs` components, for example `export default { components: ["drop"] }`. HTTPS `::embed` needs no custom lint configuration.

The drop runs in its own sandbox inside the doc, so it can't reach Drop, the reader's session, or the doc around it. Make it one self-contained HTML file: with no origin of its own, it can't load another drop's files or Drop's private images. An HTML drop plays in that sandbox. A PDF, image, or video drop shows in the doc's flow at its own height, so `height` doesn't apply: a PDF's pages appear one after another as images, their links still open, and the PDF's page comments show as pins you can't edit from the doc, resolved ones greyed. An app or a doc shows a note instead. Each reader sees the drop only if they may open it themselves, so share it at least as widely as the doc. On the doc's plain `/f/` page, which runs no scripts, the box is a link to the drop.

## PDFs

A PDF that is part of the doc, such as a CV under a cover letter, goes in as a file, like a screenshot: publish it with `file`, then write its `fileUrl` as an image on a line of its own:

```md
![Curriculum vitae](/f/0b6f3c2e-8d4a-4c1e-9f7b-2a5d6e8c1f40.pdf)
```

Drop shows its pages in the doc, in order, at the doc's width, with their links still working; the alt text names it where the pages can't show. A doc shows the first 500 pages of a PDF, embedded or attached, and links the rest. It shows the pages of up to 10 attached PDFs; past that, a PDF's box says so and links the file. Like an embedded screenshot, the PDF then belongs to the doc and lives and goes to the Trash with it. Inside a line of text, the same image is a link to the PDF. A PDF that should stay its own drop, with its own comments and lifetime, is embedded by its link instead: `::embed{url="<its /d/ link>"}`.

## Front matter

```md
---
title: Publish permanent plans
status: Ready for review
author: onmax
tags: [plans, publishing]
supersedes: https://drop.vitehub.dev/d/k7f2q9/publish-plans
---
```

`status`, `pr`, `author`, `date`, and `tags` show as a box of properties at the top of the doc. Drop adds the drop's `resources` to it as links (a `Preview` stays in the page header) and the day the version was published as Updated, so don't write those again. Facts about the doc go in the front matter, not in a line under its title.

Set `title` when the first heading isn't the doc's title. Add `supersedes`, the link of a separate doc this one replaces, only when the reader needs to see that link. A new version of the same drop goes through `previous`, which keeps the history on the drop page.

## What Drop doesn't render

| Written | Shows as | Write instead |
| --- | --- | --- |
| `:time[2026-11-02]` | the date as written, never "2 days ago" | the date itself, such as `Nov 2, 2026` |
| `::bundle` | a problem: it measures build folders, and Drop reads no files ([comark-bundle](https://comark-ui.onmax.me/bundle/)) | a [table](blocks.md#data-tables) or [metrics](blocks.md#metrics) with the sizes |
| `:rocket:` | an "Unsupported component" box | the emoji itself, when it carries meaning |
| `#123` in a doc that links to no GitHub repository, to several and not to that number, or to that number in two repositories | plain text | `owner/repo#123`, or a full link: `[#123](https://github.com/owner/repo/pull/123)` |
| `<script>`, `<style>`, `<iframe>`, or a tag GitHub doesn't allow | nothing | Markdown, a [block](blocks.md), an [interactive drop](#interactive-drops), or publish `html` |

A word that starts with a colon, such as `:name`, also renders as an "Unsupported component" box. In prose, attach the colon to the word before it: `Note: text`, `key:value`, and `10:30` stay plain.
