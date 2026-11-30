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

- **Hero headline:** "Stop pasting comments into your agent." Chosen over the team-payoff and core-promise angles because visitors are problem-aware engineers arriving from the launch film and social posts. It speaks to one engineer first, names the copy-paste pain immediately, works aloud as a six-word film end card, and covers both solo and team comments across Markdown plans and live UI.
- **Pains → features:**
  - Copying preview and review comments into chat one by one → Review a live site, The agent reads your feedback
  - Feedback loses context once typed in chat instead of on the spot it points at → Comments on the exact spot
  - Long plans are hard to read and review in terminal chat, and edits hide what changed → Docs, The agent reads your feedback (Versions)
  - Agent output doesn't travel to teammates outside the terminal without emailing HTML files or forcing accounts → Apps, Sharing
- **Promises:**
  - Let guests comment without an account by choosing 'Public, anyone comments' (`features.md`: Sharing)
  - Every open comment goes to your agent (`features.md`: The agent reads your feedback)
  - Plans, apps and live previews in one place (`features.md`: Docs, Apps, Review a live site)
  - Free hosted, or run your own Drop (`product.md`: Offer; `features.md`: Run your own Drop)
- **Left out:** Showcase: `proof.md` has no real output screenshots or approved customer examples yet. Add once demo drops or approved team examples exist.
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

---

## 4. Problem
<!-- Layout: cards -->

**Headline:** "Feedback lives everywhere except where your agent can read it."
**Subhead:** "Notes land in chat threads, screenshots and email replies. You end up carrying every round back to your agent by hand."

### Copy each comment one by one
**Body:** "A product owner or designer marks up a preview build, and every note sits outside your agent's reach. When it's time to make the changes, you screenshot each comment and paste it back into chat one by one."

> **Visual:** Engineer copying preview notes into terminal chat

### Feedback loses its spot in chat
**Body:** "Tell an agent to fix a button or tighten a paragraph in chat, and it guesses which one. Once feedback leaves the exact spot on the page, every round costs extra replies explaining which part you meant."

> **Visual:** Ambiguous chat message beside mis-edited page element

### Two screens of plan in a terminal
**Body:** "Plan mode dumps a wall of text into terminal chat with two options: approve the whole thing, or ask for a small change and guess what moved. Run several agents at once and you catch yourself skimming just to keep up."

> **Visual:** Wall of plan text scrolling inside terminal

### Sending final-final.html back and forth
**Body:** "Plans sit in a repo and prototypes live as local HTML files, so teammates who never open a terminal can't weigh in. Paste a doc somewhere else to get comments and diagrams break, copies drift apart, and anyone asked to sign up closes the tab."

> **Visual:** Chat thread full of versioned HTML attachments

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

## 7. Promise strip
<!-- Layout: cards -->

**Headline:** "Review in the browser. Run Drop on your terms."

### Choose 'Public, anyone comments' for no-account feedback
### Every open comment goes to your agent
### Plans, apps and live previews in one place
### Free hosted, or run your own Drop

---

## 8. Features
<!-- Layout: rows -->

**Headline:** "Built for plans, prototypes and live previews"

### Comments on the exact spot
**Body:** "Select a sentence in a doc, click a point on an image, drag a box over part of a page or draw with 'Marker'. Each pin starts a reply thread, and reviewers can suggest edits directly on Markdown docs. If a revision removes the selected text or a site changes the pinned element, the thread is still available even if the pin isn't."

> **Visual:** Doc with highlighted passage and pinned comment thread
<!-- TODO: needs screenshot of a doc with a highlighted sentence and pinned comment thread (proof.md C1, C5) -->

### The agent reads your feedback
**Body:** "Your agent fetches the open threads for each drop over MCP, replies and resolves them. On docs it can publish a new numbered version at the same link, with a note and a diff in 'History'. Open doc threads carry over. If an agent isn't connected yet, 'Copy feedback for your agent' copies every open comment as Markdown."

> **Visual:** Version history diff with carried-over comment thread
<!-- TODO: needs screenshot of the version history with a comment carried over (proof.md C5) -->

### Review a live site
**Body:** "Point a site review at your preview deploys through a script in preview builds, a bookmarklet, a frame inside Drop or the Chrome and Firefox extension. Reviewers press 'Comment', drag a box, or check sizes and spacing with 'Measure'. Each note lands in Drop with a screenshot for your agent, and the PR evidence skill drops annotated before and after screenshots and comments the link on your GitHub pull request."

> **Visual:** Live preview site with boxed comment and screenshot
<!-- TODO: needs screenshot of a live preview under review with a box comment (proof.md C1) -->

### Docs
**Body:** "Your agent drops plans, reports and explainers as Markdown with tables, Mermaid diagrams, math, charts, tabs, diffs and up to 30 images in one publish, or as HTML pages that run their own scripts in a sandbox. Agents can also place a quiz question or poll inside a doc and read every answer back."

> **Visual:** Rendered Markdown plan with Mermaid diagram and table
<!-- TODO: needs screenshot of a rendered Markdown doc with Mermaid diagram and tables -->

### Apps
**Body:** "Upload a folder of static files or a built dist archive and run it full screen on its own origin, up to 1,000 files and 25 MiB, or 300 files and 10 MiB on Free. Republish an app at the same link; Drop keeps only the latest file set. Slidev decks open with presenter view, and the Prototypes skill puts live UI variants side by side on one canvas so people can compare and pick. Drop also holds images, PDFs, videos, spreadsheets and Excalidraw boards."

> **Visual:** Side-by-side live UI prototypes on one canvas
<!-- TODO: needs screenshot of live UI prototype variants side by side on one canvas -->

### Sharing
**Body:** "Before any folder sharing applies, new personal drops default to 'Only me'. Where public sharing is enabled, 'Public link' lets anyone view, but commenting requires sign-in. Choose 'Public, anyone comments' to let guests comment without an account. 'Team' is available only in a team context, where it is the default. In that context, 'Team can edit' grants edit access to Markdown docs, including those in team-editable folders. Editing together also requires Drop to run on Cloudflare or a VPS."

> **Visual:** Guest commenting on public drop with no login
<!-- TODO: needs screenshot of a guest comment on a public "anyone comments" drop (proof.md C3) -->

**CTA Primary:** `Connect your agent` → #connect
**Next to the button:** "Free on drop.vitehub.dev, no card. Opens one-line setup for your agent."

---

## 10. Numbers
<!-- Layout: stat-row -->

**Headline:** "Used all day by the person who built it"
**Subhead:** "Production counts from drop.vitehub.dev and the builder's own account, measured November 2026."

### 95%
**Body:** "Drops on drop.vitehub.dev published by an agent, 5,538 of 5,813."

### 3,500+
**Body:** "Drops on the builder's account, including PR evidence across 8 repositories."

### ~100 a day
**Body:** "Drops published for the builder in late November 2026."

### 900+
**Body:** "Comments left on drop.vitehub.dev."

<!-- TODO: ask first before adding team Drop stats from proof.md (2,000+ drops, 25 published by colleagues in design, support and product, 2 to 4 signed-in viewers per drop) -->

---

## 11. Comparison
<!-- Layout: table -->

**Headline:** "Drop against patching tools together"

**Row:** "Plans and live previews"
**With Drop:** "One product for Markdown docs, HTML apps and live site reviews, each with its own link"
**Without:** "One tool for agent docs, a separate toolbar for previews, or terminal chat only"

**Row:** "Getting feedback to your agent"
**With Drop:** "Agent reads each review over MCP, replies and resolves threads after the fix"
**Without:** "Screenshot each comment and paste it into chat one by one"

**Row:** "Reviewers outside the terminal"
**With Drop:** "Choose 'Public, anyone comments' to let guests leave pins without an account or extension"
**Without:** "Sign up for a vendor account, install an extension or trade HTML files"

**Row:** "Diagrams, math and versions"
**With Drop:** "Mermaid, math, charts and interactive HTML render as built; docs keep version history and diffs"
**Without:** "Diagrams and LaTeX break on paste, and copies drift out of sync"

**Row:** "Hosting and control"
**With Drop:** "Free on drop.vitehub.dev, or self-host in your own account and set your own access controls"
**Without:** "Hosted-only workspaces with no self-host option, or local-only scripts"

---

## 12. Testimonials
<!-- Layout: cards -->

**Headline:** "What reviewers say"

<!-- TODO: needs permission and verbatim quote from the support lead on the team Drop (34 comments on a shared glossary, read by 4 signed-in teammates, proof.md Claim C2, marked ask first) -->
<!-- TODO: needs permission and verbatim quote from the writer and friend of the founder (29 versions and 123 comments on one public doc on drop.vitehub.dev, proof.md Claim C7, marked ask first) -->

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
- Team sharing by default in team mode, not network isolation. Limit sign-ins with a member allowlist. New public links expire after seven days by default in team mode. Set `DROP_PUBLIC_LINK_DAYS=0` to prevent explicitly setting a public share. Existing public shares keep their original expiry or stay open if they have none. Even new drops can inherit public access from an already-public folder. To revoke public access immediately, remove every active public share on the drop and its ancestor folders.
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

### What happens to old drops? Will my work be deleted?
Drops nobody opens expire after 14 or 30 days, and expired drops wait 15 days in the Trash. You can set a drop to never expire, up to 10 kept forever at once on the free hosted plan, or self-host Drop and keep everything in your own account.

### Can my team edit a doc together, or only leave comments?
If Drop runs on Cloudflare or a VPS, use 'Team can edit' in your team's sharing settings on a Markdown doc or its folder. Teammates with edit access work in the same draft with live cursors, and pressing 'Publish' creates the next doc version. On Vercel, Netlify and Deno Deploy, teammates can comment but can't edit together. Apps and site reviews don't support team editing on any host.

### Does Drop have formal sign-off or approval states?
Not today. Drop tracks open and resolved comment threads and keeps version history for docs. A resolved thread is not formal approval.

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

---

## 16. Footer

**Body:** "Drop · Sign in with GitHub · Docs · Self-hosting · Pricing · GitHub · Terms · Privacy"
