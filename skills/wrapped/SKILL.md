---
name: wrapped
description: Turns a year of numbers from many sources, such as GitHub, product analytics, a CRM or a support inbox, into a Wrapped, a story of bold full-screen slides with one number each, and publishes it to Drop as a link. Use when someone asks for a Wrapped, a year in review, or a recap of a team's, product's or person's year.
license: MIT
---

# Wrapped

A Wrapped is two files in one folder: `ledger.json`, every number with where it came from, and `wrapped.json`, the brand and the slides that tell the story with them. This skill's template draws them as a story that fills the window: 9:16 slides on a phone and landscape ones on a desktop, brutalist type, the brand's colours as full-bleed fields, thick arcs, count-ups, one block of each slide flying into the next while the new slide opens from it, a progress bar, and a summary that downloads as a 1080x1920 share card. The reader moves the story: a tap on either side or a swipe on a phone, the arrow keys, the wheel or trackpad and the prev/next buttons on a desktop. Nothing advances on its own. You decide **what the story says**; the template owns **how it looks**. You write no HTML, CSS or page script.

The **ledger** is the single source of truth. Slide copy holds no digits: every number reaches the page through a `{{id}}` placeholder, so each one on screen traces back to a source, a method and a date, and the build rejects a digit that doesn't.

When the reader wants to dig into the data rather than be told its story, use the `data-explorer` skill instead.

Read [references/ledger.md](references/ledger.md) before step 2 and [references/deck.md](references/deck.md) before step 4.

## Steps

1. **Scope.** From the request, settle four things: who the Wrapped is _for_ (the team itself, customers, the public), its _subject_ (a team, a product, a person), the _window_ (a calendar year, or a year to date that ends today), and the _sources_ you can reach. Look for sources before you ask about them: Executor apps, CLIs such as `gh`, database access, exports in the folder. The audience decides what's private: an awards podium and internal numbers suit a team's own Wrapped, not a public one.
   Done when you can name the audience, the window, and every source you'll read.

2. **Moments.** For each source, list the candidate _moments_ a reader would smile at or be proud of: a total, a record, a top five, a busiest month, a word they kept using, a first, a person who did the most of something. Aim for twice as many as you'll use. Then pick 8 to 12 that together tell a year: start broad, go specific, end on who they became. Each moment says something no other slide says: the same number twice, or two angles on one fact, is one slide.
   Data that belongs to one person, such as their own meeting recorder, calendar or tool usage, is theirs, not the team's: leave it out of a team Wrapped even when you can read it. Awards go to the people the user names, and only for a first place: no runner-up, no low rank, no thin number.
   Done when every picked moment names its source and the query that reads it.

3. **Ledger.** Write one prep script per source (`scripts/github.mjs`, `scripts/analytics.sql`, …) next to the Wrapped. Each reads its source and writes its stats; a last step merges them into `ledger.json`, so a rerun on fresh data rebuilds every number. Follow [references/ledger.md](references/ledger.md) for each stat's fields, `exact` against `rough`, exclusions, partial periods and privacy. Read each headline number a second way (another endpoint, a count by hand on a sample) before you trust it.
   Done when the scripts run from scratch, every picked moment has a stat, and each headline number agrees with its second read.

4. **Deck.** Write `wrapped.json`: the `brand` and the `slides`, using the layouts in [references/deck.md](references/deck.md). Find the brand's design file first (a `design.md`, a brand guide, a design kit) and take the colours, fonts, case and logos from it, naming it in `brand.design`. Open on a `cover`, close on a `summary`, and give each slide one idea. Write in second person ("You merged…") when the reader is the subject, a team or a person reading their own year, and name the subject ("Nuxt shipped…") when the public reads about it. A slide is one title, one number and one short line, about 15 words in all. The copy sets the number up and never repeats it: a title that says "{{code.commits}} commits" above the same count is an echo, and the build rejects it. Keep `kicker` and `moment` for the few slides that need them, about a third each.
   Never name the person who builds the Wrapped, or the account's owner, in a team's Wrapped unless they ask to be in it: credit their work to a team or an area ("the frontend team"). List their names and handles in `brand.private`, and the build fails if one reaches the page. Nothing on a slide changes after it arrives, so the reader reads at their own pace. Neighbouring slides take different themes and layouts. A name with digits in it, such as "Nuxt 4", goes in `brand.terms` so copy may say it.
   Done when every slide's numbers come from placeholders and the slides read as a story in order.

5. **Copy.** Hand every string of the deck to a fresh writer, a subagent if you have one, with the audience, the ledger's labels and [references/deck.md](references/deck.md#copy), and take its rewrite for every slide, not only the ones that read badly.
   Done when every kicker, title, body, moment and source is the writer's version or a deliberate choice over it.

6. **Build and look.** Build the page and run the check as [Build it](#build-it) says, fixing every error and warning: each names the field and the fix. Then open **every** screenshot in `shots/390x844`, the contact sheet `shots/contact-390.png`, the landscape shots in `shots/1200x676` and `shots/1440x900`, the share card `shots/share.png`, and look as the reader will on both shapes: a title that wraps badly, a number too small to land, a list cut short, a slide that says nothing, two slides that say the same thing. Open `shots/contact-cuts.png`, one frame of each move mid-flight, and point at the block that carries each one; where none does, set the slide's `lead`. Then open the page and step back through the whole deck once. Change the deck or the ledger's `display`, not the template.
   Done when the check prints `GREEN` on the last build, you have opened every screenshot of it, and every cut has a lead you can point at.

7. **Publish** `wrapped.html` to Drop as `html`, following the `vitehub-drop` skill, with `review` as its lifetime and an explicit share: `team` for an internal Wrapped, `public` only when the user asks for it. Before uploading, use `list_folders` to verify the chosen folder's effective `share` (including ancestors); at the top level, omit `folder` and verify you're publishing to the intended team's Drop. Before publishing a new version at the same link, use `read_drop` to verify that drop's effective `share` and that it still belongs to the intended team, then publish with `previous` and leave out `share` and `folder`: a new version keeps the drop's access, and a `share` you pass replaces it. A drop's requested share cannot narrow a folder's inherited access. Never upload an internal Wrapped to a `public` or `public_comment` destination. If you can't verify that access is no wider than intended, stop before uploading; don't publish and then change sharing. The page carries only display data for the stats the deck uses; the prep scripts and full ledger stay local. A rebuild on fresh data becomes the next version at the same link. A link preview reads the title and tagline, so put any caveat the share card needs there ("private work counted"), and to post the Wrapped, attach `shots/share.png` beside the link. Hand back the link, who can open it, and three lines: the story in a sentence, the number that surprised you most, and anything a source couldn't answer.

## Build it

The page is [assets/page.html](assets/page.html) with the ledger, the deck, [assets/fonts.css](assets/fonts.css), [assets/style.css](assets/style.css) and [assets/wrapped.js](assets/wrapped.js) in its slots. It makes no network requests, so it opens from disk or any static host. Fill it the first way your environment allows:

1. **With Node**, run the build, where `<skill>` is this skill's folder and `<dir>` the Wrapped's, both absolute. It needs no packages; it checks both files, names each fix, and writes `<dir>/wrapped.html`:

   ```sh
   node <skill>/scripts/build.mjs <dir>
   ```

   When the skill isn't on disk, unpack it first: `mkdir -p /tmp/wrapped-skill && curl -sL https://drop.vitehub.dev/.well-known/agent-skills/wrapped.tar.gz | tar xz -C /tmp/wrapped-skill`.

   The check opens the page in Chromium at phone and desktop sizes, and fails on overflow, clipped, overlapping or low-contrast text, text smaller than 11px (20px in a list row), a landscape slide whose text layout uses less than 85% of its width, text under the band Drop's toolbar covers, a slide that changes after it settles, a move whose block doesn't start from the slide it leaves or leaves anything behind, a name from `brand.private` or a home folder such as `/home/…` anywhere in the page, a number that differs from the ledger, a slide that advances on its own, keys, wheel, taps or buttons that don't move one slide each way, broken reduced-motion behaviour, or a blank share card. It loads Playwright from the folder you run it in, so set that folder up once and run it from there:

   ```sh
   mkdir -p /tmp/wrapped-check && cd /tmp/wrapped-check && npm init -y && npm i playwright && npx playwright install chromium
   node <skill>/scripts/check.mjs <dir>
   ```

2. **Without Node**, such as in a chat app's sandbox, fill [assets/page.html](assets/page.html) yourself, with any language. Inside `<style id="wrapped-style">` goes `fonts.css`, then `style.css`, then the brand's colours as `:root{--c-primary:…;--c-deep:…;--c-soft:…;--on-primary:…;--on-deep:…;--on-soft:…}`, where each `--on-*` is the ink that reads on that colour (`#FFFFFF` or `#111111`). With a brand ink, add `--c-ink` and `--c-black` set to it; with `fonts.weight`, `--w-display`; with `case` `written`, `--case:none` and `data-case="written"` on `<html>`. Brand fonts go in as `@font-face` rules named `Wrapped Display` and `Wrapped Text`, replacing those in `fonts.css`. Inside `<script id="wrapped-data">` goes `{"ledger": …, "deck": <the slides>, "brand": <the brand>, "logos": {"logo": "<svg…>", "mark": "<svg…>"}}`, with every `<` written as `\u003c`. Include only the referenced stats and only `value`, `display`, and `label` from each; keep provenance and notes in the working ledger. Inside `<script id="wrapped-app">` goes `wrapped.js`. Replace each `<!--@LOGO-->` with the logo SVG or the brand name in `<b>`, and each `<!--@YEAR-->` with the year. Replace the `wrapped-missing` paragraph with a `<noscript><p>…</p></noscript>` containing the HTML-escaped title and optional tagline so Drop's link preview shows the deck description, not the setup message. When a file of this skill isn't on disk, read it as `skill://wrapped/assets/wrapped.js` (or the other names) from Drop's MCP server, or at `https://drop.vitehub.dev/.well-known/skills/wrapped/assets/`. Nothing checks the page on this path, so look at it in your host's preview before you publish it.
