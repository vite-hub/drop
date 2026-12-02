# Competitor brief: Drop

**Status: draft, waits on Maxi's review**

Based on: No ICP yet; the ICP is being written in parallel. The list starts from the founder's brief and from search. Inputs were the homepage and pricing pages of 20 alternatives, their docs where the homepage left a fact open, and `research/data/own-usage.md`, all read 2026-11-30. About 30 review and thread quotes are in `research/data/competitor-reviews.md`. G2, Capterra, Software Advice and GetApp blocked every fetch (403), and Reddit returned no threads, so the review evidence comes mostly from Hacker News, GitHub issues, vendor forums, Trustpilot and Product Hunt, and it is thin. The research skipped the confirm-the-list gate because the founder asked for the documents now. Pages were read through a fetch tool that summarizes, so check each headline quoted here in a browser before it goes on a page.

## The alternatives

| Alternative | Type | What customers say about it |
|---|---|---|
| Claude artifacts (shared, with comments) | Tool, built into the agent | Comments reach Claude in one click, but a commented artifact can't be shared publicly (1 GitHub issue) |
| display.dev | Tool, agent docs workspace | The closest copy of Drop's loop. Launched 1.0 on Product Hunt 2026-11-02; no reviews found |
| Plannotator | Tool, open source, local | "opens the plan on a minimal web page so I can highlight and add comments" (HN); hard to run in Docker (1 HN comment) |
| Vercel Comments (Vercel Toolbar) | Tool, preview hosting | Free and on by default, but "It requires the client to have a Vercel account" (1 forum thread) |
| BugHerd and Marker.io | Tool, website feedback | Both sell rich bug capture plus an MCP server; reviews behind G2 and Capterra were blocked |
| GitHub pull request review | Tool, code review | Where reviewers already are; covers code only (no quotes found) |
| Notion, Google Docs | Doing it themselves | Mermaid, tables and math break on paste; each fix gets copied back into the chat by hand (2 blog posts) |
| Screenshots and copy-paste into chat | Doing it themselves | "if you want to make dozens of corrections, it becomes quite a burden" (blogger, possibly paraphrased) |
| Reading in the terminal and accepting | Doing nothing | "It's hard to review a multi-page plan." (HN) |

Also checked, lighter (see the bottom of this brief): ChatGPT canvas, Cursor cloud agents, Codex cloud, here.now, Stacktree, human-review, mcp-feedback-enhanced, Vibe Kanban, GitHub Gist, Netlify Drawer, Lovable and Bolt share links, tiiny.host, Markup.io, Pastel, Ruttl, Linear, Figma/FigJam, Excalidraw, Loom.

Dropped as irrelevant: none. Loom and Linear are the weakest fit. Loom anchors comments to a timestamp in a video. Linear holds tickets, and the research found no proof that it hosts the agent's plans or pages.

## Claude artifacts

Based on: https://academy.claude.com/tutorials/collaborate-with-your-team-in-claude-artifacts, https://claude.com/pricing, https://github.com/anthropics/claude-code/issues/91701, a third-party blog (https://www.miinideck.com/blog/claude-artifact-comments-not-available-shared-publicly, which sells an alternative), all read 2026-11-30; 1 GitHub issue, no review-site quotes.

- **Promise:** no marketing headline found. The tutorial says: "You can share an artifact and edit it directly with your team, on a page that Claude hosts." Aimed at teams already on Claude. Main claim: outcome.
- **Offer:** sharing comes with the Claude plans. Free $0; Pro $17 a month billed annually ($200/year) or $20 monthly; Max $100 a month; Ultra $200 a month; Team Standard $20 a seat a month annual or $25 monthly; Team Premium $100 annual or $125 monthly, for 2 to 150 people; Enterprise "US$20/seat/month + tax" plus usage, 20 seats minimum, annual. Catches: "People you invite need a Claude account." The tutorial lists whiteboards, sheets and connecting an artifact to your tools under paid plans.
- **Proof:** none on these pages.
- **Customers love:** comments go straight to Claude: "Click **Comment**, click the spot, write the request, and keep **Send to Claude** checked." People with edit access work on it at the same time (tutorial).
- **Customers hate:** a commented artifact can't go public. The tool can read, reply and resolve threads, but it can't delete them, and resolving every thread doesn't lift the block (1 GitHub issue). The third-party blog says only an artifact shared inside the organization takes comments; this is not confirmed on an Anthropic page.
- **Why they switch away:** not found.
- **Their real strength:** it lives where Claude users already work, with no setup, and comments go back to Claude in one click.

> "This Artifact has comments. Delete the comment threads to share it publicly." (error text quoted by a Claude Code user, GitHub issue, 2026-09-03)

> "Resolving them all does not lift the block." (same issue, 2026-09-03)

## display.dev

Based on: https://display.dev, https://display.dev/pricing, https://display.dev/docs, https://display.dev/docs/comments, https://display.dev/docs/limitations, https://display.dev/capture, https://www.producthunt.com/products/display-dev, all read 2026-11-30; no reviews found.

- **Promise:** "Display your work". Subheadline: "The docs workspace for agents and people. Ask any agent to publish a doc, and work on it with your team and clients." Aimed at teams and agencies that use any agent, with pages for product designers, agencies, marketers and software engineers. Main claim: category (docs workspace for agents). Pricing headline: "Never pay for seats."
- **Offer:** Free $0 (1 editor, unlimited viewers and commenters, 3 gated documents, unlimited public documents, 50 MB); Solo "$9/mo · $108 billed yearly" (1 editor, 5 GB); Team "$59/mo · $708 billed yearly" (150 editors, 100 GB); Business "$199/mo · $2,388 billed yearly" (150 editors, 1 TB); Enterprise custom (SAML, DPA, SLA). USD, with EUR available. Trial and guarantee: not shown. Catches: none found; monthly billing isn't shown.
- **Proof:** about 10 customer logos (Customer.io, HighLevel, 6sense, Kogan.com and others); 49 upvotes on its Product Hunt 1.0 launch (2026-11-02).
- **What it does, from its own pages:**
  - People comment on a passage, an element or an area: "drag across up to 1,024 characters to pin a comment to that passage". The agent reads comments over MCP, CLI or API: "Your agent reads the comments and publishes the next version at the same URL, and resolves the threads it answered."
  - The Chrome extension captures a page: "Capture publishes a copy of a page. It never changes the original site."
- **Limits, from its own page:** "Display does not run your code on a server." It has no self-hosted option, no password or expiring links, no live cursors, and artifacts serve only from `<org>.dsp.so`. Signing in is required to post a comment. Outside people comment only in Spaces, with verified accounts.
- **Customers love / hate / switch:** not found (no reviews yet).
- **Their real strength:** the same loop as Drop (any agent, anchored comments, next version at the same URL) as a polished hosted product with flat team pricing and unlimited viewers.

## Plannotator

Based on: https://github.com/backnotprop/plannotator, https://plannotator.ai, docs.plannotator.ai (from search results), HN threads https://news.ycombinator.com/item?id=47624807, https://news.ycombinator.com/item?id=48495970 and https://news.ycombinator.com/item?id=49840054, all read 2026-11-30; 5 HN comments.

- **Promise:** "Plan and code review for your agents." Subheadline: "Annotate Comment × Own your agent plans before they run. Review agent-written code with a full diff viewer. Share with your team." Aimed at developers who use Claude Code, Codex, Copilot CLI, Gemini CLI, OpenCode, Pi and others. Main claim: problem/outcome.
- **Offer:** free and open source (Apache 2.0 or MIT). "Workspaces is the hosted layer for teams", on a waitlist; price not shown.
- **Proof:** 15.8k GitHub stars; more than 100 contributors.
- **What it does:** it opens the plan or a diff in a local browser tab, where you delete, insert, replace or comment on a selection, and the annotations go back to the agent session. To share, "Send a plan as a link. A teammate annotates it, and you import their feedback for your agent." Small shares live in the link itself. Larger ones are encrypted and expire after 7 days. A URL is converted to Markdown before annotation (Jina Reader by default). The share portal can be self-hosted.
- **Customers love:** reviewing a plan in the browser instead of the terminal (3 HN comments).
- **Customers hate:** hard to run from Docker containers and web interfaces (1 HN comment, possibly paraphrased).
- **Why they switch away:** not found.
- **Their real strength:** free and local, works with almost every coding agent, and gives a plan the review it never got in the terminal.

> "It opens the plan on a minimal web page so I can highlight and add comments." (HN commenter, about 2026-03)

> "I ask Claude to write down a markdown file with its plan, then review the plan using plannotator, and then go back and forth." (HN commenter, about 2026-09)

## Vercel Comments (Vercel Toolbar)

Based on: https://vercel.com/docs/comments, https://vercel.com/docs/comments/how-comments-work, https://vercel.com/docs/comments/integrations, https://vercel.com/docs/cli/comments, a Vercel community thread (2025-07-09), and a third-party list of Vercel MCP tools (tryglen.com), all read 2026-11-30; 1 forum thread.

- **Promise:** docs only, no marketing page: "Comments allow teams and invited participants to give direct feedback on preview deployments or other environments through the Vercel Toolbar." Aimed at teams that deploy on Vercel. Main claim: outcome.
- **Offer:** "available on all plans... enabled by default on all preview deployments, for all account plans, free of charge." Catches: "all users must have a Vercel account"; inviting outside people to comment needs Pro or Enterprise (Pro price not read); the toolbar renders on HTML pages only, and production and localhost need the toolbar package.
- **Proof:** none on the docs.
- **Agents:** the `vercel comments` CLI lists, replies to and resolves threads; creating a thread is toolbar-only. A third-party page lists Vercel MCP tools that read and reply to toolbar threads. Comments sync to Slack and become Linear, Jira or GitHub issues.
- **Customers love:** no reviews found that praise it.
- **Customers hate:** reviewers need a Vercel account (1 thread).
- **Why they switch away:** the same poster looked at Userback and MarkUp (possibly paraphrased).
- **Their real strength:** it is already on every preview, free, inside the deploy flow developers use.

> "It requires the client to have a Vercel account, which adds friction." (freelance developer, Vercel community forum, 2025-07-09)

## BugHerd and Marker.io (website feedback)

Based on: https://bugherd.com, https://bugherd.com/pricing, https://bugherd.com/feature/mcp, https://marker.io, https://marker.io/pricing, the Marker.io MCP help article, https://marker.io/mcp-use-case-library/hiyield, all read 2026-11-30. G2 and Capterra blocked, so no independent reviews; only vendor testimonials and search snippets.

- **Promise:**
  - BugHerd: "Getting client feedback on websites – made ridiculously easy". Subheadline: "Your clients can just point, click & comment on a live website. BugHerd grabs the screenshot, captures technical details, and creates a task for your team to manage." Aimed at agencies. Main claim: outcome.
  - Marker.io: "Fix website mistakes before your customers find them." Subheadline: "Website feedback and automated checks in one workflow, so each issue reaches the person who fixes it." Aimed at QA, agencies and product teams. Main claim: outcome.
- **Offer:**
  - BugHerd (USD, excluding tax): Standard $50 a month or $42 billed annually (5 members); Studio $80 or $67 (10 members); Premium $150 or $125 (25 members); Custom by contact. All paid plans include unlimited client users and projects, and the MCP. Trial 7 days (MCP page). No free plan found.
  - Marker.io: Starter $39 a month billed annually or $59 monthly (3 members, 10 projects); Agency $99 or $129; Team $149 or $199 (15 members); Business custom, yearly only; a monitoring add-on at $39 a month. 15-day trial, no card. No free plan.
- **Proof:** BugHerd shows "350k+ users", "10k+ companies", 4.8/5 on G2 (140+ reviews) and 4.7/5 on Capterra (60+). Marker.io shows "Trusted by 5,000+ teams" and logos (AstraZeneca, L'Oréal, The Washington Post and others).
- **Agents:** both ship an MCP server that reads comments, screenshots and browser details and updates the tasks. Marker.io's has 33 tools and also reads console logs and network requests.
- **Customers love:** less time per fix: "BugHerd probably saves us at least 3-4hrs per week." (web development director, vendor testimonial).
- **Customers hate:** price, and the cost per member (search snippets only, not verbatim, no counts).
- **Why they switch away:** not found.
- **Their real strength:** bug reports full of context (screenshot, browser, console, selector) that land in the team's tracker, with clients commenting at no seat cost on BugHerd.

## Doing it themselves

- **What they do:**
  - Paste the agent's plan or report into Notion or Google Docs to share it, then copy each comment back into the chat.
  - Screenshot a preview and paste it into the chat with "fix this".
  - Ask the agent to write the plan to a Markdown file and read it in the editor.
  - Rely on GitHub PR line comments for code only.
- **What it costs:**
  - Every correction goes through a person who copies it into the chat by hand: "if you want to make dozens of corrections, it becomes quite a burden" (blogger, possibly paraphrased).
  - Rich output breaks on paste. Notion "does not render Mermaid diagrams" (vendor blog), and in Google Docs "Math equations (LaTeX) render as raw LaTeX syntax" (vendor blog).
  - Two copies drift apart: "any edits in Google Docs don't automatically sync back" (blogger, possibly paraphrased).
  - Time per round: no numbers found. Assumption, to confirm with Maxi: 5–15 minutes per review round, spent moving text and screenshots between tools.
- **Why they stick with it:** the tools are already paid for and the team already lives in them. Notion's and Linear's homepages now lead with agents ("A shared brain for your team and agents"; "The product development system for teams and agents"), and the Notion MCP can create pages and read comments.

## Doing nothing

- **What it costs:** the plan is read in the terminal, or not at all, and accepted. "It's hard to review a multi-page plan." (HN commenter). Teammates never see the plan, so their objections come after the code exists. In the founder's own usage, about 1 in 8 sampled docs gets a comment, and the team Drop shows several drops with 2–4 signed-in viewers and no comments. Even with a review tool, many people read and don't write (own-usage).
- **Why they don't change:** plan mode costs nothing and blocks edits until you approve. Reviewing in another tool is one more step. Some developers don't read the output at all: "I don't generally read the code that comes out" (HN commenter, possibly paraphrased).

## What everyone already claims

- **The agent reads the comments and publishes the next version:** display.dev, Claude artifacts, Plannotator, Stacktree. On the reading side, BugHerd, Marker.io and Vercel also have it through MCP or CLI. Drop's homepage FAQ ("How is this different from a gist") answers with this claim. It still beats doing it themselves, but it no longer sets Drop apart from tools.
- **Comment on the exact spot:** every website feedback tool, display.dev, Claude artifacts, Plannotator, GitHub, Vercel.
- **Works with any agent (Claude Code, Codex, Cursor, ChatGPT):** display.dev, Plannotator, BugHerd, Marker.io. Notion, Linear and Figma all have MCP servers.
- **One link, always the latest version:** display.dev, Stacktree, here.now.
- **Share with your team:** all of them.
- **One command, sign in through the browser, no API key:** Stacktree, Marker.io (OAuth), display.dev.

## Gaps

| Gap | Evidence | Does the product close it? |
|---|---|---|
| People outside the account can comment. Guests can't comment on a link without signing up for the vendor or being in the same org | Claude artifacts ("People you invite need a Claude account"; a commented artifact can't go public), Vercel (Vercel account required; outside commenters need Pro), display.dev (signing in required to post), Cursor cloud agents (same team only). 4 competitors, from their own docs. Reviews thin: 1 Vercel thread, 1 Claude issue, 1 Cursor forum post | Yes: the "Public, anyone comments" setting lets anyone with the link comment, guests included (`content/docs/review.md#sharing`). To confirm with Maxi |
| One product for the plan and the running site. Agent-doc tools review documents only, or a static copy of a site. Site-feedback tools review only a live site and host nothing | display.dev's Capture "publishes a copy of a page"; Plannotator converts a URL to Markdown; Claude artifacts host only what Claude makes; Vercel, BugHerd and Marker.io review only deployed sites. 6 competitors, homepages and docs. No customer quote asks for it in these words | Yes: Drop supports docs, apps, files and boards, plus live site reviews. Each gets its own link and the agent reads each separately (`features.md`). To confirm with Maxi |
| Run it in your own account. The hosted agent-review tools can't be self-hosted | display.dev ("no self-hosted option", own limitations page), Claude artifacts, Vercel Comments, BugHerd, Marker.io, Stacktree: no self-host offered. 6 competitors, homepages and docs. Plannotator is the exception: its share portal can be self-hosted, but it doesn't host the work for others. No customer quote yet; the ICP should say if buyers ask | Yes: Cloudflare, Vercel, Netlify, Deno Deploy or your own server. Team mode defaults to team sharing; the operator sets network access, sign-in restrictions and public-link policy separately. To confirm with Maxi |
| Rich output survives. Mermaid, math, tables, HTML and apps render as made | Notion (no Mermaid), Google Docs (tables collapse, LaTeX raw), GitHub Gist (source only). Only the do-it-themselves group; display.dev and Claude artifacts render rich output | Yes (`features.md`: Markdown with Mermaid, math, charts; HTML with its own scripts; apps). It only beats doing it themselves |
| No per-seat price | Per-member cost appears in complaints about Markup.io (4 of 5 recent Trustpilot quotes are about price), Marker.io and BugHerd (snippets), and display.dev's pricing headline is "Never pay for seats." | No. Drop charges $9 per member a month from 3 people self-hosted. The offer step should compare: 10 members cost $90 a month on Drop and $59 a month on display.dev Team. Open gap, not a claim |

Weaknesses of single competitors, not category gaps: display.dev has no live cursors or password links; Claude artifacts work only with Claude; Plannotator links expire after 7 days and run on the developer's machine; BugHerd and Marker.io have no free plan.

## The sentence

Candidates, for Maxi to choose or rewrite. None is chosen yet.

1. > Better than using Claude artifacts for the plan and Vercel Comments for the preview: review both in Drop, with a link for each and the same agent reading both sets of comments.

   Sameness test: passes test 1. display.dev reviews only a captured copy of a site, BugHerd and Marker.io host no plans, and Claude artifacts review no live site. It is provable (test 2: show two review links and one `read_drop` call per link) and about substance (test 3). It gives up something (test 4): teams that only want a plan reviewer get more than they need. It risks test 5: "live preview site" is clear to developers but not to a product owner.

2. > Better than Claude artifacts and display.dev when you need guest feedback: choose 'Public, anyone comments' and your agent can read those threads too.

   Sameness test: passes test 1 against the agent-doc tools (both require an account). It is weaker against the site-feedback tools: Lovable lets guests comment on previews, and BugHerd clients comment without a paid seat. Provable (test 2). It gives up something (test 4): teams that need every commenter identified would turn the setting off. Customer demand isn't proven yet; only 3 thin complaints.

3. > Better than display.dev when you need to run it in your own Cloudflare, Vercel or Netlify account and set your own access controls.

   Sameness test: passes test 1 against every hosted tool. Plannotator self-hosts only its share portal. Provable (test 2: the self-host guide). It gives up something (test 4): it is better for teams with data rules and worse for people who want zero setup. No customer quote yet asks for it, so it should wait for the ICP before it heads anything.

Rejected: "Better than pasting into Notion because the agent reads the comments and publishes the next version." It fails test 1: display.dev, Claude artifacts and Plannotator all say the same on their sites.

Proof needed (step 4): a recording of the agent reading two review links, publishing a doc revision and resolving the site thread after the fix is deployed; a drop set to 'Public, anyone comments' that a guest comments on; a team running its own Drop (without naming the company); counts from own-usage (drops per day, site reviews of PR previews).

## Also checked (lighter)

| Alternative | What it is, and the fact that matters | Source, read 2026-11-30 |
|---|---|---|
| ChatGPT canvas, shared links | Not verified from OpenAI (help page 404). A competitor's blog says shared canvases open "inside ChatGPT's own chrome" and that canvas left GPT-5.5 Instant and Thinking on 2026-05-28. No route found for an agent to read comments | https://display.dev/blog/share-chatgpt-canvas |
| Cursor cloud agents | Teammates in the same Cursor team steer one agent from Slack, Linear or GitHub and "open a shared agent URL to view its conversation, code changes, and artifacts." No anchored comments on the output found | https://aiweekly.co/alerts/cursor-makes-cloud-agents-multiplayer-across-slack-and-trackers, https://forum.cursor.com/t/collaborate-with-the-team-on-agents/165248 |
| Codex cloud | Docs redirected away from openai.com; sharing and comments not confirmed | not reached |
| GitHub PR review, Copilot | Line comments on code; Team $4 a user a month, Enterprise $21; Copilot Pro $10, Pro+ $39, Max $100 a user a month. Code only, no plans, pages or apps | https://github.com/pricing, https://github.com/features/copilot/plans |
| here.now | "Instant web hosting for AI agents." Anonymous sites last 24 h; Free $0; Hobby $4 a month; Developer $20 a month; version history. No comments mentioned | https://here.now, https://here.now/pricing.md |
| Stacktree | "The publish primitive for Claude Code." Agents read reviewer feedback with `list_feedback` and replace the page at the same URL; 3 free pages that last 7 days; paid price not shown | https://stacktr.ee/claude-code |
| human-review | Open source (MIT, 1.5k stars), local only: comments on local HTML and Markdown go to the agent; no sharing | https://github.com/petergyang/human-review |
| mcp-feedback-enhanced | MCP server for a single user's feedback checkpoint (MIT, 3.7k stars); no hosting, no other reviewers | https://github.com/Minidoracat/mcp-feedback-enhanced |
| Vibe Kanban | Agent board with inline diff comments sent to the agent (28.9k stars); its page says it is "sunsetting" | https://github.com/BloopAI/vibe-kanban |
| GitHub Gist | Secret gists open for anyone with the URL; source files, not rendered pages | https://docs.github.com/en/get-started/writing-on-github/editing-and-sharing-content-with-gists/creating-gists |
| Netlify Drawer | Reviewers "annotate directly on previews with screenshots and comments"; previews free and unlimited; no agent reading of comments found | https://www.netlify.com/platform/core/deploy-previews/ |
| Lovable, Bolt | Guests can comment on Lovable previews; Bolt sends a pinned comment to its own agent. Only for apps built inside them | search results (docs.lovable.dev, support.bolt.new) |
| tiiny.host | "The simplest way to share your work online"; pricing not shown | https://tiiny.host |
| Markup.io | "A better way to collaborate"; Pro $79 a month, Business $499; Trustpilot 3.7/5 on 150 reviews, recent ones about price rises; no agent access found | https://markup.io, https://uk.trustpilot.com/review/markup.io |
| Pastel | "Get client approval on your websites 4.7x faster"; "Pastel for AI agents - Let Cursor, Claude, or ChatGPT act on feedback for you"; pricing page 404, so prices not shown | https://usepastel.com |
| Ruttl | "One tool for all types of website feedback"; free plan with unlimited guests; Pro $18 a month per user; no agent access found | https://ruttl.com/pricing |
| Notion | "A shared brain for your team and agents." Plus €9.50, Business €19.50 a seat a month; official MCP creates pages and reads comments; no HTML hosting; no Mermaid | https://notion.com/pricing, https://developers.notion.com/docs/mcp |
| Google Docs | Free with a Google account (not verified on a page); comments created through the API don't anchor to content; Markdown pastes badly | https://developers.google.com/workspace/drive/api/guides/manage-comments |
| Linear | "The product development system for teams and agents." Free; Basic $10, Business $16 a user a month (annual); MCP reads and creates comments on issues | https://linear.app/pricing, https://linear.app/docs/mcp |
| Figma / FigJam | "Build with the full-stack creative canvas." Professional Full seat $16, Collab $3 a month; MCP reads comment threads and writes to the canvas | https://figma.com/pricing, https://developers.figma.com/docs/figma-mcp-server/ |
| Excalidraw+ | "Online Whiteboard made simple." Free; Plus $6 a month per user; the official MCP draws diagrams but isn't shown reading comments | https://plus.excalidraw.com/pricing |
| Loom | "One video is worth a thousand words." Business $18, Business + AI $24 a user a month; comments anchor to a timestamp; Loom tools through the Atlassian MCP | https://atlassian.com/software/loom/pricing |

## Sources

All read 2026-11-30.

- https://academy.claude.com/tutorials/collaborate-with-your-team-in-claude-artifacts
- https://claude.com/pricing
- https://github.com/anthropics/claude-code/issues/91701
- https://www.miinideck.com/blog/claude-artifact-comments-not-available-shared-publicly
- https://display.dev, https://display.dev/pricing, https://display.dev/docs, https://display.dev/docs/comments, https://display.dev/docs/limitations, https://display.dev/capture
- https://www.producthunt.com/products/display-dev
- https://display.dev/blog/share-chatgpt-canvas
- https://github.com/backnotprop/plannotator, https://plannotator.ai
- https://news.ycombinator.com/item?id=47624807, https://news.ycombinator.com/item?id=48495970, https://news.ycombinator.com/item?id=49840054
- https://code.claude.com/docs/en/permission-modes.md
- https://vercel.com/docs/comments, https://vercel.com/docs/comments/how-comments-work, https://vercel.com/docs/comments/integrations, https://vercel.com/docs/cli/comments
- https://community.vercel.com (thread 15661, 2025-07-09)
- https://bugherd.com, https://bugherd.com/pricing, https://bugherd.com/feature/mcp
- https://marker.io, https://marker.io/pricing, https://marker.io/mcp-use-case-library/hiyield
- https://aiweekly.co/alerts/cursor-makes-cloud-agents-multiplayer-across-slack-and-trackers
- https://forum.cursor.com/t/collaborate-with-the-team-on-agents/165248
- https://github.com/pricing, https://github.com/features/copilot/plans
- https://here.now, https://here.now/pricing.md
- https://stacktr.ee/claude-code
- https://github.com/petergyang/human-review, https://github.com/Minidoracat/mcp-feedback-enhanced, https://github.com/BloopAI/vibe-kanban
- https://www.netlify.com/platform/core/deploy-previews/
- https://markup.io, https://uk.trustpilot.com/review/markup.io, https://usepastel.com, https://ruttl.com/pricing
- https://notion.com/pricing, https://developers.notion.com/docs/mcp, https://markdowntools.com/blog/markdown-for-notion-what-actually-works
- https://developers.google.com/workspace/drive/api/guides/manage-comments, https://docs.unmarkdown.com
- https://linear.app/pricing, https://linear.app/docs/mcp
- https://figma.com/pricing, https://developers.figma.com/docs/figma-mcp-server/
- https://plus.excalidraw.com/pricing
- https://atlassian.com/software/loom/pricing
- https://hannahstulberg.substack.com (Claude Code to Notion post)
- Not reached: G2, Capterra, Software Advice, GetApp, Reddit, Codex and Cursor docs (redirected), OpenAI help, Pastel pricing.
