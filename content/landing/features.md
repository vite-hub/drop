# Features: Drop

Based on: the docs in `content/docs/` (features, agents, review, sites, extension, index), `app/pages/index.vue` and `app/pages/pricing.vue`, `shared/quotas.ts`, `server/mcp/tools/`, `skills/vitehub-drop/references/blocks.md`, the live site at https://drop.vitehub.dev (2026-11-30), and how drop.vitehub.dev and a team Drop are used today (see `research/findings.md`). Not checked: the store listings of the extension.

| Feature | What it does | Plan | Status | Source |
|---|---|---|---|---|
| Connect your agent | Add one MCP URL to Claude Code, Codex, Cursor, VS Code, Claude, ChatGPT or any MCP client; it signs in through your browser, with no API key to paste. Claude Code and Codex also get a plugin. | all | live | `content/docs/agents.md` |
| Docs | Your agent drops a plan, report or explainer as Markdown (tables, Mermaid, math, charts, tabs, diffs and every comark-ui block) or as an HTML page that runs its own scripts in a sandbox; up to 30 images in one publish. | all | live | `content/docs/review.md#docs`, `skills/vitehub-drop/references/blocks.md` |
| Apps | A folder of static files with an `index.html`, or a built `dist/` as one archive, runs full screen at the link on its own origin; up to 1,000 files and 25 MiB (300 files and 10 MiB on Free). Slidev decks get presenter view. | all | live | `content/docs/review.md#apps` |
| Files | Upload or drop images, PDFs (comment on a page), videos (comment on a frame) and spreadsheets (read-only grid, one tab per sheet). | all | live | `content/docs/index.md#drops`, `content/docs/review.md` |
| Boards | Excalidraw boards for flows and sketches; agents add and move items and see the board as an image; people comment like on any drop. | all | live | live homepage, `server/mcp/tools/edit_board.ts`, `view_board.ts` |
| Comments on the exact spot | Select a sentence, click a spot in an image, drag a box over part of a page, or draw with Marker. Threads remain accessible when a doc revision removes the selected text or a live site changes the pinned element, even if the pin is gone. Suggest edits on a Markdown doc. | all | live | `content/docs/review.md#comments`, `content/docs/sites.md#read` |
| The agent reads your feedback | The agent reads a drop's open comments, replies and resolves what it fixed. **Copy feedback for your agent** copies the comments as Markdown for an agent that isn't connected. | all | live | `content/docs/review.md#comments` |
| Questions and polls in a doc | An agent asks a quiz question or a poll inside a doc; you pick an answer (and add a note) and the agent reads every answer with `read_drop`. | all | live | `skills/vitehub-drop/references/blocks.md#quizzes` |
| Versions | Docs keep numbered versions, diffs and open threads at the same link. Apps can be republished there but keep only the latest file set. Site fixes deploy through their own host, not through Drop. | all | live | `content/docs/review.md#versions`, `content/docs/sites.md#read` |
| Sharing | Before any folder sharing applies, personal drops default to Only me. Team and Team can edit are only available in a team context, where drops default to Team. Team can edit grants edit access to Markdown docs and to Markdown in team-editable folders, not apps or site reviews. Live editing also requires Drop to run on Cloudflare or a VPS. Where public sharing is enabled, Public link lets anyone view but requires sign-in to comment; Public, anyone comments enables guest comments. | all | live | `content/docs/review.md#sharing`, `nuxt.config.ts` |
| Edit together | On Cloudflare or a VPS, teammates with edit access work in the same Markdown draft with live cursors; **Publish** makes it the next version. HTML docs and apps stay review-only. | all | live | `content/docs/features.md#edit`, `nuxt.config.ts` |
| See who's here | Faces next to Share and live cursors on a doc, an app or a reviewed site when Drop runs on Cloudflare or a VPS. | all | live | `content/docs/features.md#presence`, `nuxt.config.ts` |
| Review a live site | Point a site review at your preview deploys; reviewers press Comment on the running page and drag a box; the note lands in Drop with a screenshot and your agent fixes the page. Works through a script in preview builds, a bookmarklet, or the site in a frame inside Drop. Includes Measure (sizes, spacing, distances) and Related links. | all | live | `content/docs/sites.md` |
| Nuxt module | `@vite-hub/drop` loads review.js in a Nuxt site and names the build of a preview so Drop finds its pull request. | all | live | `packages/nuxt/package.json` |
| Browser extension | Puts the review toolbar (Comment, Highlight, Measure) on any website in Chrome or Firefox, without a script on the site; notes go to a review of that site or to your private notes. | all | live (store listings 0.1.0); beta channel | `content/docs/extension.md` |
| PR evidence | A skill that makes before/after screenshots with hand-drawn marks, drops them, and comments the link on the pull request. | all | live | `content/docs/agents.md#skill` |
| Prototypes | A skill that builds several different versions of a UI on one canvas, side by side and live, for people to comment on and pick. | all | live | `content/docs/agents.md#skill` |
| Skills | Skills come with the server (vitehub-drop, pr-evidence, review-folder, handoff, prototype, data-explorer, wrapped, code-along, show-me, learning, skill-hub); `npx skills add` installs them into agents that don't load skills over MCP; an admin can switch one off. | all | live | `content/docs/agents.md#skill` |
| Folders agents follow | A folder's description says what goes in it and how to write it; agents read it before they publish and put the drop where it fits. Team folders on a team Drop. | all | live | `content/docs/features.md#folders` |
| Search | ⌘K finds drops by title, file name, link or words inside docs, and makes new drops. | all | live | `content/docs/features.md#search` |
| Pinned | Pin the drops you come back to; the Drops page opens there. | all | live | `content/docs/features.md#pinned` |
| Code images | The agent turns a snippet into a highlighted, framed image for a pull request or a post. | all | live | `content/docs/features.md#code-images` |
| Interactive figures | A doc embeds an HTML drop (a demo, an animated figure) that runs in its own sandbox. | all | live | `content/docs/features.md#interactive-drops` |
| Lifetimes and the Trash | Each drop lives 14 or 30 days after anyone last opened it, or never expires; expired drops wait 15 days in the Trash. | all | live | `content/docs/features.md#lifetime` |
| Links | A drop links to the pull request and preview it belongs with, with each site's icon. | all | live | `content/docs/features.md#links` |
| Views | The owner sees how often people and agents opened a drop: signed in, anonymous, by agents. | all | live | `content/docs/features.md#views` |
| Run your own Drop | Deploy to Cloudflare, Vercel, Netlify, Deno Deploy or your own server. Team mode defaults to team sharing; it doesn't restrict network access. Configure a member allowlist separately from public links. On team Drops, new public links expire after seven days by default. `DROP_PUBLIC_LINK_DAYS=0` prevents explicitly setting a public share. Existing public shares keep their original expiry or stay open if they have none. Even new drops can inherit public access from an already-public folder. To revoke public access immediately, remove every active public share on the drop and its ancestor folders. | Free for 1–2 people, Team from 3 | live | `content/docs/self-host/`, `app/pages/pricing.vue` |
| Teams on drop.vitehub.dev | A team on the hosted Drop: shared folders and members; the Team plan bills through Stripe with a 14-day trial. | Team | built, billing off on drop.vitehub.dev | `server/utils/teams.ts`, `/api/pricing` answers 404 on drop.vitehub.dev |
| Console | Admins manage accounts and sessions and look through storage, KV, the database, env and schedules in the ViteHub Console. | all | live | `content/docs/index.md#roles` |

## Integrations

- Claude Code, Codex, Cursor, VS Code, Claude, ChatGPT, Microsoft 365 Copilot and any MCP client: publish, read and reply over MCP (`content/docs/agents.md`)
- GitHub: PR evidence comments its link on the pull request; links show a pull request's repository and number (`content/docs/features.md#links`)
- Preview deploys (Vercel, Netlify, Cloudflare, any host): site reviews on `https://*.preview…` patterns (`content/docs/sites.md`)
- Slidev: decks run as apps with presenter view (`content/docs/review.md#apps`)
- Executor and the skills CLI: skills reach agents as tools or installed files (`content/docs/agents.md#skill`)

## Limits

- Drop hosts no server code: an app with API routes, sign-in or a database is reviewed as a site, not uploaded (`content/docs/review.md#apps`)
- Live editing works on Markdown docs only and requires Drop to run on Cloudflare or a VPS (`content/docs/features.md#edit`, `nuxt.config.ts`). Teams can still leave comments on Vercel, Netlify and Deno Deploy.
- Free plan: 50 drops, 100 MiB, 1,000 writes a month, 10 kept forever at once; Pro: any number of drops, 1 GiB, 10,000 writes (`content/docs/index.md#plans`, `shared/quotas.ts`). A new account on drop.vitehub.dev gets Free (the live `/agents.md` lists Free's limits, 2026-11-30); Pro is set by hand.
- Public links on a team Drop close after 7 days by default (memory: sharing model)
- Code image links last five minutes (`content/docs/features.md#code-images`)
- A self-hosted team of 3 or more needs a license at $9 per member a month, bought by email (`app/pages/pricing.vue`)
- Differs: the homepage says "Free for one or two people" under drop.vitehub.dev, but drop.vitehub.dev has no paid plan and no member cap today (`/api/pricing` → 404). Waits on Maxi at the offer step.
