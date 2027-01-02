---
name: prototype
description: Build a clickable Drop canvas for feedback on an existing UI or to compare design options. Use when someone wants to try or iterate on a screen, see the same page on desktop and phone, prototype a flow or widget, or compare live previews with sketches.
---

# Prototype

Start with what the reviewer wants to do inside the canvas.

- **Try an existing screen.** Use the app's own components, layout and interactions with fictional data. Keep the current design until the reviewer asks for changes. Desktop and phone are two views of the same screen. Read [Run an existing screen](references/canvas.md#run-an-existing-screen), then go to step 3.
- **Try one new idea.** Build the requested flow in interactive HTML and go to step 3.
- **Compare designs.** Follow steps 1 and 2. For changes to an existing product, include today's screen as a reference and vary only the part under review.

## 1. Name the question

Write the question in one sentence, such as "Which pricing card makes Team the obvious choice?" Then list what stays the same in every item (the copy, the data, the page around the part that varies) and what varies.

Done when the question fits in one sentence and you can list what stays fixed.

## 2. Pick the directions

Use the requested number of options. Otherwise choose 3 to 6 directions that differ in their idea: layout, metaphor, density, interaction. Each one must be a genuinely different answer to the question, one a reviewer could prefer for a reason the others don't offer. Two colour schemes of one layout are one direction, and so are two spacings of one idea. Name each item `Thing · variation`, such as `Pricing card · compact` or `Hero · split image`, and give it a one-line note that says what it tries. People and agents point at items by that name ("make Hero · split image denser"), so keep names unique and sayable; `Variant B` says nothing. If two notes could swap names, replace one of them.

Done when every item has a name and a note no other item could carry.

## 3. Build one page

One self-contained HTML page. Each item is a `<section>` directly inside `<body>`:

```html
<section id="v-pricing-tiers" data-variant="Pricing · three tiers" data-note="Free, Team, Business; Team highlighted" data-width="1280">…</section>
<section id="v-pricing-mobile" data-variant="Pricing · mobile stack" data-note="One card per plan, Team first" data-width="390" data-height="844">…</section>
```

- `id` is `v-` and the name in lowercase words and dashes. Every other id inside an item starts with the item's id (`v-pricing-tiers-cta`), so each comment's anchor names its item.
- `data-width` is the item's real width in pixels (default 1280). `data-height` fixes its height and scrolls the rest; leave it out and the item is as tall as its content.
- `data-x` and `data-y` place an item on the canvas, in canvas pixels from the top-left. Items without them follow in rows to the right, 160px apart, with 240px between rows and a new row once one passes 5600px (four 1280px items). Set them to lay the canvas out yourself, such as a desktop item with its mobile item beside it and the next pair in a row below; every reader opens that layout until they drag an item. Names and notes stay readable at any zoom: zoomed out, a label shows only what fits in the gap above its item, the note going first and then the name, so leave no extra room for them.
- Use the product's real copy and plausible data in every item. Lorem ipsum hides the question.
- Make the items live: real inputs, hovers, menus. Load libraries from a CDN such as `https://esm.sh/three`.
- Drop listens for keys on the page too: Esc closes what Drop has open, and C, E and single letters pick its tools. When an item uses one of those keys itself, such as Esc to close its own menu, call `event.preventDefault()` in that handler so Drop leaves the key alone.
- Put everything visible inside a section. Draw no switcher, bar, or picker of your own, and paste no picker script: Drop runs its own on every page with `data-variant` items.

### One frame for every item

Paste this shell as the page's first `<style>`, before any item's own styles. It gives every item the same font, size, leading, background, padding and colors, so two items differ only in the idea they try:

```html
<style>
  :root {
    color-scheme: light;
    --prototype-font: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    --prototype-font-mono: ui-monospace, "SF Mono", Menlo, monospace;
    --prototype-bg: #fff; --prototype-surface: #fafafa; --prototype-fg: #171717; --prototype-muted: #737373;
    --prototype-line: rgb(0 0 0 / .08); --prototype-accent: #2563eb;
    --prototype-radius: 8px; --prototype-pad: 32px;
  }
  :root[data-theme="dark"], body > [data-variant][data-theme="dark"] {
    color-scheme: dark;
    --prototype-bg: #171717; --prototype-surface: #1f1f1f; --prototype-fg: #fafafa; --prototype-muted: #a3a3a3;
    --prototype-line: #2a2a2a; --prototype-accent: #60a5fa;
  }
  body > [data-variant] {
    box-sizing: border-box; padding: var(--prototype-pad);
    background: var(--prototype-bg); color: var(--prototype-fg);
    font: 16px/1.5 var(--prototype-font); font-synthesis: none;
    -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;
  }
  body > [data-variant] * { box-sizing: border-box; }
  body > [data-variant] :is(h1, h2, h3, h4) { line-height: 1.15; text-wrap: balance; }
  body > [data-variant] :is(button, input, select, textarea) { font: inherit; color: inherit; }
</style>
```

- **For a real product**, set the tokens in `:root` to its font, colors and radius, once. Keep the defaults only when there is no product yet.
- **Item styles use the tokens** (`var(--prototype-line)`, `var(--prototype-muted)`), never a raw hex, so the whole page changes in one place.
- **An item overrides a token only when its direction is about that property**, scoped to its id: `#v-hero-editorial { --prototype-font: Georgia, serif; }`. A whole-page item with its own header sets `--prototype-pad: 0`.
- **Dark mode**: `data-theme="dark"` on `<html>` turns every item dark; on one section, it shows that item's dark version beside the light ones.
- Live items (`data-src`) draw their own page; Drop removes their padding.

### A flow: rows of screens with arrows

When the question is how someone moves through screens (an app's session, a checkout), show it as one item that holds the screens in rows, next to one live item to try it:

- One row per path through the screens, such as "Pay with card" or "Card declined". A short title above each row is the only text.
- Arrows start at the button you press and end at the screen it opens. Give each one a label of a word or two: the button's own text, or what happens ("time's up").
- Show real states in every screen: the numbers, timers and toasts that screen would show at that moment.
- No captions under screens, no intro heading or paragraph, no legend. When a row needs a sentence to explain it, the screens are wrong.

Drop draws the arrows: mark each screen `data-screen` and give the button `data-go` with the id of the screen it leads to, and `data-label`. The markup and a row layout are in [references/canvas.md](references/canvas.md#flows-rows-of-screens-with-arrows).

Canvas details (flows, URL items for live previews, every page of a preview, variants as routes in the real app, tooltips and menus Drop can hold open, animation, opting out) are in [references/canvas.md](references/canvas.md). Read it when an item is a flow, shows a deployed page or an app route, has a popover, or animates.

## 4. Publish the first round

Before publishing, try the requested interaction inside each item locally with [the picker](assets/picker.js). Screenshots and external links leave reviewers unable to try the controls in place. If a control needs a backend you cannot simulate, say which part is unavailable.

Check the audience before publishing. On personal and team hosts, anyone with the link can view a new top-level prototype by default. For internal prototypes on a team host use `share: "team"` outside public folders. For sensitive prototypes use `share: "private"` outside shared folders. Otherwise omit `share`, including on revisions, and report the access Drop returns.

Prefer Drop's MCP `publish` with the session's publishing hook. Without the hook, run `drop-mentions connect` and pass the key from the file it names as `agentKey`. Without the tool, pipe the same JSON arguments to `drop-mentions publish`. If you have to publish through a signed-in browser, run `drop-mentions connect --drop <id>` in the publishing session after every version, before returning the link. Keep the session key out of the browser.

Call `list_folders` and use a folder that fits the audience and purpose. Publish ONE page with `publish`: `html`, a `title`, a `slug`, `lifetime: "temporary"` unless it goes in a folder, and a `changelog` that names the question the items answer. Fix any warnings from `publish` and submit corrections with `previous` and `base`. Only open the prototype if the user asks for a visual check. One page holds every item; a doc of links or one drop per item splits the comments and the comparison.

Give the user the link first. A single item opens in focus, so reviewers can use its controls immediately.

For multiple items, include navigation tips. On touchscreens, tap an item to use its controls. On desktop, double-click its name or press 1–9 to open it full size. Press ← or → to step between items and Esc to return to the canvas.

For one design, invite comments on the screen and skip the vote. For competing designs, ask which one they like as a decision in the same publish, so it shows in the drop's chat: a `::poll` that asks "Which do you like?" with one option per design, named as on the canvas (`1. Pricing · three tiers`, `2. Pricing · mobile stack`…). Each round's publish asks again with the items still in play; the new question replaces the old one.

## 5. Read the round

Call `read_drop` for comments and `chat` for messages and any vote. Sort every open comment into its item: the item's id shows as `#v-…` at the start of the selector, and otherwise the quoted text or the element's first words are in that item's section of your source. Apply page-wide feedback to all relevant items. Ask in `chat` if the intended target is unclear.

Keep every requested viewport across rounds. For competing designs, decide which designs to keep, change or replace. Done when every open comment sits under an item or has a question waiting for an answer.

## 6. Publish the next round

- "Change this one": edit that section in place. Keep its `id` and name, so its comments stay pinned and its spot on the canvas stays.
- "Try another": add a new section with a new `id` and name, and keep the original.
- "Drop it": remove that section.

Apply shared changes to every size and recheck the interactions. For example, a change to the message title should appear on both phone and desktop even if the reviewer only marked the phone.

Publish with `previous`, `base`, a `changelog` that says what changed and `resolves` for the comments you addressed. Use `chat` only to answer a question or say what changed. For a single design, repeat from step 5 as feedback arrives. For a comparison, remove unpicked designs with no comments, repeat the vote with the remaining choices and go to step 7 when the reviewer picks one.

## 7. Capture the verdict

Publish a last version, or write in `chat`, with the verdict: the item chosen, why, and what was rejected. Then tell the user the verdict and what to carry into the real code. Port the idea into the codebase's own components and styles; the prototype's markup stays in Drop.

## A prototype that needs several files

Prefer one HTML page: its versions keep every round, and comments follow the items across them. When a prototype truly needs several files, publish it as an app with `files`, keep the same `<section>` items in its `index.html`, and tell the user that an app keeps only its latest version, so earlier rounds can't be reopened.

Canvas after ibelick's [create-canvas](https://github.com/ibelick/ui-skills/blob/main/skills/create-canvas/SKILL.md); rounds after Matt Pocock's [prototype](https://github.com/mattpocock/skills/blob/main/skills/engineering/prototype/SKILL.md).
