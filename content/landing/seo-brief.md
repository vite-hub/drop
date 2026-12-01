# SEO brief: Drop

**Status: draft**

Based on: `product.md`, `pages/homepage/brief.md`, `research/icp.md` (Pain, Objections, In their words), `competitors.md`, `story.md`. Data from OpenSEO (DataForSEO), US, English, pulled 2026-12-01: volumes and difficulty for 100 candidates, keyword ideas for 5 seeds, 12 Google SERPs, and 2 prompts asked to ChatGPT and Perplexity. OpenSEO's SERP rows hide the ranking domains, so the domains below come from a web search the same day. Candidates, SERPs and AI answers are in `research/data/seo-keywords.md`. No Search Console data.

Social traffic still feeds the homepage, so the hero keeps the film's promise. This brief covers the title tag, the meta description and the FAQ, which search and AI assistants read.

## How to use this brief

- The **primary keyword** goes in the title tag and the meta description. The homepage URL stays `/`. On the page it appears once, where a customer would say it. It never bends a headline.
- Every question under **Questions** gets a plain answer on the page: the FAQ, or a sentence or two in the section that covers it. The page has fixed sections, so no question gets a section of its own.
- A synonym ("website annotation tool", 110/mo, KD 20; or "visual feedback") goes on the page once, where it reads naturally, often in an FAQ answer.
- Refresh the numbers in June 2027, or when the new homepage goes live.

## Keywords: homepage

**Primary:** website feedback tool — 210/mo (DataForSEO, US, Dec 2026), difficulty 18, commercial (DataForSEO says informational, but the SERP is tool pages and "best tools" lists, and the CPC is $33.36)
Why: it is the only reachable term with buyer intent that Drop answers honestly (comments pinned to the exact spot on a live page or preview). The agent-shaped terms ("claude artifacts alternative", "share claude code plan", "comment on html prototype") get 10 searches a month or fewer. Those people don't search a category yet; they ask the problem, which the questions below cover. The term covers only the UI half of Drop. Plans and docs have no searched term, so the FAQ carries them.

## Questions

| Question | Source | Found | Who answers it today | Shape of the winning answer |
|---|---|---|---|---|
| "How do I share an HTML file as a link?" | ICP: Pain (R26) | searched, 170 + 50/mo, KD 0 | sharehtml.org, htmlshare.net, htmlviewer.io; AI Overview: yes | how-to in 2–3 steps, why email breaks it |
| "How do I share a Claude artifact or Claude Code output with people outside Claude?" | ICP: Trigger moments (G17) | searched, 70/mo, KD 0 | support.claude.com, code.claude.com, codecademy.com; AI Overview: yes | how-to by plan, with the catches |
| "How do I review a Claude Code plan before it runs?" | ICP: Pain (H01) | asked ("claude code plan mode" 2,400/mo) | imarkmd.com, inplan.ai, mindstudio.ai; AI Overview: yes | how-to: write it to a file, open it, comment inline |
| "How do I give my coding agent feedback on a UI without pasting screenshots?" | ICP: Pain (G01, R14) | asked | github.com (ui-review), twiced.de, patchrooms.com; AI Overview: yes | list of tools with one line each |
| "Can my agent read the comments my team leaves on a preview deployment?" | ICP: Pain (V03, V04) | asked | vercel.com changelog, community.vercel.com, capy.ai; AI Overview: yes | yes/no, then the command |
| "What is the best website feedback tool for AI coding agents?" | Category | asked | ChatGPT names Symu, Perplexity names Marker.io; Drop not named | named pick, then 3–4 reasons |
| "Which tool lets my team comment on a plan or prototype so the agent fixes it?" | ICP: In their words (R27) | asked | ChatGPT names Crit, Perplexity names Plannotator; Drop not named | named pick, then how the loop works |
| "What is a website feedback tool?" | Category | searched, 210/mo | ruttl.com, jotform.com, marker.io; AI Overview: yes | one-sentence definition |
| "Do reviewers need an account or an extension to comment?" | ICP: Objections (V06, R22) | asked | not checked | yes/no, then what the reviewer does |
| "What happens to a comment when the page changes?" | ICP: Objections (V08) | asked | not checked | one or two sentences |
| "Does it work with Claude Code, Codex and Cursor?" | competitors.md: What everyone already claims | asked | not checked | list of agents and the one setup line |
| "How is this different from a Markdown file in my repo?" | ICP: Objections (R07) | asked | not checked | one contrast: someone else comments |
| "Is it free, and what happens when I hit the limit?" | ICP: Objections (T02) | asked | not checked | price range, then the limit |
| "Do my links expire or get deleted?" | ICP: Objections (T02) | asked | not checked | the rule in one sentence |
| "Can I host Drop myself?" | brief.md: Offer | asked | not checked | yes, where, and the price |
| "Can someone approve a plan, not only resolve comments?" | ICP: Objections (R23) | asked | not checked | honest no, then what to do instead |

## Gaps

- **AI assistants don't name Drop.** Both prompts got an answer from a newer, single-purpose tool (Crit, Symu, Plannotator, Marker.io). Plain FAQ answers on the homepage help. Pages that answer one question each help more (next point). So does a listing in the official MCP registry, which is an outward action and needs the founder's OK.
- **The homepage can't hold the bigger terms.** These deserve their own pages after launch, each with a reachable difficulty: "free html hosting" (1,300/mo, KD 0, commercial), "claude code plan mode" (2,400/mo, KD 17), "claude code mcp" (1,900/mo, KD 1), "how to share claude artifacts" (70/mo, KD 0), "bugherd alternatives" (40/mo, KD 0, CPC $44).
- **No Search Console.** Add drop.vitehub.dev to Search Console and export the queries to `research/data/` once a month; they replace these estimates.
- **One country.** Only US English was pulled. Add another market if the launch posts bring visitors from elsewhere.
- **Seven questions have no SERP check** ("not checked"). They come from the ICP objections, so the FAQ answers them in any case.
