# Drop positioning: decisions

What the founder has decided, in order. The launch film reads this file: its script, voice-over and end card follow the decisions here, and the H1 lands here once it's chosen. Only decided items go in; open ones are listed at the end.

## Decided

| # | Decision | Date |
|---|---|---|
| 1 | **One-liner:** Choose who can comment, then share a Drop review link so reviewers can mark the exact spot and your agent can read the feedback and make the fix. | 2026-11-30 |
| 2 | **Who the page speaks to:** the engineer who runs coding agents and installs Drop. The payoff is the team: people who never open a terminal (product owner, designer, support lead, client) comment on the agent's work, and the agent reads it. | 2026-11-30 |
| 3 | **Two loops, both kinds of work:** Drop is the feedback loop with your agents *and* within your team, and it covers UI (pages, prototypes, live previews) as much as Markdown (plans, reports, docs). The page and the film show both loops and both kinds. | 2026-11-30 |
| 4 | **Offer:** drop.vitehub.dev is free (Free plan limits); teams that outgrow it self-host, free for 1–2 people and $9 per member a month from 3. No paid hosted plan at launch. | 2026-11-30 |
| 5 | **Main action:** connect your agent (one URL or command; it signs you in on first connect). Sign in with GitHub is the secondary link; use the app's `signInHref` for the `/signin` route when implementing it. | 2026-11-30 |
| 6 | **Visitors:** they arrive from the launch film and posts on X and LinkedIn, and they feel the problem but don't know tools like Drop exist, so the page names the pain before it shows Drop. | 2026-11-30 |
| 7 | **H1 and subheadline (draft, waiting on the founder's review):** "Stop pasting comments into your agent." Subhead: "Mark a line in a plan or box a button on a live preview. Each has its own Drop review link, and your agent reads the feedback without you pasting it into chat." Three alternatives are in `pages/homepage/heroes.json`, and all four sit side by side in the coded prototype. The film's end card follows whichever one the founder keeps. | 2026-11-30 |

## What follows from it

- "The agent reads your comments and publishes the next doc version" explains the doc loop but doesn't set Drop apart: display.dev, Claude artifacts and Plannotator all claim a similar loop (`competitors.md`).
- Neither loop alone is the story: "your agent reads the comments" is shared with competitors, and "your team comments" is every review tool. Show both loops on a plan and on a running UI, each with its own review link and `read_drop` call. Publish the doc revision in Drop; deploy the site fix through its host, then reply and resolve its threads in Drop.
- The visitor installs Drop alone and then shares a link. So the first screen talks to one person about their agent, and the team arrives in the payoff, not as the buyer.
- Show the sharing choice before sending the link: guests can comment with 'Public, anyone comments', while 'Public link' requires sign-in to comment.

## Open

- The founder's pick between the draft H1 (decision 7) and the alternatives in `pages/homepage/heroes.json`
- The sentence against the alternatives (`competitors.md`, The sentence)
