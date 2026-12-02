# Proof library: Drop

Based on: read-only counts on drop.vitehub.dev's production database (2026-11-30), the founder's account and one team Drop the founder runs at work (`research/data/own-usage.md`, local, 2026-11-30), the public GitHub repository (2026-11-30), `features.md`, `product.md`. No survey, no reviews, no analytics yet. Quotes from customers of other tools (`research/icp.md`, In their words) are about the problem and never appear as testimonials. Claims C1–C7 were confirmed by the founder on 2026-11-30.

## Claims

| # | Claim | Proof | Status |
|---|---|---|---|
| C1 | The plan and the running UI each have their own Drop review link, and the same agent reads both | Feature (one `read_drop` call for each review link); demo recording missing | weak |
| C2 | Teammates who never open a terminal comment, and the agent picks it up | Team Drop numbers 4–6 (ask first) | weak |
| C3 | Anyone with the link can comment without an account when 'Public, anyone comments' is enabled | Feature (`public_comment` sharing); screenshot missing | weak |
| C4 | Works with the agent you already use | Numbers 3 and 7; MCP client list in `features.md` | found |
| C5 | Open doc threads carry over to the next version, even if their text is gone and the pin no longer appears | Feature (`content/docs/review.md#versions`); screenshot missing | weak |
| C6 | Free on drop.vitehub.dev, no card; teams can run their own | Offer in `product.md`; self-host guide | found |
| C7 | Built by someone who uses it all day | Numbers 1, 2, 8 | found |

Toned down: "used by teams" → "used every day by its builder and one team at his company" (8 hosted accounts and one team Drop; no logos or quotes yet).
Toned down: "pins never detach" → "open comments carry over to the next version" (that is what the docs state; no test of pins on changed content).
Cut: any count of users, teams or GitHub stars (8 accounts, 9 stars: they read as small, not as proof).

## Testimonials

None yet. Candidates, all **ask first**:

> A support lead left 34 comments on a shared glossary on the team Drop, read by 4 signed-in teammates.
> Support lead, team Drop, November 2026 · **ask first** · Claim C2

> A friend and the founder went through 29 versions and 123 comments on one public doc.
> Writer and friend of the founder, drop.vitehub.dev, November 2026 · **ask first** · Claim C7

## Numbers

| Number | What it counts | Source | Date |
|---|---|---|---|
| 1. 3,500+ | Drops on the founder's account | Executor `list_drops` | 2026-11-30 |
| 2. ~100 a day | Drops published for the founder, late November | Own usage | 2026-11-30 |
| 3. 95% | Drops on drop.vitehub.dev published by an agent (5,538 of 5,813) | Database, `drops.actor_kind` | 2026-11-30 |
| 4. 2,000+ | Drops on the team Drop | Team Drop list (local note) | 2026-11-30 |
| 5. 25 | Drops colleagues published themselves on the team Drop (designer, support, product) | Own usage | 2026-11-30 |
| 6. 2–4 | Signed-in teammates reading a typical shared drop on the team Drop | Own usage | 2026-11-30 |
| 7. 4 | MCP clients that signed in to drop.vitehub.dev: Claude Code, Claude Code plugin, ChatGPT, Executor | Database, `oauth_client` | 2026-11-30 |
| 8. 900+ | Comments on drop.vitehub.dev | Database, `vitehub_comment_messages` | 2026-11-30 |

## Founder story

- **Why I built it:** missing (the founder's words). From usage: agents hand him plans, reports, mockups and PR evidence all day, and he needed one place to read them, comment, and send the comments back.
- **My own result:** ~100 drops a day; PR evidence on 8 repositories; a team at work now publishes and reviews there too.
- **Background:** builds ViteHub (vite-hub on GitHub); Drop runs on it and is source-available (BUSL).

## Numbers about the problem

- 22 of 111 quotes cover problems with website and preview-feedback tools: agent access, detached pins, account requirements or price (`research/findings.md`, 2026-11-30)
- 20 of 111 say long agent plans are hard to read and answer in the terminal (same)

## Risk reversal

Free on drop.vitehub.dev, no card. Self-hosted: free for 1–2 people. Drops nobody opens expire after 14 or 30 days unless kept; expired drops wait 15 days in the Trash.

## Logos

None. Agent logos (Claude Code, Codex, Cursor, ChatGPT) show which clients connect, not customers.

## Screenshots

| File | What it shows | Claim |
|---|---|---|
| missing | A doc with a pinned comment and the agent's reply "Done in v3" | C1, C5 |
| missing | A live preview under review with a box comment | C1 |
| missing | A guest comment on a public "anyone comments" drop | C3 |
| missing | The version history with a comment carried over | C5 |

## Missing

- A 20–30 s recording: show the plan and site review links, then one `read_drop` call for each. Publish the revised doc in Drop, deploy the site fix through its host, and show the reply and resolved thread in the site review (C1). Use a demo account with no real names so the launch film can reuse it.
- Permission from the support lead and the friend (C2, C7), asked by the founder in person.
- The founder's own sentence on why he built it.
- Product screenshots from a demo account (list above).
