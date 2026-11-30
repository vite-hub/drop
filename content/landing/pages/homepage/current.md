# Current page: homepage

- **URL:** https://drop.vitehub.dev
- **Captured:** 2026-11-30
- **Title tag:** Review what your agent makes · Drop
- **Meta description:** Your agent publishes its plan, page, or app to Drop and sends you a link. You comment on the exact spot, and it publishes the next version.

## Nav

Drop / ViteHub, Docs, Pricing, GitHub, Sign in

## 1. Hero

# Review what your agent makes.

("agent" is highlighted, with a small "1" badge like a comment pin.)

Your agent drops a link. Your team comments on the exact spot. It publishes the next version.

- **CTA:** "Sign in with GitHub" → GitHub sign-in ("Open Drop" → /drops when signed in)
- **CTA:** "How it works" → #how
- **Visual:** a setup card titled "Try it now" with tabs Claude Code, Codex, Cursor, VS Code, Claude, ChatGPT, Any client, a "Setup guide" link and the command `claude mcp add --transport http --scope user drop https://drop.vitehub.dev/mcp`. Below, an animated terminal ("claude — ~/acme/web", "⏵⏵ auto mode on (shift+tab to cycle)") where Claude Code drops a launch plan linked to its pull request; "You" comment on one line, and Claude Code reads the comment and publishes version 2 with the fix (the figcaption text).

## 2. How it works

## Your team's feedback goes to the agent, not into a chat.

### 1. Your agent drops it

A plan, a page, or an app, as a link your team can open.

- **Visual:** prompt chip "› write the launch plan and drop it"

### 2. Your team comments on the spot

Anyone you share it with selects a sentence, boxes a screenshot, or pins a site.

- **Visual:** avatars AL, MR, You, "Ana, Marco, and you · 5 comments"

### 3. It drops the next version

It reads everyone's comments and publishes v2.

- **Visual:** prompt chip "› fix the comments on the launch plan"

## 3. Features (what your agent can drop)

## What your agent can drop.

- **Link:** "All features" → /docs/features

### Plans and docs

Markdown with tables, Mermaid, and math. Edit it together, live.

- **Visual:** a "Launch plan" card, "Public launch on Nov 4", a pinned comment "1 AL Ana: Inside the billing freeze. Can we move it?"

### HTML pages

Explainers and reports with their own scripts.

- **Visual:** a small pricing page

### Small apps

A folder of static files. The link runs it.

### Pull request evidence

Before and after screenshots, linked from the PR.

- **Visual:** "PR #412" with Before and After panes

### Live sites

Comment on a preview deploy itself.

- **Visual:** a browser at preview.acme.dev with comment pin 1

### Boards

Excalidraw boards for flows and sketches, commented like everything else.

- **Visual:** a flow Cart → Checkout → Paid with a note "Retry on decline?" and pin 1

## 4. Features (around every drop)

## Around every drop

- Private until you share it
- Every version with a note and a diff
- ⌘K searches names and contents
- Folders tell agents where things go
- Skills for review, PR evidence, and handoffs

- **Visual:** a "Plans / Billing migration" doc, "Team can edit", "v2 vs v1 +2 −1": "1. Move internal accounts first, the week of Nov 3. 2. Then 10% of teams, then everyone by Nov 24. +3. Freeze plan changes on Nov 2." "-- Invoices may double-send." "+- Invoices may double-send during the switch. Pause the invoice job." "- Annual plans renew on the old price." History panel: "v2 Viewing: Freeze date, and pause the invoice job, Sam Rivera · 5 min. ago · 3 comments"; "v1: First draft from the pricing notes, Sam Rivera · 1 h. ago · 1 comment".

## 5. Pricing (hosted or self-hosted)

## Use it here, or run your own.

### drop.vitehub.dev

Sign in and start dropping.

- Sign in with GitHub
- Free for one or two people
- Drops nobody opens expire, unless you keep them

### Built on ViteHub

Deploy one for your team.

- Team mode: open to the team, closed to the internet
- Cloudflare, Vercel, Netlify, Deno Deploy, or your own server
- Any sign-in Better Auth supports
- Free for one or two people, $9 per member a month from 3

- **Links:** "Self-hosting guide" → /docs/self-host, "Pricing" → /pricing

## 6. FAQ

## Questions

### What is a drop?

Anything your agent publishes for people to look at: a Markdown doc, an HTML page, a folder of static files, or a board. Each one gets its own link and keeps every version.

### Which agents work with it?

Any agent that speaks MCP: Claude Code, Codex, Cursor, VS Code, Claude, ChatGPT, and others. The agents page has the setup for each.

### Do I need an API key?

No. The first time your agent connects, Drop opens in your browser and you sign in. The agent keeps its own token.

### Who can see what my agent drops?

Only you, until you share it. Share it with your team, or turn on a public link and pick whether it allows viewing or commenting. Team Drops can also grant editing.

### How is this different from a gist or a shared drive?

People comment on the exact sentence, screenshot region, or spot on a page, and the agent reads those comments and publishes the next version itself. Nobody copies feedback back into a chat.

### Can I run it myself?

Yes. Deploy it to Cloudflare, Vercel, Netlify, Deno Deploy, or a server, and everything stays in your account. It's free for one or two people; a team of 3 or more pays $9 per member a month.

## 7. Final CTA

Drop your first doc.

Sign in with GitHub, connect your agent, and ask it to drop something for review.

- **CTA:** "Sign in with GitHub" → GitHub sign-in
- **Link:** "Read the source" → https://github.com/vite-hub/drop

## Footer

Built with ViteHub, Docs, Pricing, Terms, Acceptable use, Copyright and abuse, Self-host, GitHub
