# Prototype: homepage

**Status: draft**

Based on: `positioning.md`, `pages/homepage/brief.md`, `product.md`, `features.md`, `story.md`, `research/icp.md`, `seo-brief.md`, `proof/proof.md`, `competitors.md`, `pages/homepage/openings/story.md`. Missing: approved customer quotes (both candidates in `proof.md` are marked ask first), product screenshots and demo recording, the founder's own sentence on why he built Drop, and a public sample drop for a transitional CTA.

- **Title tag:** Drop: Review plans and previews with your agent and team
- **Meta description:** Your agent drops a plan, prototype or live preview at one link. You and your team comment on the exact spot, and the agent publishes the next version.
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
  - Anyone with the link comments, no account (`features.md`: Sharing)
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
**Subhead:** "Your agent drops a plan, prototype or live preview at one link. You mark a line, a teammate marks a button, and the agent reads both and publishes the next version."
**Checklist:**
- ✓ Markdown plans, interactive HTML, static apps and live preview sites
- ✓ Anyone with the link comments, no account or extension required
- ✓ One link stays at the latest version while open comments carry over

**CTA Primary:** `Connect your agent` → #connect
**Next to the button:** "Opens setup tabs with a one-line command for Claude Code, Codex, ChatGPT or any MCP client. Free on drop.vitehub.dev, no card."
**CTA Secondary:** `Sign in with GitHub` → /login

> **Visual:** Pinned plan comment beside boxed comment on live preview
<!-- TODO: needs demo recording or screenshot of one agent reading a doc comment and a live preview box comment and publishing both fixes (proof.md C1) -->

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

**Headline:** "Drop puts the work at one link, and sends every comment straight back to your agent."
**Subhead:** "Whether you're marking up a Markdown plan alone or sending a live preview to your product owner, the versions, the pins and the agent's replies all stay in one place."

> **Visual:** Drop workspace showing pinned plan and boxed live preview
<!-- TODO: needs wide screenshot or 20-30 s demo recording of a doc comment and a live site comment answered by the same agent (proof.md C1) -->

---

## 6. How it works
<!-- Layout: cards -->

**Headline:** "How a drop turns into the next version"

### Connect your agent
**Body:** "Paste the MCP URL into your agent, or install the Claude Code or Codex plugin. It signs you in through your browser with no API key to paste."

> **Visual:** Agent setup tabs with one-line MCP command
<!-- TODO: needs screenshot of the in-place agent setup tabs -->

### Drop a plan, prototype or live preview
**Body:** "Ask your agent to drop a Markdown doc, an interactive HTML page, a static app or a board, or point a site review at your preview deploys. Everything opens at one link."

> **Visual:** Agent publishing doc and preview link over MCP
<!-- TODO: needs screenshot of an agent publishing a drop and returning its link -->

### Mark the spot and get the next version
**Body:** "Select a sentence, draw on an image or drag a box on the running preview. Share the link when you want teammates' eyes on it. Your agent reads the open threads, replies, resolves what it fixed and publishes the next version at the same link."

> **Visual:** Pinned comment answered with agent reply and v2
<!-- TODO: needs screenshot of an agent replying "Done in v3" and resolving a comment thread on a doc (proof.md C1, C5) -->

---

## 7. Promise strip
<!-- Layout: cards -->

**Headline:** "No setup for reviewers. No lock-in for teams."

### Anyone with the link comments, no account
### Every open comment goes to your agent
### Plans, apps and live previews in one place
### Free hosted, or run your own Drop

---

## 8. Features
<!-- Layout: rows -->

**Headline:** "Built for plans, prototypes and live previews"

### Comments on the exact spot
**Body:** "Select a sentence in a doc, click a point on an image, drag a box over part of a page or draw with 'Marker'. Each pin stays attached to what it points at with its own reply thread, and reviewers can suggest edits directly on Markdown docs."

> **Visual:** Doc with highlighted passage and pinned comment thread
<!-- TODO: needs screenshot of a doc with a highlighted sentence and pinned comment thread (proof.md C1, C5) -->

### The agent reads your feedback
**Body:** "Your agent fetches every open thread over MCP, replies, accepts suggested edits and publishes the next version at the same link. Every version gets a number, a note and a 'History' diff against the one before while open comments carry over. If an agent isn't connected yet, 'Copy feedback for your agent' copies every open comment as Markdown."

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
**Body:** "Upload a folder of static files or a built dist archive and run it full screen on its own origin, up to 1,000 files and 25 MiB, or 300 files and 10 MiB on Free. Slidev decks open with presenter view, and the Prototypes skill puts live UI versions side by side on one canvas so people can compare and pick. Drop also holds images, PDFs, videos, spreadsheets and Excalidraw boards."

> **Visual:** Side-by-side live UI prototypes on one canvas
<!-- TODO: needs screenshot of live UI prototype variants side by side on one canvas -->

### Sharing
**Body:** "Pick from five choices: 'Only me', 'Team', 'Team can edit', 'Public link' and 'Public link where anyone comments'. Guests comment without an account, teammates edit Markdown drafts together with live cursors and presence, and folder descriptions tell your agents where each new drop belongs."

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
**With Drop:** "Both in one place: Markdown docs, HTML apps and live preview site reviews"
**Without:** "One tool for agent docs, a separate toolbar for previews, or terminal chat only"

**Row:** "Getting feedback to your agent"
**With Drop:** "Agent reads open pins over MCP, replies and publishes the next version"
**Without:** "Screenshot each comment and paste it into chat one by one"

**Row:** "Reviewers outside the terminal"
**With Drop:** "Anyone with a public comment link leaves pins with no account or extension"
**Without:** "Sign up for a vendor account, install an extension or trade HTML files"

**Row:** "Diagrams, math and versions"
**With Drop:** "Mermaid, math, charts and interactive HTML render as built, with version diffs"
**Without:** "Diagrams and LaTeX break on paste, and copies drift out of sync"

**Row:** "Hosting and control"
**With Drop:** "Free on drop.vitehub.dev, or self-host in your own account closed to the internet"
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
**CTA Secondary:** `Sign in with GitHub` → /login

### Self-hosted
**Price:** "Free for 1 or 2 people, then $9 per member a month from 3 members"
**Body:** "For teams that outgrow the free hosted limits or want Drop inside their own account, closed to the internet. Licenses are bought by email."
- Deploy to Cloudflare, Vercel, Netlify, Deno Deploy or your own server
- Team mode closed to the internet, with any sign-in Better Auth supports
- Shared team folders, and static apps up to 1,000 files and 25 MiB
- Source-available under BUSL

---

## 14. FAQ
<!-- Layout: accordion -->

**Headline:** "Common questions"

### Do reviewers need an account or an extension to comment?
No. Set a drop to 'Public link where anyone comments' and guests pin comments in the browser with no sign-up. For live preview sites, a script in preview builds or a bookmarklet loads the review bar without an extension, and the Chrome and Firefox extension is optional.

### Which coding agents work with Drop?
Any MCP client works, including Claude Code, Codex, Cursor, VS Code, Claude, ChatGPT and Microsoft 365 Copilot. Paste one MCP URL and sign in through your browser with no API key, or install the Claude Code or Codex plugin. For an agent that isn't connected, 'Copy feedback for your agent' copies every open comment as Markdown.

### Can Drop host a full-stack app with a backend or database?
No. Drop hosts static apps and sandboxed HTML pages, not server code, API routes or databases. To review a running full-stack app, point a site review at your preview deploys on Vercel, Netlify, Cloudflare or any host.

### What happens to old drops? Will my work be deleted?
Drops nobody opens expire after 14 or 30 days, and expired drops wait 15 days in the Trash. You can set a drop to never expire, up to 10 kept forever at once on the free hosted plan, or self-host Drop and keep everything in your own account.

### Can my team edit a doc together, or only leave comments?
Both on Markdown docs, comments only on HTML pages and apps. Everyone with edit access works in the same Markdown draft with live cursors, and pressing 'Publish' creates the next version.

### Does Drop have formal sign-off or approval states?
Not today. Drop tracks open and resolved comment threads and version history, and a resolved thread is not a formal approval button. If you need formal sign-off states, Drop doesn't cover that yet.

### Why not write plans to Markdown files in our repository?
That works when only engineers read them. Drop gives teammates who never open an editor one link with rendered diagrams, interactive previews, pinned comments and version diffs, while your agent reads every note back over MCP.

---

## 15. Final CTA
<!-- Layout: banner -->

**Headline:** "Connect your agent before the next review round."
**Subhead:** "Drop the next plan, prototype or live preview at one link. You and your team comment on the exact spot, and your agent picks up every thread."

**CTA Primary:** `Connect your agent` → #connect
**Next to the button:** "Opens one-line setup tabs for Claude Code, Codex, ChatGPT or any MCP client. Free on drop.vitehub.dev, no card."
**CTA Secondary:** `Sign in with GitHub` → /login

> **Visual:** Updated doc and preview with every comment resolved
<!-- TODO: needs demo screenshot of resolved comment threads on an updated drop -->

---

## 16. Footer

**Body:** "Drop · Sign in with GitHub · Docs · Self-hosting · Pricing · GitHub · Terms · Privacy"
