# Research findings

## Based on

- `data/own-usage.md`: how Drop is used today, read on 2026-11-30 from two Drops. (1) The founder's account on drop.vitehub.dev: 3,514 drops, samples of the newest 200 top-level items and 110 docs. (2) A team Drop at a company of about 10 people, which the founder runs and works in: 2,066 drops by the founder, 25 items by colleagues, 90 sampled drops. This is the strongest data we have, but it is one founder and one team, and the founder built the product.
- `data/public-quotes.md`: 111 verbatim public quotes collected on 2026-11-30, with links and dates. Reddit 34, GitHub issues 28 (Claude Code 21, Codex 7), Hacker News 24, Vercel Community, GitHub Discussions and Netlify forum 10, Trustpilot reviews of Markup.io 6, dev blogs 5, X 4. 88 are from 2026, 19 from 2025, 4 older. 16 come from people who disclose building a tool in this space; the data file marks them "builder".
- Not reached: G2, Capterra, GetApp, Software Advice, Product Hunt (blocked), r/ClaudeCode, r/LocalLLaMA, Cursor's issue tracker. So there are no star-rated reviews of BugHerd or Marker.io, and nothing Cursor-specific beyond one r/cursor post.
- Quotes about Vercel Toolbar comments, Markup.io, BugHerd, Marker.io and Netlify Drawer come from the customers of those tools, not from Drop's customers.
- Quote IDs (R01, G15, V03…) point into `data/public-quotes.md`. That folder is gitignored; links below are given where the URL names no person.

## Numbers

No customer survey and no product analytics yet. What we can count is the usage of the founder and one team:

| | Founder's account | Team Drop (about 10 people) |
|---|---|---|
| Drops | 3,514; about 100 a day at the end of November | 2,066 by the founder, 25 items by colleagues |
| Who publishes | Agents, almost only: Claude Code (most), Codex, Gemini | The founder's agents; a designer, support people, the product owner and an engineer publish too |
| Most frequent drop | PR before/after evidence, public, linked on the PR | Daily run reports, plans per PR, PR evidence gathered for the product owner, prototypes, site reviews of PR previews (12) |
| Drops with comments | about 1 in 8 of 110 sampled docs, nearly all the founder's own | 18 of 90 sampled drops |
| Who comments | the founder; one friend on one doc | founder 203, founder's agent 22, support lead 34 (all on one shared glossary), designer 2 |
| Reading | almost only agent views counted (the owner's visits aren't) | several drops with 2–4 signed-in viewers and no comments |

Two drops show what a busy review looks like: a daily team status doc at version 42 with 82 comments, and a public manifesto at 29 versions with 123 comments (founder and one friend).

## Themes

Counts are quotes out of 111; one quote can carry two or three themes.

| Theme | SPICED | Count | Strongest quote |
|---|---|---|---|
| Website and preview-feedback tools fall short: comments locked away from agents, detached from the element, reviewers need an account, price | Decision, objections | 22 of 111 | "this feature is basically useless without Agents being able to access the data" (Vercel Community commenter, 2026-07-28, [link](https://community.vercel.com/t/how-to-access-vercel-preview-comments-via-api-or-webhooks-for-automation/36485)) |
| Plans and long output are hard to read in the terminal | Pain | 20 of 111 | "a too-long, multi-screen plan … "tell me what's wrong and then I'll make a small modification on two screenfulls of text and not tell you what I changed."" (HN commenter, 2026-10-04, [link](https://news.ycombinator.com/item?id=49956011)) |
| No way to comment on the exact spot, or spot comments get lost or ignored | Pain | 19 of 111 | "Feedback on a specific part of the page loses its context once it's typed in the chat." (Claude Code issue author, 2026-11-12, [link](https://github.com/anthropics/claude-code/issues/109394)) |
| Feedback relayed to the agent by copy-paste and screenshots | Pain | 15 of 111 | "User had to screenshot each comment one-by-one and paste into chat." (Claude Code issue author, 2026-04-16, [link](https://github.com/anthropics/claude-code/issues/48945)) |
| Parallel agents: review is the bottleneck, people lose track | Situation, Critical Event | 15 of 111 | "now most of my day is reading diffs, and I've caught myself skimming a big one and approving it just because the tests passed." (r/ChatGPTCoding poster, 2026-10-29, [link](https://www.reddit.com/r/ChatGPTCoding/comments/1xit1hg/my_bottleneck_moved_from_writing_code_to/)) |
| Sharing agent output with teammates, stakeholders or clients is awkward | Pain, Critical Event | 15 of 111 | "we're just sending each other `thefileversion4-(9)-final-final.html` back and forth. I couldn't find any "share" option in Claude Code." (r/ClaudeAI poster, 2026-05-02, [link](https://www.reddit.com/r/ClaudeAI/comments/1t1immj/how_do_you_actually_collaborate_with_standalone/)) |
| Review quality: skimming, rubber-stamping, plausible-looking output | Impact | 13 of 111 | "Every review becomes a bit of forensic work." (r/ExperiencedDevs poster, 2026-06-01, [link](https://www.reddit.com/r/ExperiencedDevs/comments/1ttl4u0/ai_is_turning_senior_engineers_from_makers_into/)) |
| Seeing UI changes: screenshots and before/after in PRs | Pain | 10 of 111 | "An agent that checks its change in a real client and captures before/after screenshots can't embed them in the PR it opens." (Claude Code issue author, 2026-10-29, [link](https://github.com/anthropics/claude-code/issues/106049)) |
| Product people (PM, designer, PO) make things with AI that others must review | Situation | 10 of 111 | "I have a PM who vibe codes a new prototype every week." (engineering manager, r/EngineeringManagers, 2026-03-30, [link](https://www.reddit.com/r/EngineeringManagers/comments/1s7xmww/how_to_handle_csuites_vibecoding_prototypes/oddaea2/)) |
| Workarounds people build: plan as a Markdown file, sign-off page, HTML review guide, plan-annotation tools, GitHub Pages | Decision | 9 of 111 | "I also have what I call a sign-off page, which is deliberately created so that I can see the changes and provide feedback" (r/ChatGPTCoding commenter, 2026-10-30, [link](https://www.reddit.com/r/ChatGPTCoding/comments/1xit1hg/my_bottleneck_moved_from_writing_code_to/19rusmojssv4w/)) |

What the themes say:

- **The pain is recent and still growing.** 88 of 111 quotes are from 2026; GitHub issues about plan review and spot comments in Claude Code and Codex keep coming through November 2026.
- **Commenting on a plan exists in some tools, and it breaks.** 4 Claude Code issues report plan comments in the VS Code view that were lost, silently discarded or ignored (G01–G04); Antigravity's inline plan comments get praised (H03); plan-annotation tools get named (H02). The gap is comments that persist, reach the agent, and can come from someone other than the person at the terminal.
- **Preview-comment tools were built for people fixing things by hand.** The Vercel Toolbar threads (V01–V04) ask for the loop Drop has: comments on a preview that an agent can read. "The feedback loop is broken." (V02)
- **Copy-paste is the default feedback channel.** 15 quotes describe it: comments copied one by one (V03), screenshots dragged into the terminal (H14), passages quoted back with their location (G11, G22).
- **Sharing with a non-developer is where it hurts most.** Markdown that needs GitHub (R28), Google Docs that lose the comments on the way back (R29), artifacts that can't be shared or go stale (G17, G18), reviewers who must sign up (V06, R22).

## Segments we see

### 1. Developer running several agents at once (solo or on a team)

- **Who:** an engineer or indie founder who keeps 3–10 Claude Code or Codex sessions going and reads their plans, reports and diffs all day.
- **Data:** the founder is this person (3,514 drops, about 100 a day, from 3 agent harnesses). Public: 15 quotes on parallel agents and review as the bottleneck, 20 on plans in the terminal, 19 on spot comments.
- **What's different:** they review alone. Their pain is volume and losing track ("after a few rounds I lose track", G19), and plans they can't read in the terminal.
- **What the data doesn't support:** that they comment. On the founder's own account only about 1 in 8 sampled docs has a comment. For this segment Drop is mainly a place to read and keep agent output and answer the agent's questions and polls. The comment loop matters less, because they can type in the chat themselves.
- **Competition:** crowded with free tools: plannotator, built-in plan views, several Show HN review and screenshot tools (H02, H04, H13, H14, H21).

### 2. Maintainer or engineer who posts PR evidence

- **Who:** someone opening many PRs (often agent-written) whose reviewers need to see UI changes.
- **Data:** PR before/after evidence is the most frequent drop on the founder's account, public and linked on the PR, across 8 repositories. On the team Drop, PR evidence is gathered for the product owner's review. Public: 10 quotes on screenshots and visual review, among them an agent that "can't embed them in the PR it opens" (G15) and a dev blog saying teams "stand up a little server just to get a rendered image in front of the agent" (B04, written for a visual-testing vendor).
- **What's different:** the trigger is a PR, and the reader is a reviewer who opens a link from GitHub, often without an account. Low commitment: one skill, one link.
- **Hint, not a fact:** 10 quotes and one founder's usage.

### 3. Small product team where a PM, designer or support person reviews what an engineer's agent made

- **Who:** a team of roughly 5–20 with one or two engineers who run agents, and a product owner, designer or support lead who must approve plans, PR previews, prototypes and help-center drafts.
- **Data:** a team Drop at a company of about 10 people. Colleagues publish too (a designer's 12 HTML prototypes, support folders of help-center drafts, site reviews by the product owner, an engineer and support). The support lead wrote 34 comments on one shared glossary; 18 of 90 sampled drops have comments; one status doc reached version 42 with 82 comments. Public: 15 quotes on sharing with teammates or stakeholders, 10 on product people making things with AI, 22 on preview-feedback tools, including a team lead whose team must "manually copy each comment one by one" (V03) and a wish to "improve the loop between non technical team members and UX/UI polishes" (V05).
- **What's different:** the reviewer is not at the terminal, so the agent reading their comments replaces a real relay job. This is also the segment that pays ($9 per member a month from 3 on a self-hosted Drop) and the one that needs team mode and self-hosting.
- **Caution:** the team reads more than it writes: several drops have 2–4 signed-in viewers and no comments, and the designer wrote 2 comments. One team, run by the founder, is one data point.

### 4. Consultant or freelancer sending agent work to a client (small)

- **Who:** an independent consultant or freelance developer who shares a report, prototype or preview with a client.
- **Data:** public only, 4 quotes: an incident report for a client's stakeholder (G17), clients who need a Vercel account to comment (V06), a consultant who wants artifacts clients comment on by section (R27), clients on WhatsApp sending phone photos of a screen (H22). Nothing in own usage.
- **Hint only.** Worth asking about in a survey, not worth a segment on the page yet.

## Surprises and gaps

- **The founder rarely comments on his own drops.** About 1 in 8 sampled docs has a comment. The homepage promise ("Your team comments on the exact spot") fits segment 3 far better than the solo use that makes up most of the volume.
- **On the team Drop, the busiest reviewer is support, not design.** The support lead wrote 34 comments, the designer 2. Support and product people may be the real reviewers in a small team; the public data has almost no quotes from support roles, so this needs checking.
- **Spot comments on a plan are no longer unique.** Claude Code's VS Code plan view and Antigravity have them; users complain that the comments get lost or don't reach the agent, and that nobody else can see them.
- **Vercel Toolbar users ask for Drop's loop.** Two Vercel Community threads from 2026 ask for preview comments an agent can read. These are customers of a competitor: a strong signal for site reviews and an input for step 3.
- **Price and trust anger at Markup.io.** One reviewer would rather "spend 5 hours making some ai slop version with claude code" (T01); another lost a workspace after a price rise (T02). Drop's own expiry (drops nobody opens expire after 14 or 30 days) could raise the same fear; no quote tests it.
- **Approval is missing from comment tools.** "A resolved comment thread is not a yes." (R23, a builder) and a request for "`Pending review` → `Approved`" status on artifacts (G14). Drop has no sign-off state today.
- **Gaps:** no survey and no analytics, so nothing on who signs up on drop.vitehub.dev, where they come from, or why they stay. No star-rated reviews of BugHerd or Marker.io. Very little from Cursor users and from support or customer-success roles. Every segment rests on one founder, one team, and public posts by people who are not Drop users.
