# Ideal Customer Profile: Drop

**Status: draft.** Decided 2026-11-30: the page speaks to the engineer who runs agents (segment 2's person), with the team reviewer of segment 1 as the payoff (`positioning.md`).

Based on: the founder's own usage (3,514 drops) and one team Drop at a company of about 10 people (2,066 drops by the founder, 25 by colleagues), read on 2026-11-30, plus 111 public quotes (Reddit 34, GitHub issues 28, Hacker News 24, Vercel/Netlify forums 10, Trustpilot 6, blogs 5, X 4). No survey or analytics yet. Quotes about Vercel Toolbar, Markup.io, BugHerd, Marker.io and Netlify Drawer come from the customers of those tools. Quote IDs point into `data/public-quotes.md` (local); details and counts in `findings.md`.

## Primary ICP

| | |
|---|---|
| **Who** | An engineer on a small product team who runs coding agents and needs a product owner, designer or support lead to review what the agents make before it ships. |
| **Situation** | Runs Claude Code or Codex, often several sessions at once (own usage; 15 of 111 quotes). The agents produce plans, PR previews, prototypes, reports and help-center drafts that someone who isn't at the terminal must look at and approve (team Drop; 15 quotes on sharing, 10 on product people making things with AI). Today that feedback reaches the agent through chat, screenshots and copy-paste (15 quotes). |
| **Main pains** | 1. Feedback arrives far from the spot it's about, and someone retypes it for the agent: "we have to manually copy each comment one by one" (V03). 2. Agent output doesn't travel to non-developers: Markdown in a repo, HTML files, artifacts that need an account or go stale (R26, R28, G17). 3. Plans and long output are hard to read and answer in the terminal (20 quotes). |
| **Trigger moments** | A PR or preview needs product input; a plan or prototype must go to a stakeholder or client; the engineer starts running several agents and review becomes the bottleneck; a comment tool loses or hides comments from the agent (public quotes, team Drop). |
| **How they decide** | The engineer tries it alone first, then shares a link with a teammate; the team adopts it when the teammates start publishing too (team Drop history). What convinces them: it works with their agent, reviewers need no setup, and comments reach the agent (public quotes). Price and self-hosting matter once 3+ people use it (assumption, from the pricing model). |

## Segments

### 1. Small product team with a non-engineer reviewer (lead with this one)

- **Who:** a team of roughly 5–20 where one or two engineers run agents and a product owner, designer or support lead reviews their output. Size in the market: unknown. In own usage: one team of about 10, where the support lead (34 comments), product owner, designer and an engineer all take part.
- **Trigger:** a PR preview, plan or prototype needs product sign-off; a PM or designer starts making prototypes with AI that others must review (R30, R32).
- **Main pain:** the reviewer isn't at the terminal, so every comment is relayed by hand: "Right now, my team leaves detailed feedback on preview deployments using the toolbar. But when it's time to implement those changes, we have to manually copy each comment one by one." (V03)
- **Where they come from:** unknown, no analytics. The one team came through the founder (assumption: word of mouth from the engineer who uses agents most).

### 2. Developer running several agents at once

- **Who:** an engineer or indie founder with 3–10 agent sessions going, reading their plans, reports and diffs all day. The founder is this person (about 100 drops a day). Most of Drop's volume today.
- **Trigger:** starts running agents in parallel and loses track (G19, G21); plan mode hands them a plan they can't read in the terminal (H01, G24).
- **Main pain:** volume. "now most of my day is reading diffs, and I've caught myself skimming a big one and approving it just because the tests passed." (R10) They review alone, so they comment little: about 1 in 8 of the founder's sampled docs has a comment.
- **Where they come from:** unknown. Crowded with free plan-review tools (plannotator, built-in plan views, Show HN tools).

### 3. Maintainer posting PR evidence

- **Who:** someone opening many PRs, often agent-written, whose reviewers need to see a UI change. PR before/after evidence is the most frequent drop on the founder's account (8 repositories).
- **Trigger:** a PR changes something visible.
- **Main pain:** screenshots don't get from the agent into the PR: "An agent that checks its change in a real client and captures before/after screenshots can't embed them in the PR it opens. Today the person has to download the images and drag them in by hand" (G15).
- **Where they come from:** unknown; possibly from the public evidence links on PRs, which get anonymous views (own usage; assumption that they bring sign-ups).

A fourth group, consultants and freelancers who send agent work to clients, shows up in 4 quotes (G17, V06, R27, H22) and not in own usage. Too thin for a segment.

## SPICED

### Situation
- Coding agents publish most of the work: on the founder's account almost every drop comes from Claude Code, Codex or Gemini (own usage).
- On the team Drop the work spans daily run reports, plans per PR, PR evidence for the product owner, prototypes, data dashboards, help-center drafts and site reviews of PR previews (own usage).
- In small teams, product people now make things with AI too: "At my company, PMs are vibe coding solutions" (designer, R30); "I have a PM who vibe codes a new prototype every week." (engineering manager, R32)
- Several agents at once is common among heavy users: "10 panes. 10 agents. 10 copies of the repo." (X04); "with 3–5 parallel sessions, finished or blocked sessions silently sit there" (G21).

### Pain
- **Feedback is typed far from the spot it's about.** "Feedback on a specific part of the page loses its context once it's typed in the chat." (Claude Code issue author, G14) 19 of 111 quotes.
- **Feedback is relayed by copy-paste and screenshots.** "User had to screenshot each comment one-by-one and paste into chat." (Claude Code issue author, G01) 15 of 111.
- **Plans are hard to read and answer in the terminal.** "Long plans are hard to read and review in terminal chat." (Codex issue author, G24) 20 of 111.
- **Agent output doesn't travel to people outside the terminal.** "we're just sending each other `thefileversion4-(9)-final-final.html` back and forth. I couldn't find any "share" option in Claude Code." (r/ClaudeAI poster, R26) 15 of 111.
- **Friction with preview-feedback tools.** 22 of 111 quotes cover agent access, detached pins, account requirements or price. On agent access: "the actual comment content and screenshots are locked in Vercel's UI - completely inaccessible to CI automation." (Vercel Community, V01)
- **Review turns into skimming.** "Every review becomes a bit of forensic work." (r/ExperiencedDevs poster, R16) 13 of 111.

### Impact
- No impact data from Drop customers yet: no survey, no testimonials.
- Own usage shows how far one review can go when comments reach the agent: a team status doc at version 42 with 82 comments; a manifesto at 29 versions with 123 comments; an agent answering a comment with "Done in v3: all 13 templates…" (own usage).
- On the team Drop, colleagues publish their own drops (a designer's 12 HTML prototypes, support's help-center drafts) and several drops have 2–4 signed-in viewers (own usage).
- What customers of a competitor value: "No more lengthy emails with explanations, screenshots and attachments! All the comments, references and imagery are in one place, and everyone with the link can easily access them." (marketing manager, Trustpilot review of Markup.io, T05)

### Critical Event
- A PR needs product input before it merges (team Drop: PR evidence gathered for the product owner's review).
- A plan or prototype must go to a stakeholder or client (G16, G17, H16).
- The engineer starts running agents in parallel and can't keep up: "I've found 2-3 parallel agents is my sweet spot before I can't keep up with reviewing PRs." (HN commenter, H06)
- Plan mode returns a long plan that's wrong in places (H01, G07).
- An existing comment feature loses the comments: "all review comments from the Plan View are silently discarded" (G03).

### Decision
- **How they decide:** an engineer connects Drop to their agent alone (one MCP URL, free), uses it for their own work, then shares a link with a teammate; on the one team we have, colleagues started publishing their own drops after that (own usage). Paying starts at 3 members on a self-hosted Drop (pricing page). Who else has a say in paying: unknown (assumption: the CTO or founder of a team this size).
- **What they decide on**, in order of how often the quotes raise it:
  1. Comments reach the agent without retyping (V01–V04, G01, G11, G22).
  2. Reviewers can comment with no account, extension or setup (V06, R21, R22).
  3. Comments stay on the spot and don't vanish (V08, V09, G02–G04, T04).
  4. Price and lock-in (T01, T02, R25).
  5. Works with the agent they already use (assumption; every quote names Claude Code, Codex, Cursor or Antigravity).

## Objections

| Objection | What answers it |
|---|---|
| "It requires the client to have a Vercel account, which adds friction" (freelance web developer, V06) | A drop can be a public link where anyone comments; site reviews run from a script in preview builds or a bookmarklet (features.md). Needs proof that a reviewer comments without signing in. |
| "If the person receiving a context card has to install the extension or sign up to view it, you're dead on arrival for async work." (former design reviewer, R22) | The browser extension is optional; preview builds load the review script (features.md). |
| "the actual comment content and screenshots are locked in Vercel's UI" (V01) | The agent reads open comments over MCP, replies and resolves them; Copy feedback for your agent covers an agent that isn't connected (features.md). |
| "they sometimes get detached from the original page element they were originally attached to" (Vercel Community, V08) | If the live element changes, Drop removes the pin but retains the thread and its screenshot under Outdated. If a doc revision removes the selected text, the open thread remains under From earlier versions. |
| "Pay the 280% upgrade, or they DELETE your entire space and all projects." (Trustpilot reviewer of Markup.io, T02) | Free for one or two people; self-hosted Drops keep everything in your own account; $9 per member a month from 3 (pricing page). Drops nobody opens expire after 14 or 30 days unless kept, with 15 days in the Trash: this may raise the same fear and needs a clear answer (assumption, no quote tests it). |
| "A resolved comment thread is not a yes." (builder of a sign-off tool, R23) | Nothing today: Drop has no approval or sign-off state. A product gap, not a copy problem. |
| "Have Claude write the plan out to a markdown document in my docs directory" (r/ClaudeAI commenter, R07, a workaround that works for one person) | Drop docs are Markdown too, with versions and diffs; the difference shows when someone else must comment (assumption). |

## Fit signals

| Good fit | Poor fit |
|---|---|
| Runs Claude Code, Codex or another MCP agent daily (own usage) | Doesn't use coding agents |
| Someone who isn't at the terminal reviews the work: product owner, designer, support, client (team Drop; 15 quotes) | Reviews only code diffs among engineers; GitHub PR review already covers it (assumption) |
| Ships UI changes through PR previews on Vercel, Netlify or Cloudflare (V01–V08, own usage) | Needs to host an app with a server, sign-in or a database at the link (Drop hosts no server code, features.md) |
| Runs several agent sessions at once (15 quotes, own usage) | Needs formal approval workflows or sign-off states (R23, G14; Drop has none) |
| Team of 3–20 that can self-host or wants team mode (assumption, from pricing) | Reviewers who want to work only inside Figma or Google Docs (assumption) |

## In their words

Verbatim quotes the copy can borrow. All from public posts by people who are not Drop users.

### Pain
> "Feedback on a specific part of the page loses its context once it's typed in the chat." (Claude Code issue author, [G14](https://github.com/anthropics/claude-code/issues/109394))

> "User had to screenshot each comment one-by-one and paste into chat." (Claude Code issue author, [G01](https://github.com/anthropics/claude-code/issues/48945))

> "Right now, my team leaves detailed feedback on preview deployments using the toolbar. But when it's time to implement those changes, we have to manually copy each comment one by one." (team lead, [V03](https://community.vercel.com/t/sync-vercel-preview-deployment-comments-to-github-pr-for-ai-agent-feedback-loops/31663))

> "the problem with plan mode is that it all of a sudden presents a too-long, multi-screen plan that's just completely off base with basically two options: "go and do it all" or "tell me what's wrong and then I'll make a small modification on two screenfulls of text and not tell you what I changed."" (HN commenter, [H01](https://news.ycombinator.com/item?id=49956011))

> "Back and forth, all day, copy paste copy paste." (self-described non-developer, [R14](https://www.reddit.com/r/ClaudeAI/comments/1wnij53/nondeveloper_building_apps_with_claude_how_do_i/))

> "we're just sending each other `thefileversion4-(9)-final-final.html` back and forth. I couldn't find any "share" option in Claude Code." (r/ClaudeAI poster, [R26](https://www.reddit.com/r/ClaudeAI/comments/1t1immj/how_do_you_actually_collaborate_with_standalone/))

> "The bigger issue is when I want to get comments on my docs and I have to write it to Google Docs (copy paste or upload), get comments, then download the markdown and the comments are gone" (product manager writing PRDs, [R29](https://www.reddit.com/r/ProductManagement/comments/1sa6dt9/how_do_you_handle_collaborating_on/odve9tk/))

> "this feature is basically useless without Agents being able to access the data." (Vercel Community commenter, on Vercel Toolbar comments, [V04](https://community.vercel.com/t/how-to-access-vercel-preview-comments-via-api-or-webhooks-for-automation/36485))

> "Every review becomes a bit of forensic work." (r/ExperiencedDevs poster, [R16](https://www.reddit.com/r/ExperiencedDevs/comments/1ttl4u0/ai_is_turning_senior_engineers_from_makers_into/))

### Trigger moments
> "now most of my day is reading diffs, and I've caught myself skimming a big one and approving it just because the tests passed." (r/ChatGPTCoding poster, [R10](https://www.reddit.com/r/ChatGPTCoding/comments/1xit1hg/my_bottleneck_moved_from_writing_code_to/))

> "I like that Claude splits work into parallel sessions … The problem is that it happens without an overview, so after a few rounds I lose track" (Claude Code issue author, [G19](https://github.com/anthropics/claude-code/issues/102526))

> "I'm an independent consultant. Claude Code produced an incident report as an Artifact for my client's stakeholder." (independent consultant, [G17](https://github.com/anthropics/claude-code/issues/74777))

> "I have a PM who vibe codes a new prototype every week." (engineering manager, [R32](https://www.reddit.com/r/EngineeringManagers/comments/1s7xmww/how_to_handle_csuites_vibecoding_prototypes/oddaea2/))

### What changed
No quotes from Drop users yet. From customers of a competitor:

> "No more lengthy emails with explanations, screenshots and attachments! All the comments, references and imagery are in one place, and everyone with the link can easily access them." (marketing manager, Trustpilot review of Markup.io, [T05](https://www.trustpilot.com/reviews/6ae3dad94655e22df9f87ebe))

### Why they chose us
No customer quotes yet. Get them with the six-question survey in `references/collect.md`, sent to the people who publish or comment on the team Drop and to active accounts on drop.vitehub.dev. What people say they want from a tool:

> "Clients just want to click through and leave comments, like on Figma or Loom, without any login or setup." (freelance web developer, [V06](https://community.vercel.com/t/feedback-on-vercel-toolbar-big-potential-if-adapted-for-clients/15661))

> "where they can leave comments targeting specific sections and words 3) have my claude instance understand what the comment is in reference to" (consultant and contractor, [R27](https://www.reddit.com/r/ClaudeAI/comments/1wf9m5v/claude_artifacts_quietly_became_collaborative/p9psd4e/))

## Sources

- `research/data/own-usage.md` (local): the founder's account and one team Drop, 2026-11-30
- `research/data/public-quotes.md` (local): 111 quotes with links and dates, 2026-11-30
- `research/findings.md`: theme counts, segments, gaps
- `features.md` and the pricing page: the facts in the Objections column
- Public sources: Reddit (r/ClaudeAI, r/ChatGPTCoding, r/cursor, r/ExperiencedDevs, r/vibecoding, r/webdev, r/webdesign, r/webflow, r/webdevelopment, r/chrome_extensions, r/ProductManagement, r/UXDesign, r/EngineeringManagers, r/FigmaDesign), Hacker News, GitHub issues in anthropics/claude-code and openai/codex, Vercel Community and vercel/community discussions, the Netlify forum, Trustpilot (Markup.io), dev blogs, X
