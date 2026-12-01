# Prototype: homepage

**Status: draft**

Based on: `positioning.md`, `pages/homepage/brief.md`, `product.md`, `features.md`, `story.md`, `research/icp.md`, `seo-brief.md`, `proof/proof.md`, `competitors.md`, `pages/homepage/openings/story.md`. Missing: approved customer quotes (both candidates in `proof.md` are marked ask first), product screenshots and demo recording, the founder's own sentence on why he built Drop, and a public sample drop for a transitional CTA.

- **Title tag:** Drop: Review plans and previews with your agent and team
- **Meta description:** Review plans, prototypes and live previews in Drop. Comment on the exact spot and let your agent read the feedback without pasting it into chat.
- **URL:** /

## Page strategy

- **For:** engineers who run coding agents; the team that reviews their work is the payoff
- **Want:** ship what their agents make with the right people's eyes on it, without becoming the person who copies feedback between their team and their agents
- **Main action:** connect your agent (button: `Connect your agent`)
- **Visitors know:** problem-aware
- **Primary keyword:** none
- **Lead:** story-led

## Page plan

- **Hero headline:** "Stop pasting comments into your agent." Picked by the founder on 2026-12-01. Chosen over the team-payoff and core-promise angles because visitors are problem-aware engineers arriving from the launch film and social posts. It speaks to one engineer first, names the copy-paste pain immediately, works aloud as a six-word film end card, and covers both solo and team comments across Markdown plans and live UI.
- **Pains → where the page answers them:**
  - Copying preview and review comments into chat one by one (the team loop, on UI) → Solution, How it works step 3
  - Long plans are hard to read and review in terminal chat (the agent loop, on Markdown) → Solution, How it works step 2
- **Promises:** carried by the hero checklist and the trust line
- **Left out:** Showcase, Testimonials, Promise strip, Features, Numbers and Comparison.
  - Showcase: `proof.md` has no real output screenshots or approved customer examples yet. Add once demo drops or approved team examples exist.
  - Testimonials: no quote has permission yet. Add the section once `proof.md` has 2 real quotes; both asks are TODOs under the Final CTA.
  - Promise strip, Features, Numbers and Comparison: cut for length on 2026-12-01, after the founder's review asked for a "way shorter" page. The hero checklist and the trust line carry the promises and the numbers. Also cut: two of the four Problem cards (feedback loses its spot, final-final.html) and three FAQ entries (old drops, team editing, sign-off). Their copy is in commit 839bc301.
- **Added:** none

## 1. Nav

**Body:** "Drop · How it works · Pricing · FAQ"
**CTA Primary:** `Connect your agent` → #connect

---

## 2. Hero
<!-- Layout: split -->

**Headline:** "Stop pasting comments into your agent."
**Subhead:** "Mark a line in a plan or box a button on a live preview. Each has its own Drop review link, and your agent reads the feedback without you pasting it into chat."
**Checklist:**
- ✓ Markdown plans, interactive HTML, static apps and live preview sites
- ✓ Choose 'Public, anyone comments' for feedback without an account or extension
- ✓ Docs keep their link, version history and open threads

**CTA Primary:** `Connect your agent` → #connect
**Next to the button:** "Opens setup tabs with a one-line command for Claude Code, Codex, ChatGPT or any MCP client. Free on drop.vitehub.dev, no card."
**CTA Secondary:** `Sign in with GitHub` → /signin

> **Visual:** Pinned plan comment beside boxed comment on live preview
<!-- TODO: record one agent reading the plan and the site review with a separate read_drop call for each link, then publishing a doc revision and deploying the site fix through its host (proof.md C1) -->

---

## 3. Trust line
<!-- Layout: strip -->

**Body:** "Works with Claude Code, Codex, Cursor, VS Code, Claude, ChatGPT, Microsoft 365 Copilot and any MCP client. 95% of drops on drop.vitehub.dev come from an agent, with 900+ comments as of November 2026."

<!-- TODO: ask first before adding team Drop stats from proof.md (2,000+ drops, 25 published by colleagues in design, support and product, 2 to 4 signed-in viewers per drop) -->

---

## 4. Problem
<!-- Layout: cards -->

**Headline:** "Feedback lives everywhere except where your agent can read it."
**Subhead:** "Notes land in chat threads, screenshots and email replies. You end up carrying every round back to your agent by hand."

### Copy each comment one by one
**Body:** "A product owner or designer marks up a preview build, and every note sits outside your agent's reach. When it's time to make the changes, you screenshot each comment and paste it back into chat one by one."

> **Visual:** Engineer copying preview notes into terminal chat

### Two screens of plan in a terminal
**Body:** "Plan mode dumps a wall of text into terminal chat with two options: approve the whole thing, or ask for a small change and guess what moved. Run several agents at once and you catch yourself skimming just to keep up."

> **Visual:** Wall of plan text scrolling inside terminal

---

## 5. Solution
<!-- Layout: statement -->

**Headline:** "Review plans and live previews in Drop. Let your agent read the feedback."
**Subhead:** "Give the Markdown plan and the live preview their own review links. The same agent can read and reply to both sets of threads."

> **Visual:** Drop workspace showing pinned plan and boxed live preview
<!-- TODO: show separate plan and site review links (optionally linked under Related), with one read_drop call per link and replies on both (proof.md C1) -->

---

## 6. How it works
<!-- Layout: cards -->

**Headline:** "From the first review to the fix"

### Connect your agent
**Body:** "Paste the MCP URL into your agent, or install the Claude Code or Codex plugin. It signs you in through your browser with no API key to paste."

> **Visual:** Agent setup tabs with one-line MCP command
<!-- TODO: needs screenshot of the in-place agent setup tabs -->

### Drop a plan, prototype or live preview
**Body:** "Ask your agent to drop a Markdown doc, an interactive HTML page, a static app or a board, or point a site review at your preview deploys. Each drop has its own review link."

> **Visual:** Agent publishing doc and preview link over MCP
<!-- TODO: needs screenshot of an agent publishing a drop and returning its link -->

### Mark the spot and close the loop
**Body:** "Select a sentence, draw on an image or drag a box on the running preview. Choose who can comment before sharing the link. Your agent reads the open threads for each drop. It can publish a new doc version at the same link or deploy a site fix through the site's host, then reply and resolve the threads it fixed in Drop."

> **Visual:** Pinned comment answered with agent reply and v2
<!-- TODO: needs screenshot of an agent replying "Done in v3" and resolving a comment thread on a doc (proof.md C1, C5) -->

---

## 13. Pricing
<!-- Layout: tiers -->

**Headline:** "Free on drop.vitehub.dev. Self-host when your team outgrows it."
**Subhead:** "There is no paid hosted plan at launch and no card required. Use drop.vitehub.dev free within its limits, or run your own Drop."

### Hosted on drop.vitehub.dev
**Price:** "Free"
**Body:** "Connect your agent and share drops with anyone."
- 50 drops and 100 MiB storage
- 1,000 writes a month, up to 10 drops kept forever at once
- Static apps up to 300 files and 10 MiB
- Every MCP client, live site reviews and public comment links

**CTA Primary:** `Connect your agent` → #connect
**Next to the button:** "Free, no card, no trial clock."
**CTA Secondary:** `Sign in with GitHub` → /signin

### Self-hosted
**Price:** "Free for 1 or 2 people, then $9 per member a month from 3 members"
**Body:** "For teams that outgrow the free hosted limits or want to run Drop in their own account. Licenses are bought by email."
- Deploy to Cloudflare, Vercel, Netlify, Deno Deploy or your own server
- Shared team folders, and static apps up to 1,000 files and 25 MiB
- Source-available under BUSL

---

## 14. FAQ
<!-- Layout: accordion -->

**Headline:** "Common questions"

### Do reviewers need an account or an extension to comment?
If public sharing is enabled, choose 'Public, anyone comments' to let guests comment in the browser without signing up. With 'Public link', anyone can view but commenters must sign in. For live preview sites, a script in preview builds or a bookmarklet loads the review bar without an extension, and the Chrome and Firefox extension is optional.

### Which coding agents work with Drop?
Any MCP client works, including Claude Code, Codex, Cursor, VS Code, Claude, ChatGPT and Microsoft 365 Copilot. Paste one MCP URL and sign in through your browser with no API key, or install the Claude Code or Codex plugin. For an agent that isn't connected, 'Copy feedback for your agent' copies every open comment as Markdown.

### Can Drop host a full-stack app with a backend or database?
No. Drop hosts static apps and sandboxed HTML pages, not server code, API routes or databases. To review a running full-stack app, point a site review at your preview deploys on Vercel, Netlify, Cloudflare or any host.

### Why not write plans to Markdown files in our repository?
That works when only engineers read them. A Drop doc gives teammates who never open an editor a rendered plan with diagrams, pinned comments and version diffs. Your agent reads the threads over MCP.

---

## 15. Final CTA
<!-- Layout: banner -->

**Headline:** "Connect your agent before the next review round."
**Subhead:** "Share a review link for your next plan, prototype or live preview. Your agent can read the feedback right where reviewers leave it."

**CTA Primary:** `Connect your agent` → #connect
**Next to the button:** "Opens one-line setup tabs for Claude Code, Codex, ChatGPT or any MCP client. Free on drop.vitehub.dev, no card."
**CTA Secondary:** `Sign in with GitHub` → /signin

> **Visual:** Updated doc and preview with every comment resolved
<!-- TODO: needs demo screenshot of resolved comment threads on an updated drop -->
<!-- TODO: needs the founder's own sentence on why he built Drop -->
<!-- TODO: needs permission and verbatim quote from the support lead on the team Drop (34 comments on a shared glossary, read by 4 signed-in teammates, proof.md Claim C2, marked ask first) -->
<!-- TODO: needs permission and verbatim quote from the writer and friend of the founder (29 versions and 123 comments on one public doc on drop.vitehub.dev, proof.md Claim C7, marked ask first) -->

---

## 16. Footer

**Body:** "Drop · Sign in with GitHub · Docs · Self-hosting · Pricing · GitHub · Terms · Privacy"
