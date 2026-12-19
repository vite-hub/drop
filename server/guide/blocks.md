# Blocks in Drop

Drop renders every block from [comark-ui](https://comark-ui.onmax.me). Pick the block from the table, copy its example, and change the content. Each section links the plugin's page with its full syntax. Leave optional titles, labels, captions, and notes out unless they tell the reader something the block doesn't already show.

Drop reads no files, so a block that points at one (`src` on `::table`, `::tests`, or `::cast`) shows a problem instead. Paste the data into the block, as the examples here do.

| To show | Write |
| --- | --- |
| Steps to follow in order | [steps](#steps) |
| The same thing for each OS, package manager, or option | [tabs](#tabs) |
| Detail most readers can skip | [details](#details) |
| Links to the next pages | [cards](#cards) |
| A component's props or a command's options | [fields](#fields) |
| A project's files | [a file tree](#file-trees) |
| Several files to read, one at a time beside their tree | [a file browser](#file-browsers) |
| A suggested code change | [a diff](#diffs) |
| Branches, merges, and which branch has a fix | [a git graph](#git-graphs) |
| A file's code, with lines marked or explained | [code titles, marks, and notes](#code-titles-marks-and-notes) |
| Numbers that moved, or progress | [metrics](#metrics) |
| Rows of data | [a data table](#data-tables) |
| A trend or a comparison | [a chart](#charts) |
| A test run | [test results](#test-results) |
| A terminal session | [a terminal recording](#terminal-recordings) |
| Where claims come from | [numbered sources](#sources) |
| A photo or a screenshot with a line of text under it | [a caption](#captions) |
| Numbered figures and tables | [figures and references](#figures-and-references) |
| A doc's status, PR, and author | [properties](#properties) |
| Contents at the top | [a table of contents](#table-of-contents) |
| A version or a status | [a badge](#badges) |
| A shortcut | [keys](#keys) |
| A phrase to notice | [a highlight](#highlights-and-superscripts) |
| An edit to suggest in the text | [CriticMarkup](#suggested-edits) |
| Terms and their meaning | [a definition list](#definition-lists) |
| An icon | [an icon](#icons) |
| Colors | [swatches and palettes](#colors) |
| A link for a phone | [a QR code](#qr-codes) |
| A recording | [a video or audio file](#video-and-audio) |
| A YouTube, Vimeo, Loom, Spotify, CodePen, or Figma link | [an embed](#embeds) |
| A week of event cards with a reading pane | [a weekly calendar](#weekly-calendar) |
| A post from X, Bluesky, Mastodon, Threads, or LinkedIn | [a social post](#social-posts) |
| Several screenshots or photos in one place | [a carousel](#carousels) |
| Photos to see all at once, in a grid | [a gallery](#galleries) |
| A table or block to see larger | [a zoom](#zoom) |
| A PlantUML, Graphviz, D2, DBML, or ASCII diagram | [a diagram](#diagrams) |
| A question to check, a poll, or a card to recall | [a quiz](#quizzes) |
| A choice between photos or designs | [a poll of picture cards](#picture-cards) |

## Steps

```md
::steps
### Install
Run `pnpm install`.

### Configure
Copy `.env.example` to `.env`.

### Start
Run `pnpm dev`.
::
```

Each `###` heading starts a numbered step. [comark-steps](https://comark-ui.onmax.me/steps/)

## Tabs

````md
::tabs{sync="os"}
:::tabs-item{label="macOS"}
Press **⌘K** to search.
:::

:::tabs-item{label="Windows"}
Press **Ctrl+K** to search.
:::
::

::code-group
```sh [pnpm]
pnpm add drop-client
```
```sh [npm]
npm install drop-client
```
::
````

`sync` switches every tab group with the same name together. `::code-group` turns fences into tabs named by their `[label]`. [comark-tabs](https://comark-ui.onmax.me/tabs/)

## Details

```md
::details{summary="Why the migration runs twice"}
The first run adds the column, and the second fills it once the deploy is live.
::

::accordion
:::accordion-item{label="Who reviews this?"}
The owner of each folder it touches.
:::

:::accordion-item{label="When does it ship?"}
After the review, on the next deploy.
:::
::
```

`::collapsible` hides a block behind a Show and Hide toggle. [comark-details](https://comark-ui.onmax.me/details/)

## Cards

```md
::card-group
:::card{title="Review guide" icon="lucide:book-open" to="https://drop.vitehub.dev/docs/review"}
How to comment and resolve.
:::

:::card{title="Self-host" icon="lucide:server" to="https://drop.vitehub.dev/docs/self-host"}
Run Drop on your own Worker.
:::
::
```

`::columns` with `:::column` lays out any blocks side by side. [comark-cards](https://comark-ui.onmax.me/cards/)

## Fields

```md
::field-group
:::field{name="title" type="string" required}
The doc's title. Defaults to its first heading.
:::

:::field{name="lifetime" type="string" default="review"}
How long the drop stays: `temporary`, `review`, or `keep`.
:::
::
```

[comark-fields](https://comark-ui.onmax.me/fields/)

## File trees

````md
::file-tree
```
server/
  utils/
    publish.ts  # checks the doc
  routes/
package.json
```
::
````

A `#` comment after a name becomes its note. [comark-file-tree](https://comark-ui.onmax.me/file-tree/)

## File browsers

`````md
::files{title="Review skill"}
```md [skills/review/SKILL.md] # the entry point
# Review

Read the **diff** first, then the tests.
```

```ts [skills/review/run.ts]
export function run(diff: string) {
  return diff.split("\n").filter((line) => line.startsWith("+"));
}
```
::
`````

Each fence is a file, titled with its path and an optional `# note` when the path alone doesn't say enough. The tree sits beside one file at a time, and a Markdown file shows as prose with its source one click away. `selected="<path>"` opens another file first. [comark-files](https://github.com/onmax/comark-ui/tree/main/packages/files)

## Diffs

````md
::diff{label="Suggested change"}
```ts [server/utils/publish.ts]
if (issues.length) throw error
```
```ts
if (issues.annotations.length) throw error
```
::
````

The first fence is the code as it is, the second as it should be. [comark-diff](https://comark-ui.onmax.me/diff/)

## Git graphs

````md
```git-graph [Sign-in stack]
* 0d65aff 676e7b8 (HEAD -> main) Bump Vite to 8
| * 67cab57 8bb4fd2 (stack/sign-in-form) Remember the last email
| * 8bb4fd2 676e7b8 Sign-in form
|/
* 676e7b8 Release 1.4
```
````

Paste what `git log --all --graph --oneline --decorate --parents` prints; the label in brackets is the title. [comark-git-graph](https://comark-ui.onmax.me/git-graph/)

## Code titles, marks, and notes

````md
```ts title="server/limits.ts" ins={3} del={2} showLineNumbers
export const limits = {
  drops: 10,
  drops: 50,
}
```

```ts [server/count.ts]
const rows = await db.select().from(drops) // <1>
return rows.length // <2>
```

1. One query for the whole list.
2. Counts in memory, since the list is short.
````

`ins`, `del`, and `mark` take line ranges such as `{2-4}`, and `collapse={5-9}` folds lines. A `// <1>` comment points at the item with that number in the list after the block. [comark-code](https://comark-ui.onmax.me/code/), [comark-code-notes](https://comark-ui.onmax.me/code-notes/)

## Metrics

```md
The bundle went from :delta{from=412 to=388 unit="kB" better="lower"}, and the migration is :progress{value=0.6 label="Migrated"}.

::stats{better="lower"}
| Metric | Before | After |
| --- | --- | --- |
| JavaScript | 412 kB | 388 kB |
| Largest paint | 2.4 s | 1.9 s |
::
```

`better` says which way is good, so the change shows green or red. [comark-metrics](https://comark-ui.onmax.me/metrics/)

## Data tables

````md
```csv
Route,Before (ms),After (ms)
/drops,180,95
/d/:link,240,130
```

::table{sort}
```json
[
  { "team": "Web", "open": 4 },
  { "team": "API", "open": 9 }
]
```
::
````

A ` ```csv ` or ` ```tsv ` fence becomes a table with Copy CSV and Copy Markdown buttons. `::table{sort}` makes its headers sort. [comark-table](https://comark-ui.onmax.me/table/)

## Charts

```md
::chart{title="Reviews per day" type="bar"}
| day | reviews |
| --- | --: |
| Monday | 3 |
| Tuesday | 7 |
| Wednesday | 5 |
::
```

The first column is the x axis and each other column a series. `type` is `line`, `bar`, `area`, `scatter`, or `pie`. [comark-charts](https://comark-ui.onmax.me/charts/)

## Test results

````md
::tests{title="Unit tests"}
```xml
<testsuites time="1.2">
  <testsuite name="publish.test.ts">
    <testcase name="publishes a doc" time="0.4"/>
    <testcase name="refuses an empty doc" time="0.2">
      <failure message="expected 400, got 200">AssertionError: expected 400, got 200</failure>
    </testcase>
  </testsuite>
</testsuites>
```
::
````

Paste a JUnit XML report into the fence. [comark-tests](https://comark-ui.onmax.me/tests/)

## Terminal recordings

````md
::cast{title="pnpm test"}
```json
{"version": 2, "width": 40, "height": 4}
[0.2, "o", "$ pnpm test\r\n"]
[0.8, "o", "\u001b[32m✓\u001b[39m 12 tests passed\r\n"]
```
::
````

Paste an asciinema v2 cast: a header line, then one event per line. Colors come through. [comark-cast](https://comark-ui.onmax.me/cast/)

## Sources

```md
Cold starts dropped by half :cite[1], and the new cache keeps them there :cite[2].

::sources
1. [Workers cold starts](https://developers.cloudflare.com/workers/)
2. [KV caching](https://developers.cloudflare.com/kv/)
::
```

[comark-sources](https://comark-ui.onmax.me/sources/)

## Captions

```md
![A temple by a river at dusk](https://example.com/temple.jpg)
**Day 3.** The temple from the ferry.
```

The line under an image, in the same paragraph, is its caption, with bold, links, and code kept. The image's title, the quoted text after its URL, is a caption too: `![A temple](https://example.com/temple.jpg "Day 3. The temple.")`. With both, the line is the caption. [comark-figure](https://comark-ui.onmax.me/figure/)

## Figures and references

```md
The new toolbar is in :ref{#fig-toolbar}.

![The review toolbar with Comment selected](https://example.com/toolbar.png){#fig-toolbar}

![The old toolbar, wrapping onto two rows](https://example.com/old-toolbar.png "Before the change")
```

An id that starts with `fig-` or `tbl-` numbers an image or a `::table`, and `:ref` to it reads as "Figure 1". An image's title becomes its caption, on an image without an id. [comark-xref](https://comark-ui.onmax.me/xref/), [comark-figure](https://comark-ui.onmax.me/figure/)

## Properties

```md
---
status: Ready for review
pr: https://github.com/vite-hub/drop/pull/54
author: onmax
date: 2026-10-24
---

The plan starts here.
```

`status`, `pr`, `author`, `date`, and `tags` in the front matter show as a box at the top. [comark-properties](https://comark-ui.onmax.me/properties/)

## Table of contents

```md
::toc
::

## Problem

## Plan
```

[comark-outline](https://comark-ui.onmax.me/outline/)

## Badges

```md
Retries :badge[beta]{color="warning"} on every route :badge[v2]{color="info"}.
```

`color` is `primary`, `neutral`, `info`, `success`, `warning`, or `error`. [comark-badge](https://comark-ui.onmax.me/badge/)

## Keys

```md
Press ++ctrl+shift+k++ to open the command menu, and ++esc++ to close it.
```

[comark-keys](https://comark-ui.onmax.me/keys/)

## Highlights and superscripts

```md
The deploy waits while ==a migration is pending==, which happens 2^nd^ in the queue.
```

[comark-mark](https://comark-ui.onmax.me/mark/)

## Suggested edits

```md
The limit is {--ten--}{++fifty++} drops, counted {~~daily~>monthly~~} for {==every team==}{>>Including the free plan?<<}.
```

CriticMarkup: `{++add++}`, `{--remove--}`, `{~~old~>new~~}`, and `{==text==}{>>a comment<<}`. [comark-critic](https://comark-ui.onmax.me/critic/)

## Definition lists

```md
Drop
: A doc, app, or file shared for review.

Lifetime
: How long a drop stays before it expires.
```

[comark-deflist](https://comark-ui.onmax.me/deflist/)

## Icons

```md
Merge once :icon{name="lucide:circle-check"} checks pass.
```

Any [Iconify](https://icones.js.org) name, `set:icon`. Cards, details, and tabs take the same names in `icon`. [comark-icon](https://comark-ui.onmax.me/icon/)

## Colors

```md
The button moves from `#3b82f6` to `oklch(0.55 0.2 264)`.

::palette
- Background: `#fafaf9`
- Primary: `oklch(0.55 0.2 264)`
::
```

A color in inline code gets a swatch. [comark-colors](https://comark-ui.onmax.me/colors/)

## QR codes

```md
Open the preview on your phone: :qr{value="https://drop.vitehub.dev"}
```

[comark-qr](https://comark-ui.onmax.me/qr/)

## Video and audio

```md
![The upload flow, recorded](https://drop.vitehub.dev/f/0b9f6a52-1c3e-4d8a-9f7e-2a6c5d4b3e10.mp4){loop muted width=1280 height=720}
```

An image link to an `.mp4`, `.webm`, `.mov`, `.mp3`, `.ogg`, or `.wav` file plays as a video or audio. Publish the recording with `file` and link its `fileUrl`, as with an image, and give a video its `width` and `height` in pixels so the page keeps its room while it loads. [comark-media](https://comark-ui.onmax.me/media/)

## Embeds

```md
::embed{url="https://www.youtube.com/watch?v=KCrXgy8qtjM" title="Vite in 100 seconds"}
::
```

[comark-embed](https://comark-ui.onmax.me/embed/)

## Weekly calendar

```md
::calendar{tz="Europe/Madrid" from="2026-12-14" to="2026-12-27"}
:::event{#prints at="2026-12-17T17:23" title="Winter prints" status="Pending"}
#summary
Proofs

#default
::::post{author="North Studio" platform="x"}
The first proofs are ready.
::::

#footer
::::poll{#approve-proofs}
Ready to print?

- [ ] Yes
- [ ] Revise
::::
:::
:::event{at="2026-12-24" title="Studio notes" status="Idea"}
Choose a sketch from the trip.
:::
::
```

Write one `:::event` per card, with a local date and an optional time. Leave free days empty. Use `lang="es"` for Spanish. The week opens beside the detail on a wide screen and above it on a phone. Keep links and images in the body. The optional `#summary` is plain text.

Give each poll a stable id of its own. Inside an event it stays an inline vote. Leave document questions at the top level. This calendar shows only what you write in this document. It never schedules a post. [comark-calendar](https://comark-ui.onmax.me/calendar/)

## Social posts

```md
::post{url="https://bsky.app/profile/tlin.bsky.social/post/3lxyz" author="Theo Lin" handle="tlin.bsky.social" time="2026-11-21T14:05:00Z" replies="6" reposts="21" likes="140"}
The bug report every maintainer wants: a repro, the version, and what they expected.

:::post{author="Mira Okafor" handle="miraokafor.bsky.social" time="2026-11-21"}
Links with a trailing slash 404 on 0.14.2.
:::
::
```

Copy the post's text and counts into the card: Drop draws it without loading anything from the platform, so it stays as it was. `url` picks the platform's logo, and a nested `:::post` is the quoted post. [comark-social](https://comark-ui.onmax.me/social/)

## Carousels

```md
::carousel{title="Before and after"}
![The toolbar wrapping onto two rows](https://example.com/before.png)

![The toolbar on one row](https://example.com/after.png)
::
```

Each image is a slide, and a click opens it whole. For many photos, `columns=2` or `columns=3` shows that many at a time, cropped to one shape, so a reader pages through them instead of scrolling past each one at full width. [comark-carousel](https://comark-ui.onmax.me/carousel/)

## Galleries

```md
::gallery{columns=3}
![A lake at dawn](https://example.com/lake.jpg)
**Day 1.** The lake by the cabin.

![A street market](https://example.com/market.jpg)
**Day 2.** The market.

![A boat on a river](https://example.com/boat.jpg "Day 3. The ferry.")
::
```

Every image is a cell, cropped to one shape, with its line or title as its caption. A click opens it whole, and the arrows page through the rest. `columns` is 2 to 6, 3 alone, and a narrow page shows fewer. Use a gallery to show photos all at once and a carousel to page through them. [comark-carousel](https://comark-ui.onmax.me/carousel/)

## Zoom

```md
::zoom{title="Retry policy"}
| Attempt | Wait |
| --- | --- |
| 1 | 1 s |
| 2 | 4 s |
::
```

A click opens the block full screen. Images zoom on their own. [comark-zoom](https://comark-ui.onmax.me/zoom/)

## Quizzes

```md
::question{#event-loop-order}
Which callback runs first once the current script ends?

- [x] A resolved promise's `then` callback
  > Promise callbacks are microtasks, which run before the next task.
- [ ] A `setTimeout(fn, 0)` callback
  > A timer queues a task, which waits for the microtasks.

#explain
After every task, the event loop empties the microtask queue.
::

::poll{#next-lesson note}
What should the next lesson cover?

- [ ] Web Workers
- [ ] Streams
::

::recall{#why-microtasks}
Why does a promise callback run before a zero-delay timer?

#answer
Promise callbacks are microtasks, and a timer's callback is a task.
::
```

Give each block an `#id` and keep it across versions. In a `::question`, mark the right options with `[x]` and put a `>` reason under every option. `#hint` adds a hint. Question options are shuffled, so don't write "All of the above". Polls keep the order you write. `note` on a poll lets each voter add a note to their vote. `read_drop` gives the doc's owner every note with the voter's name, and each other reader only their own. [comark-quiz](https://comark-ui.onmax.me/quiz/)

For long poll options, make each title short enough to scan and name what sets that choice apart. Put the description on a `>` line indented by two spaces. If the reader is choosing a reply, write the title in their language and put the exact draft below it once, in its original language. A short option can stand alone.

Put each top-level `::poll` directly after the paragraphs it asks about. Readers can expand a single-choice question there, choose an option or write an answer. The questions pill also lists every question, including multi-select polls. Opening one highlights its context. Consecutive polls share the same context. Put general questions at the end under `## Open questions` with at most one introductory paragraph so the viewer can scroll there. Otherwise general questions take readers to the top. Each person answers for themselves and can see other answers after voting. `decide` (`::poll{#layout decide}`) makes it one answer for everyone instead. Personal and shared answers and threads are kept separately: switching modes hides the other mode's history, and switching back restores it. Use a new id to start fresh. A poll inside another block stays a vote in the page.

### Picture cards

```md
::poll{#album multiple columns=3}
Which photos go in the album?

- [ ] ![A lake at dawn](https://example.com/lake.jpg) The lake
- [ ] ![A street market](https://example.com/market.jpg) The market {recommended}
- [ ] ![A boat on a river](https://example.com/boat.jpg) The boat
  > Blurry, but the only one from the ferry.
::
```

`columns` lays a poll's options out as a grid of cards, 2 to 6 across, 3 alone, and two on a phone. An option that starts with an image is a picture card, with the text after it as its label. Drop shows the same cards in the questions pill. Give each picture an https address or a `/f/` file of the drop.

## Diagrams

````md
```dot
digraph { rankdir=LR; node [shape=box]; agent -> drop [label="publish"]; drop -> reviewer [label="link"] }
```
````

` ```plantuml `, ` ```graphviz ` (or ` ```dot `), ` ```d2 `, ` ```dbml `, and ` ```goat ` (or ` ```svgbob `) fences draw through [Kroki](https://kroki.io), which sees the diagram's source. Use [Mermaid](markdown.md#mermaid), drawn by Drop itself, for anything private. [comark-diagrams](https://comark-ui.onmax.me/diagrams/)

## Links

Every web link shows as a chip with its site's icon, and `@user` as a chip with their GitHub avatar. Add `{chip=false}` after a link to keep it plain: `[the guide](https://vite.dev/guide/){chip=false}`. `owner/repo#12` links to that issue or pull request, and each heading gets a link to itself. [comark-chips](https://comark-ui.onmax.me/chips/), [comark-github](https://comark-ui.onmax.me/github/), [comark-links](https://comark-ui.onmax.me/links/)

Inline HTML that GitHub allows, such as `<kbd>`, `<sub>`, and `<details>`, renders as on GitHub. Bold and italics also work next to Chinese, Japanese, and Korean punctuation ([comark-cjk](https://comark-ui.onmax.me/cjk/)).
