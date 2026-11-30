# Brand story: Drop

**Status: draft** (core written by the agent on 2026-11-30, when the founder asked for the rest of the course to run on its own; the founder reviews it with the prototype)

Based on: `product.md`, `features.md`, `pages/homepage/brief.md`, `pages/homepage/current.md`, `research/icp.md`, `research/findings.md`, `research/data/*`, `competitors.md`, `proof/proof.md`, `positioning.md` (founder decisions 1–6). Missing: customer quotes about Drop itself, the founder's own words on why he built it.

## One-liner

> Choose who can comment, then share a Drop review link so reviewers can mark the exact spot and your agent can read the feedback and make the fix. (positioning.md decision 1)

## Character

- **Wants:** to ship what their agents make with the right people's eyes on it, without becoming the person who copies feedback around all day (ICP: Pain 1–2; positioning.md decision 3)
- **Motive:** to stay the one who decides what ships, while agents do the typing (ICP: Situation, "Every review becomes a bit of forensic work", R16); speed only justifies it
- **Who they become:** the engineer whose agents' work everyone can see and answer: the product owner signs off on the preview, the designer marks the button, and the agent already has the notes (grew from V03, R26, R30, R32; team Drop in own-usage)
- **The win:**
  1. A plan arrives; they mark two paragraphs and a teammate marks a third, and the next version answers all three before lunch (grew from H01, G24, G14)
  2. The preview goes to the product owner as a link; the comments land on the buttons they're about, and the agent fixes them without anyone retyping a word (grew from V01, V03, G01)
  3. The support lead fixes the help-center draft in place, and nobody asks "which file is the latest?" again (grew from R26, R29; team Drop help-center drafts)

## Problem

- **Villain:** feedback lives somewhere the agent can't read: in chat, in screenshots, in a vendor's toolbar, in someone's head. Traced from ICP Pain: every top pain (retyping, copy-paste, preview comments locked away, plans unreadable in the terminal) is one person carrying words between places
- **External:** feedback is typed far from the spot it's about and relayed by copy-paste and screenshots; agent output doesn't travel to people outside the terminal (ICP: Pain, 19, 15 and 15 of 111 quotes)
- **Internal:** they've turned into the relay between their team and their agents, and they skim to keep up: "I've caught myself skimming a big one and approving it just because the tests passed." (r/ChatGPTCoding poster, R10)
- **Philosophical:** the people who know what's wrong should be able to say it where it's wrong, and the agent doing the work should hear them directly (positioning.md decision 3; weak, a point of view)

## Guide

- **Empathy:** "You didn't start running agents to spend your day pasting comments into them."
- **Authority:**
  - Works with the agent you already use: Claude Code, Codex, ChatGPT and any MCP client (proof.md: C4)
  - Free on drop.vitehub.dev, no card; teams can run their own (proof.md: C6)
  - Built by someone whose agents drop ~100 things a day into it (proof.md: C7)

## Plan

1. Connect your agent: one URL or command; it signs you in.
2. Ask it to drop its work or set up a site review for a running preview. Each drop has its own review link.
3. Choose who can comment and share the link. The agent reads each review separately. It publishes doc revisions in Drop, replaces static app files at the app's link, or deploys a site fix through the site's host and resolves the threads in Drop.

**Promises:**

| Objection | Promise | Source |
|---|---|---|
| "If the person receiving … has to install the extension or sign up … you're dead on arrival" (R22) | Choose 'Public, anyone comments' to let guests comment without an account | features.md: Sharing |
| "the actual comment content … locked in Vercel's UI" (V01) | The agent reads every open comment over MCP | features.md: The agent reads your feedback |
| "Pay the 280% upgrade, or they DELETE your entire space" (T02) | Free hosted, no card; run your own Drop and keep everything | product.md: Offer |

## Calls to action

- **Direct:** connect your agent → one URL or command per agent, signs in on first connect (page brief; button text written at the copy step)
- **Transitional:** see a drop → a public sample drop where the visitor comments as a guest (none yet: build one from a demo account)

## Failure

- They stay the relay: every round of review costs a round of copy-paste, and the fixes miss what the comment pointed at (ICP: Pain 1–2)
- Plans get approved unread, and the problems surface after the code exists (competitors.md: Doing nothing)
- Teammates never see the agent's work until it ships (competitors.md: Doing nothing; own usage: viewers who read but don't write)

## Success

- The plan and preview each have a review link. The same agent reads both, publishes a revised plan, and replies to the site review once the preview fix is deployed (positioning.md decision 3).

## Transformation

| | From | To |
|---|---|---|
| **Who they are** | The relay between their team and their agents | The one who decides what ships |
| **Have** | Feedback scattered across chat, screenshots and toolbars | Every comment on the spot it's about, where the agent reads it |
| **Feel** | Behind, skimming to keep up | In control of what their agents make |
| **Average day** | Pasting comments, re-explaining which button | Checking the revised plan or updated preview |
| **How others see them** | The bottleneck | The teammate whose work everyone can weigh in on |

## Segments

| Segment | Trigger | Want | Problem they feel most |
|---|---|---|---|
| Engineer on a small team with a non-engineer reviewer (lead) | A preview or plan needs product sign-off | Sign-off without relaying | Retyping the reviewer's feedback for the agent |
| Developer running several agents | Plan mode hands them a plan they can't read | To keep up without skimming | Long output in the terminal |
| Maintainer posting PR evidence | A PR changes something visible | Reviewers see the change | Screenshots don't get from the agent into the PR |

## Messaging pillars

| Pillar | Feature | Serves | Proof | Answers |
|---|---|---|---|---|
| Say it where it's wrong | Comments on the exact spot (text, image, area, live site) | External problem | proof.md: C1, C5 | "Feedback … loses its context once it's typed in the chat" (G14) |
| Your agent hears everyone | The agent reads your feedback; versions | Villain | proof.md: C1, C4 | "comments … locked in Vercel's UI" (V01) |
| Plans and pages, one place | Docs, apps, files, boards, site reviews | Want (decision 3) | proof.md: C1 | "Long plans are hard to read and review in terminal chat" (G24) |
| Anyone can weigh in | Sharing: anyone with the link comments | Who they become | proof.md: C3 | "dead on arrival for async work" (R22) |

## Voice

- **Tone:** plain, sure, engineer-to-engineer
- **Words to use:** agent, link, comment, the exact spot, next version, your team, plan, preview (ICP: In their words; features.md)
- **Words to avoid:** AI-powered, seamless, collaborate, workflow, revolutionize (empty), artifact (a competitor's word), feedback loop in headlines (abstract; show the loop instead)
- **Headline patterns:**
  1. Outcome for the hero: "Your team comments. Your agent fixes it."
  2. Name the villain: "Stop pasting comments into your agent."
  3. The loop in three beats: "Share it. Mark it. Fix it."

## Gaps

- No Drop customer quotes; the win scenes grow from public quotes about the problem. Fix with the survey in the course's `collect.md` after launch.
- The philosophical problem is a point of view, not research.
- The transitional CTA needs a public sample drop from a demo account.
