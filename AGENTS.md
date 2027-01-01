# Drop

## Browser support

**The support floor** is the latest two Chrome and Firefox releases plus the current and previous Safari major (27.2 and 27.1 as of November 2026). It's the same floor as comark-ui's.

- **Use a feature directly** when [webstatus.dev](https://webstatus.dev) shows it in every browser of the floor, with no feature check or fallback.
- **When a browser of the floor lacks it** and the page still works without it, use it under `@supports`, with no fallback.
- **When the page breaks without it**, keep the JavaScript, or load a polyfill behind a feature check from bundled app code. Never inline one in the frame scripts (`shared/plan-runtime.ts`, `shared/doc-header.ts`, `shared/review-script.ts`) and never load one from a CDN.
- **Dates** need no library: format with `Intl`. Temporal waits until stable Safari ships it; then load `temporal-polyfill/global` through a dynamic import.
- **In plain-DOM code**, prefer `popover` with `popovertarget`, `<dialog>` with `showModal()`, `<details>`, and CSS anchor positioning to hand-written Escape, outside-click, focus and placement code. Vue components live in `app/components/ui`. Use ViteHub UI for shared product components, UI SDK for headless controls and Reka UI for positioning and focus in overlays.

## UI rules

Reach for the shared part first (`app/components/ui`, `EmptyState`, `PageShell`), then these values. Colors come from `shared/theme.css` and sizes from Tailwind's scale.

- **Box on a page:** `rounded-lg border border-default`, with `p-4` when it holds content.
- **Card alone on a screen**, such as sign-in: `rounded-xl border border-default bg-default p-6`.
- **Floating surface** (menu, popover, dialog): `floatingPanel` in `app/utils/controls.ts`, with its own radius. Menus pad `p-1`.
- **Menu, select and palette rows:** `menuRow`, beside `floatingPanel`. The highlighted row is where Enter goes, so it looks the same everywhere.
- **Edges:** `border-default` groups things. `accented` marks a value someone can change: inputs, selects, checkboxes, radios.
- **Focus:** the rule in `shared/ui.css` draws it, so add no classes. Where a parent clips it, use `outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-inverted`. Text fields darken their border instead.
- **Disabled:** `opacity-50` and `cursor-not-allowed`.
- **Rows in a `divide-y` box:** `px-4 py-3` on a page, `px-3 py-2.5` in a dialog, popover or narrow card. Links use `hover:bg-muted`.
- **Nothing to show:** a whole empty view uses `EmptyState`, which says what to do next. An empty section gets one `text-sm text-muted` sentence and no box.
- **Small text:** `text-sm` (14 px) for body text and controls, `text-xs` (12 px) for details, `text-2xs` (11 px) only for key hints, initials, pin numbers and `label-mono`. Nothing is smaller, so a circle of 20 px or less shows one initial. Document text keeps its own 15 px.
- **Section headings:** `label-mono` above a list of things, `text-sm font-medium text-highlighted` above settings someone can change.
- **Page titles:** `text-lg` or larger is always `font-semibold tracking-tight`.
- **Icon sizes:** `size-3.5`, `size-4`, `size-5` or `size-6`. Use 3.5 beside 12 px text, 4 beside 14 px.
- **Link and edit icons:** `arrow-right-up` goes to another site, `external-link` opens what is on screen in a new tab, `arrow-right` moves within Drop, `edit-2` renames, `pencil` edits.
- **Spacing:** gaps of 1, 1.5, 2, 3, 4 or 6. Form fields `space-y-4`, page sections `mt-8`, page padding from `PageShell`.

The landing page, `DropPreview` and `brainless` draw mock-ups at their own scale, so these rules skip them.

## ViteHub first

Drop runs on ViteHub. Before writing auth, migrations, storage, realtime, skills, logging, rate limits, deploy or env code, look for the ViteHub built-in in [vitehub.dev/docs](https://vitehub.dev/docs). Start from [vitehub.dev/llms.txt](https://vitehub.dev/llms.txt), open the raw page for the feature, such as `https://vitehub.dev/raw/docs/blob.md`, and check it against the types in `node_modules/vite-hub/dist`.

- **When ViteHub falls short**, fix it in [vite-hub/vitehub](https://github.com/vite-hub/vitehub) and move Drop onto the fix.
- **A workaround Drop needs meanwhile** names its issue in a comment, `// Workaround: vite-hub/vitehub#NNNN`, so the next ViteHub bump finds it.
- **Before pushing**, run `pnpm run doctor`, which includes ViteHub's rules. Plain `pnpm doctor` is pnpm's own install check.
- **Drop's MCP server is not ViteHub's.** `server/mcp/tools/**` and `server/mcp/prompts/**` use `defineMcpTool` and `defineMcpPrompt` from `nitro-mcp-toolkit`, and `server/mcp/index.ts` registers each one by hand. ViteHub's `vite-hub/mcp` docs use the same folder names, but their tools don't work here.

## Inbox operations

- **Each Inbox capability is defined once**, as a [whocalls](https://github.com/words-with-agents/whocalls) operation in `server/utils/inbox-operations.ts`: kind, valibot input, the MCP tool name, and a `report` sentence for writes. `server/api/inbox/*` routes call it with `callInbox`, and `server/mcp/tools/*.ts` (`inbox_*`, `notify_user`) build their tool from it with `inboxTool`. A tool still registers by hand in `server/mcp/index.ts`.
- **A new Inbox route, tool or `scripts/inbox.mjs` command** goes in `COMMANDS` or the registry first. `test/inbox-interfaces.test.mjs` reads every `server/api/inbox` route, every tool that reaches the Inbox code, every script command and the UI calls, and fails when one reaches no operation or an operation misses an interface without an `exclude` reason.

## Extension captures

- **A change to how the extension copies a page** runs `node harness/fidelity.mjs` and `node harness/fidelity.mjs firefox` from `packages/extension` after `pnpm build:e2e`. They compare each fixture page with its saved copy pixel by pixel. A video without a poster, read in a hidden tab, is the one known difference.
- **Linked pages load in hidden tabs, which paint no frames.** `entrypoints/frames.content.ts` tells their observers and frame callbacks to run once, so content that appears on scroll is in the copy.
- **`lib/scenes.ts` scrolls the page once and records which attributes change where**; the copy replays them. `lib/drawings.ts` photographs canvases that read as blank, only in the tab the person has open.

## Library ownership

Use an existing library API first. When a bug reproduces outside this app in a library primarily authored by onmax, add a regression test and fix it in the library. Improve an existing owner PR or open one, then pin and verify the consumer. Link the changes where visibility allows.

## Migrations

- **A migration that copies rows into another table carries the source row's author** (`user_id`, `owner_id`, `author_id`, `created_by`, `agent`), never a literal `NULL`. Its test seeds a row with an author and asserts the copy has it. Applied migrations are never edited.
- **`inbox_messages.access_role` and `access_state` are unused** since personal invitations were removed. `DROP COLUMN` counts as data loss in ViteHub's migration check, which refuses the migration on every existing database until someone approves it, so the columns stay in the schema.
- **`drops.public_until` is unused** since public links stopped closing by themselves. `DROP COLUMN` counts as data loss in ViteHub's migration check, which refuses the migration on every existing database until someone approves it, so the column stays in the schema and new rows set it to `null`.
- **`drops.agent_project` is unused** since agent sessions were replaced by the drop's chat. Production migrates before the new Worker is live, and `DROP COLUMN` counts as data loss, so the column stays and new rows set it to `null`.
- **The `drop_agent_sessions` table is unused** and nothing writes to it since the same change. Its old triggers fed it from `drops`, so ViteHub counts dropping or emptying it as data loss even on a fresh database, which would stop `pnpm db:migrate` on Netlify, Vercel and Deno.
- **`push_keys` and `push_subscriptions` are unused** since phone alerts moved to ViteHub Web Push, whose tables hold a copy. `DROP TABLE` counts as data loss, so they stay in the schema.

## Releases

Drop, its image and the browser extension share the version in the root `package.json`, and only the release PR that uppt opens changes it. Read [RELEASING.md](RELEASING.md) before you release, write a release's notes, or touch `release.yml`, `image.yml` or `extension.yml`. Pushing to `main` deploys drop.vitehub.dev and releases nothing else.

## Review guidelines

Automated reviewers read this section.

- When shared behavior changes, follow the Library ownership section above. Only flag a misplaced fix or missing companion change for a library primarily authored by onmax in `onmax`, `vite-hub` or `words-with-agents`. Cite the diff, the failure you reproduced without the app, the owner and the missing change. Skip app-specific behavior, forks and third parties, including Comark core, Nuxt, Nitro and H3. Keep private details and links out of public reviews.
