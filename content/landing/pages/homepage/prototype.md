# Prototype: homepage

Based on: `positioning.md`, `pages/homepage/brief.md`, `product.md`, `features.md`, `story.md`, `research/icp.md`, `seo-brief.md`, `proof/proof.md`, `competitors.md`, `pages/homepage/openings/story.md`. Missing: approved customer quotes (both candidates in `proof.md` are marked ask first), product screenshots and demo recording, the founder's own sentence on why he built Drop, and a public sample drop for a transitional CTA.

- **Title tag:** Website feedback tool for coding agents | Drop
- **Meta description:** Share live previews, prototypes and docs as links. Drop is a website feedback tool where your agent reads every comment, and a pin tells it which part you mean.
- **URL:** /

## Page strategy

- **For:** engineers who run coding agents; the team that reviews their work is the payoff
- **Want:** ship what their agents make with the right people's eyes on it, without becoming the person who copies feedback between their team and their agents
- **Main action:** connect your agent (button: `Connect your agent`)
- **Visitors know:** problem-aware
- **Primary keyword:** website feedback tool
- **Lead:** story-led

## Page plan

- **Hero headline:** "Give your agent feedback right on its work." Picked because it explains the shift on first read, works aloud as an eight-word film end card, and fits both solo and team feedback on plans and live UI. The founder questioned the old line "Stop pasting comments into your agent." on 2026-12-01. Other options: "A better way to give your agent feedback." and "Leave feedback your coding agent can read."
- **Pains → features:**
  - Copying preview and review comments into chat one by one → Review a live site, The agent reads your feedback
  - Feedback loses its spot, on a doc or a live preview, so the agent guesses which part you mean → Comments on the exact spot, Review a live site
  - Claude Code, Codex and other chat clients show agent output as a wall of text, and nobody reads long plans any more → Docs (diagrams, charts, sandboxed HTML), PR evidence, Prototypes. The founder doesn't read long plans or long text in drops either (2026-12-01), so the page sells what the agent shows, not what it writes.
  - Sharing a prototype with teammates means local HTML files, screenshots or a deploy → Apps, Prototypes, Sharing
- **Features the founder uses most** (2026-12-01): before/after PR screenshots, HTML previews, the prototype canvas, and shaping Drop with your own skills (`features.md`: PR evidence, Docs, Prototypes, Skills, Folders agents follow). They lead the Features rows after the core comment loop.
- **Promises:**
  - Every open comment goes to your agent (`features.md`: The agent reads your feedback)
  - Before/after PR screenshots and live prototypes from built-in skills (`features.md`: Skills, PR evidence, Prototypes)
  - Plans, apps and live previews in one place (`features.md`: Docs, Apps, Review a live site)
  - Let guests comment without an account by choosing 'Public, anyone comments' (`features.md`: Sharing). Not first: it's a sharing detail, not why people come.
  - Free hosted, or run your own Drop (`product.md`: Offer; `features.md`: Run your own Drop)
- **Left out:** Showcase: `proof.md` has no real output screenshots or approved customer examples yet. Add once demo drops or approved team examples exist.
- **Added:** none

## 1. Nav

**Body:** "Drop · How it works · Pricing · FAQ"
**CTA Primary:** `Connect your agent` → #connect

---

## 2. Hero
<!-- Layout: split -->

**Headline:** "Give your agent feedback right on its work."
**Subhead:** "You and your team pin comments on plans and live previews. Your agent reads them there, so you stop pasting comments into chat."
**Checklist:**
- ✓ Plans, HTML, static apps and live previews
- ✓ No account needed with 'Public, anyone comments'
- ✓ Docs keep one link, versions, open threads

**CTA Primary:** `Connect your agent` → #connect
**Next to the button:** "One-line MCP setup. Free, no card."
**CTA Secondary:** `Sign in with GitHub` → /signin

> **Visual:** Pinned plan comment beside boxed comment on live preview
<!-- TODO: Claude records this in step 11 from a real session, no ask needed: one agent reading the plan and the site review with a separate read_drop call for each link, then publishing a doc revision and deploying the site fix through its host (proof.md C1) -->

---

## 3. Trust line
<!-- Layout: logo-cloud -->

**Label:** "Works with"
**Logos:** Claude Code · Codex · Cursor · VS Code · Claude · ChatGPT · Microsoft 365 Copilot

---

## 4. Problem
<!-- Layout: cards -->

**Headline:** "Feedback lands everywhere your agent can't read."
**Subhead:** "Notes scatter across chat, screenshots and email. You copy every round."

### Copy comments one by one
**Body:** "Designers or PMs mark up a preview; you paste every note into chat."

> **Visual:** Figma comments on a design, and the engineer pasting them one by one into Claude Code

### Feedback loses its spot
**Body:** "In chat, describe a button on your preview or a paragraph of a plan. Your agent guesses which one."

> **Visual:** Slack thread with a marked-up screenshot and "which button?"

### Walls of text in agent chat
**Body:** "Claude Code and Codex have a limited UI. Everything comes back as long text nobody reads any more."

> **Visual:** Realistic Claude Code plan mode output, faded so it reads as a wall of text, not noise

### Prototypes stay on your machine
**Body:** "You send teammates a screenshot they can't click, or set up a deploy just to show a draft."

> **Visual:** Local prototype folder beside screenshots pasted in chat

---

## 5. Solution
<!-- Layout: statement -->

**Headline:** "Review plans and live previews in Drop."
**Subhead:** "Each doc and site review gets a link. One agent reads and replies to both."

> **Visual:** Drop workspace showing pinned plan and boxed live preview
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: separate plan and site review links (optionally linked under Related), with one read_drop call per link and replies on both (proof.md C1) -->

---

## 6. How it works
<!-- Layout: cards -->

**Headline:** "From review to fix"

### Connect your agent
**Body:** "Add the MCP URL, or the Claude Code or Codex plugin. Browser login, no API key."

> **Visual:** Agent setup tabs with one-line MCP command
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: screenshot of the in-place agent setup tabs -->

### Drop a plan, app or preview
**Body:** "Your agent drops a doc, app or board, or points a site review at previews. Each gets its own link."

> **Visual:** Agent publishing doc and preview link over MCP
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: screenshot of an agent publishing a drop and returning its link -->

### Mark the spot, ship the fix
**Body:** "Choose who can comment and mark the spot. Your agent reads threads, publishes doc versions at that link or deploys site fixes through your host, then resolves them."

> **Visual:** Pinned comment answered with agent reply and v2
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: screenshot of an agent replying "Done in v3" and resolving a comment thread on a doc (proof.md C1, C5) -->

---

## 7. Promise strip
<!-- Layout: cards -->

**Headline:** "Review in the browser, on your terms."

### Open threads go to your agent
### Before/after PR screenshots and live prototypes
### Plans, apps and previews together
### No-account comments with 'Public, anyone comments'
### Free hosted or self-hosted

---

## 8. Features
<!-- Layout: rows -->

**Headline:** "Plans, apps and live previews"

### Pin the exact spot
**Body:** "Select text, click images, box pages or draw with 'Marker', and suggest Markdown edits. Threads stay available if edits remove the pin."

> **Visual:** Doc with highlighted passage and pinned comment thread
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: screenshot of a doc with a highlighted sentence and pinned comment thread (proof.md C1, C5) -->

### Your agent reads feedback
**Body:** "Your agent reads, replies and resolves threads over MCP. Docs keep numbered versions and diffs at the same link; without MCP, copy Markdown."

> **Visual:** Long comment thread: reviewer comment, agent replies with v3 and v4, resolved
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: screenshot of the version history with a comment carried over (proof.md C5) -->

### Review a live site
**Body:** "Point Drop at preview deploys with a script, bookmarklet, frame or extension. Box bugs or use 'Measure'; notes can include screenshots."

> **Visual:** Live preview site with boxed comment and screenshot
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: screenshot of a live preview under review with a box comment (proof.md C1) -->

### Before/after PR screenshots
**Body:** "Your agent captures the old and new screens, adds hand-drawn marks and posts the Drop link on your pull request."

> **Visual:** Before and after PR screenshots with hand-drawn marks
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: screenshot of a before/after PR evidence drop with hand-drawn marks and comark-ui blocks -->

### Prototypes on one canvas
**Body:** "Your agent builds live UI options side by side so teammates can comment and pick. Static apps run full screen at their own link."

> **Visual:** Side-by-side live UI prototypes on one canvas
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: screenshot of live UI prototype variants side by side on one canvas -->

### HTML previews
**Body:** "Share an HTML page as a link instead of passing files around. Markdown docs render Mermaid, math, charts, diffs and up to 30 images."

> **Visual:** Rendered Markdown plan with Mermaid diagram and table
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: screenshot of a rendered Markdown doc with Mermaid diagram and tables -->

### Your own skills
**Body:** "Customize Drop with your own skills alongside the built-in ones. Share them in a folder with `skill-hub`; folder descriptions tell agents what goes where."

> **Visual:** Drop folder with a team's own skills and description
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: screenshot of a team's own skills in a Drop folder -->

### Sharing
**Body:** "'Public link' lets anyone view, but commenters must sign in; 'Public, anyone comments' needs no account. Team editing is Markdown-only, on Cloudflare or a VPS."

> **Visual:** Guest commenting on public drop with no login
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: screenshot of a guest comment on a public "anyone comments" drop (proof.md C3) -->

**CTA Primary:** `Connect your agent` → #connect
**Next to the button:** "Free on drop.vitehub.dev, no card."

---

## 10. Numbers
<!-- Layout: stat-row -->

**Headline:** "People and their agents use Drop every day."
**Subhead:** "Production counts, November 2026."

### 95%
**Body:** "Agent-published on drop.vitehub.dev, 5,538 of 5,813."

### ~100 a day
**Body:** "Drops published for the founder in late November 2026."

### 900+
**Body:** "Comments on drop.vitehub.dev."

<!-- TODO: ask first before adding team Drop stats from proof.md (2,000+ drops, 25 published by colleagues in design, support and product, 2 to 4 signed-in viewers per drop) -->

---

## 11. Comparison
<!-- Layout: table -->

**Headline:** "Drop vs. Claude Code and Codex chat"

**Row:** "What you review"
**With Drop:** "Live sites, HTML previews, prototypes, rendered Mermaid and math"
**Without:** "Long terminal text, raw Mermaid and math"

**Row:** "Giving feedback"
**With Drop:** "Pin the spot; agent reads and resolves over MCP"
**Without:** "Describe the spot in words, or paste screenshots"

**Row:** "Plans and versions"
**With Drop:** "One link, comment threads, versions and diffs"
**Without:** "Plan mode blocks edits; no links, threads or versions"

**Row:** "Designers, PMs and clients"
**With Drop:** "Share a link; 'Public, anyone comments' needs no account"
**Without:** "Can't see your terminal, so you paste their notes"

**Row:** "Cost and setup"
**With Drop:** "Free on drop.vitehub.dev or self-host; one MCP URL"
**Without:** "Free and already installed"

---

## 12. Testimonials
<!-- Layout: cards -->

**Headline:** "What reviewers say"

<!-- TODO: needs permission and verbatim quote from the support lead on the team Drop (34 comments on a shared glossary, read by 4 signed-in teammates, proof.md Claim C2, marked ask first) -->
<!-- TODO: needs permission and verbatim quote from the writer and friend of the founder (29 versions and 123 comments on one public doc on drop.vitehub.dev, proof.md Claim C7, marked ask first) -->

---

## 13. Pricing
<!-- Layout: tiers -->

**Headline:** "Free hosted. Self-host when you outgrow it."
**Subhead:** "No paid hosted plan at launch, no card. Self-host anytime."

### Hosted on drop.vitehub.dev
**Price:** "Free"
**Body:** "Connect your agent, share drops."
- 50 drops, 100 MiB storage
- 1,000 monthly writes, 10 kept forever at once
- Static apps: 300 files, 10 MiB
- Any MCP client, site reviews, public comment links

**CTA Primary:** `Connect your agent` → #connect
**Next to the button:** "Free, no card, no trial."
**CTA Secondary:** `Sign in with GitHub` → /signin

### Self-hosted
**Price:** "Free for 1 or 2 people, then $9 per member a month from 3 members"
**Body:** "Run Drop in your account. Licenses by email."
- Cloudflare, Vercel, Netlify, Deno Deploy, VPS
- Member allowlist; new public links expire after 7 days by default in team mode
- Team folders; static apps, 1,000 files, 25 MiB
- Source-available under BUSL

---

## 14. FAQ
<!-- Layout: accordion -->

**Headline:** "Common questions"

### Which tool lets my team comment on a plan, prototype or preview so the agent fixes it?
Drop is a website feedback tool built for coding agents. Reviewers pin comments and screenshots to the exact spot on live previews, or mark Markdown plans and prototypes. Your agent reads each link's open threads over MCP, replies and resolves what it fixed.

### How do I share an HTML file or Claude Code output as a link?
Ask your agent to drop the HTML file, Markdown doc or static folder and share the link instead of emailing files that drift. People outside Claude need no account with 'Public, anyone comments'. Drop hosts static apps and sandboxed HTML, not backends or databases, so point site reviews at preview deploys.

### How do I review a Claude Code plan before it runs?
Ask Claude Code to drop the plan as a Markdown doc before it writes code. Open the link to highlight text or suggest edits inline. Claude Code reads your open threads over MCP and publishes the next version with a diff at the same link.

### Do reviewers need an account or an extension to comment?
No, not with 'Public, anyone comments'. 'Public link' lets anyone view, but commenters must sign in. Live previews take visual feedback through a script, bookmarklet or frame, so the browser extension is optional.

### What happens to a comment when the page changes?
The thread stays open even if the pin disappears. On docs, open threads carry over to the next version when edits remove the selected text. On live sites, the thread and its screenshot stay accessible if the pinned element changes.

### Does Drop work with Claude Code, Codex and Cursor?
Yes. Drop works with Claude Code, Codex, Cursor, ChatGPT and any MCP client. Add https://drop.vitehub.dev/mcp or the Claude Code or Codex plugin to sign in through your browser, or copy comments as Markdown without MCP.

### How is Drop different from a Markdown file in my repo?
A repo file works when only engineers read it. Drop gives non-engineers rendered Mermaid diagrams, math, version diffs and pinned threads your agent reads over MCP.

### Do my links expire or get deleted?
Yes, drops nobody opens expire after 14 or 30 days, then wait 15 days in Trash. Keep up to 10 forever at once on Free, or self-host. On a team Drop, new public links expire after 7 days by default.

### Can my team edit docs together?
Only on Markdown docs, on Cloudflare or a VPS. 'Team can edit' adds live cursors. Other hosts, HTML docs, apps and site reviews are comment-only.

### Can someone approve a plan, not only resolve comments?
No, not today. Drop tracks open and resolved threads, not formal sign-off or approval. When you need an explicit yes before the agent runs, confirm it in a comment or an inline poll inside the doc.

---

## 15. Final CTA
<!-- Layout: banner -->

**Headline:** "Connect your agent before the next review."
**Subhead:** "Share a plan, app or preview. Your agent reads the feedback."

**CTA Primary:** `Connect your agent` → #connect
**Next to the button:** "Free on drop.vitehub.dev, no card."
**CTA Secondary:** `Sign in with GitHub` → /signin

> **Visual:** Updated doc and preview with every comment resolved
<!-- TODO: Claude captures this in step 11 from real drops, no ask needed: demo screenshot of resolved comment threads on an updated drop -->

---

## 16. Footer

**Body:** "Drop · Sign in with GitHub · Docs · Self-hosting · Pricing · GitHub · Terms · Privacy"
