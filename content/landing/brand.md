---
version: alpha
name: Drop brand
description: plain, sure and grayscale, like a well-made dev tool, with one warm amber highlight taken from the Drop mark
colors:
  primary: "#0A0A0A"
  main-action: "#0A0A0A"
  on-main-action: "#FAFAFA"
  ink: "#0A0A0A"
  muted: "#737373"
  background: "#FFFFFF"
  surface: "#FAFAFA"
  line: "#E5E5E5"
  accent: "#FEEDA9"
  mark: "#EF9645"
  tool: "#0A72DA"
  dark: "#0A0A0A"
  on-dark: "#FAFAFA"
  on-dark-muted: "#A3A3A3"
typography:
  display:
    fontFamily: Geist
    fontSize: 60px
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -0.045em
  h2:
    fontFamily: Geist
    fontSize: 30px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: -0.025em
  h3:
    fontFamily: Geist
    fontSize: 18px
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: -0.025em
  lede:
    fontFamily: Geist
    fontSize: 18px
    fontWeight: 400
    lineHeight: 1.6
  body:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.43
  code:
    fontFamily: Geist Mono
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.6
rounded:
  sm: 6px
  md: 8px
  lg: 10px
  xl: 14px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 48px
  section: 96px
components:
  button-main:
    backgroundColor: "{colors.main-action}"
    textColor: "{colors.on-main-action}"
    rounded: "{rounded.md}"
    typography: "{typography.label}"
    height: 40px
    padding: 0 16px
  button-secondary:
    backgroundColor: "{colors.background}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    typography: "{typography.label}"
  card:
    backgroundColor: "{colors.background}"
    rounded: "{rounded.xl}"
  badge:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-main-action}"
    rounded: "{rounded.full}"
  highlight:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
  dark-band:
    backgroundColor: "{colors.dark}"
    textColor: "{colors.on-dark}"
  caption-on-dark:
    backgroundColor: "{colors.dark}"
    textColor: "{colors.on-dark-muted}"
  code-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.code}"
    rounded: "{rounded.md}"
  muted-text:
    backgroundColor: "{colors.background}"
    textColor: "{colors.muted}"
  mark:
    backgroundColor: "{colors.mark}"
  tool-area:
    backgroundColor: "{colors.tool}"
    textColor: "{colors.on-main-action}"
---

# Drop brand

Source: the repo (`shared/theme.css`, `shared/ui.css`, `shared/ui-config.ts`, `app/pages/index.vue`, `public/logo-light.svg`), the live site https://drop.vitehub.dev read with dembrandt (`content/landing/brand/extract/`), and pixels sampled from a screenshot of its hero. The style already exists and stays: this file writes it down. Confirmed on the hero of `content/landing/pages/homepage/wireframe.html`, rendered in `content/landing/brand/hero.html`.

## Overview

Drop talks to engineers who run coding agents, and through them to the designers, product owners and support leads who review the work. The feel is a plain, sure dev tool: white page, near-black type, hairlines instead of shadows, and the real product on show. It speaks engineer to engineer, so nothing on the page decorates for its own sake. The one warm thing is amber from the Drop mark, used to point at the exact spot, the way a comment does. When no token applies, choose the plainer option and show the product.

## Colors

- **primary / main-action / ink / dark `#0A0A0A`**: headlines, body text, the main button, the dark bands. Near-black, never pure black.
- **on-main-action / on-dark `#FAFAFA`**: text on the main button and on dark bands.
- **muted `#737373`**: subheads under small text, captions, the line next to the button. Never for the hero subhead, which stays ink.
- **on-dark-muted `#A3A3A3`**: captions on dark bands.
- **background `#FFFFFF`**: the page, with the faint grain of `--surface-grain` (3.5% noise) painted into it.
- **surface `#FAFAFA`**: code chips, alternating section bands, window chrome.
- **line `#E5E5E5`**: every border and divider, 1px.
- **accent `#FEEDA9`**: the amber highlight behind one word of a headline, or behind the exact spot a comment points at. Background only; never amber text, never an amber button.
- **mark `#EF9645`** (with `#FFDC5D`): the two colors of the Drop mark. Only in the mark itself.
- **tool `#0A72DA`**: the blue of drawn areas and the tool that is on, only inside product shots.

Hard rules: grayscale first. Amber appears at most once per screen outside product shots. Status colors (red, green) appear only inside product shots.

## Typography

Geist for everything, Geist Mono for commands, URLs and code. Geist is the app's own font (`shared/ui.css`), and it's on Google Fonts. No serif accents and no mono eyebrows above headlines.

- **display** 60px/600, tracking -0.045em: the hero H1 only, `clamp(2.5rem, 5.5vw, 3.75rem)`, balanced, at most 16ch wide.
- **h2** 30px/600, tracking -0.025em: each section headline.
- **h3** 18px/500: card and feature titles.
- **lede** 18px/400 at 1.6: the hero subhead and section subheads.
- **body** 16px/400: card text, FAQ answers.
- **label** 14px/500: buttons, nav, the line next to the button.
- **code** Geist Mono 13px: the MCP command, URLs, file names.

## Layout

Content sits in a 1152px column (`max-w-6xl`) with 24px gutters (16px on phones). Sections are 96px apart on desktop and 64px on phones. The hero is a split: copy on the left, the product on the right, `minmax(0,1fr) minmax(0,1.1fr)`. Card rows use a 3-column grid with 16–20px gaps, and drop to one column below 880px. Text blocks stay under 65ch.

## Elevation & Depth

Flat. Hairline borders carry the structure. Only product windows and floating panels lift, with the app's layered shadow: `0 0 0 0.5px oklch(0 0 0 / 18%), 0 1px 1px oklch(0 0 0 / 6%), 0 3px 9px oklch(0 0 0 / 6%), 0 6px 18px oklch(0 0 0 / 3%)`. Cards never have a shadow.

## Shapes

Soft, not round. Buttons and inputs 8px, highlights 10px, cards and windows 14px, count badges full circles. No pills except the count badge.

## Components

- **button-main:** near-black, 40px tall, 8px corners, 14px/500 label, an icon on the left when it has one (GitHub mark). One filled button per view.
- **button-secondary:** white with a 1px line border, same size and shape.
- **The line next to the button:** label size, muted, one line under or beside the buttons.
- **Cards:** white, 1px line border, 14px corners, 24px padding, no shadow.
- **Count badge:** a 20px near-black circle with a white number, like Drop's comment pins.
- **Highlight:** amber behind one word, 10px corners, a little padding, as on the live hero's "agent".
- **Code chip:** surface background, line border, Geist Mono, a copy icon on the right.
- **Icons:** MingCute line icons at a 1.75 stroke; brand logos from simple-icons, monochrome.
- **Images:** the real product in browser and terminal windows, never illustrations, stock photos or metaphors. Faded parts of a window are fine to guide the eye.

### Landing page sections

- **Nav:** the logo (mark + "Drop") left, text links and one main button right, a hairline under it.
- **Hero:** split. H1 with one amber-highlighted word and a count badge on it, ink subhead, three checks, main button + secondary link, the line next to the button. On the right, the product: a plan window and a live preview, each with a pinned comment. A faint dot-field shader may sit behind the product, masked to fade out.
- **Trust line:** "Works with" in muted label size, then monochrome logos in one row, 40% opacity grays.
- **Card rows (problem, how it works, promises):** white cards with hairlines on white or on the surface band; the visual sits at the top of each card in a window frame.
- **Features (rows):** alternating split rows, text 5/12, product window 7/12; 72px between rows.
- **Dark band (numbers):** dark background, big numbers in display weight in on-dark, captions in on-dark-muted.
- **Comparison:** a table with hairline rows; the Drop column on the surface band with ink text, the other column muted.
- **Pricing tiers:** two cards; the hosted card has a 2px ink border, the self-hosted card a hairline.
- **FAQ:** a list of rows divided by hairlines in one bordered box, a plus icon on the right.
- **Final CTA:** the dark band again, with the white button.

### CSS starter

```css
:root {
  --ink: #0a0a0a;
  --on-ink: #fafafa;
  --muted: #737373;
  --on-dark-muted: #a3a3a3;
  --background: #ffffff;
  --surface: #fafafa;
  --line: #e5e5e5;
  --accent: #feeda9;
  --mark: #ef9645;
  --mark-light: #ffdc5d;
  --tool: #0a72da;
  --font-sans: "Geist", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "Geist Mono", ui-monospace, SFMono-Regular, monospace;
  --text-display: clamp(2.5rem, 5.5vw, 3.75rem);
  --text-h2: 1.875rem;
  --text-h3: 1.125rem;
  --text-lede: 1.125rem;
  --text-body: 1rem;
  --text-label: 0.875rem;
  --text-code: 0.8125rem;
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 10px;
  --radius-xl: 14px;
  --space-section: 96px;
  --shadow-window: 0 0 0 0.5px oklch(0 0 0 / 18%), 0 1px 1px oklch(0 0 0 / 6%), 0 3px 9px oklch(0 0 0 / 6%), 0 6px 18px oklch(0 0 0 / 3%);
  --surface-grain: url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.035'/%3E%3C/svg%3E");
}
body {
  margin: 0;
  font-family: var(--font-sans);
  color: var(--ink);
  background: var(--background) var(--surface-grain);
  background-size: 256px 256px;
  -webkit-font-smoothing: antialiased;
}
```

## Do's and Don'ts

- Do show the real product, in windows, at a size where its text reads.
- Do keep amber for one word or one spot per screen.
- Do use literal headlines that name the job; the copy carries the page.
- Do keep one filled button per view.
- Don't use gradients, glassmorphism, glows or colored backgrounds outside the dark band.
- Don't use metaphors, illustrations or stock photos.
- Don't add serif accents or mono eyebrows above headlines (the founder rejected both).
- Don't add scroll-triggered fade-ups; a short loop in the hero product shot is the only motion.
- Don't put amber text on white (it fails contrast) or muted text on the dark band (use on-dark-muted).
- Don't use ⋯ menus or extra chrome in product shots.

### Prompt for any agent

> Design in Drop's brand: a plain, sure dev-tool page for engineers who run coding agents. White background with a faint grain, near-black text (#0A0A0A), hairline borders (#E5E5E5), no shadows except on product windows. Geist for all text (H1 60px/600 at -0.045em, H2 30px/600), Geist Mono for commands and URLs. Buttons are near-black with 8px corners, one filled button per view; cards are white with 14px corners and a hairline. The only warm color is the amber highlight #FEEDA9 behind one word or one spot per screen, with a small near-black count badge, like a comment pin. Show the real product in browser and terminal windows instead of illustrations, keep headlines literal, and never use gradients, serif accents or mono eyebrows.
