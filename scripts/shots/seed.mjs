import { writeFile } from "node:fs/promises"
import { DatabaseSync } from "node:sqlite"
import { chromium } from "playwright"
import { FACE_HOST, origin, PASSWORD, session, statePath } from "./local.mjs"
import { serveSite, SITE } from "./site.mjs"

const face = ({ bg, skin, hair, shirt, long }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${bg}"/>${
    long ? `<path d="M17 30c0-12 6-18 15-18s15 6 15 18v16H17z" fill="${hair}"/>` : ""
  }<path d="M8 64c2-12 11-18 24-18s22 6 24 18z" fill="${shirt}"/><rect x="27" y="36" width="10" height="12" rx="4" fill="${skin}"/><circle cx="32" cy="29" r="12" fill="${skin}"/><path d="M19 28c0-9 5-15 13-15s13 6 13 15c-4-6-9-8-13-8s-9 2-13 8z" fill="${hair}"/></svg>`

const DRAWN = {
  ana: {
    name: "Ana Costa",
    email: "ana.costa@acme.test",
    face: { bg: "#fde2c8", skin: "#c68a62", hair: "#2b1d16", shirt: "#3b5bdb", long: true },
  },
  sam: {
    name: "Sam Rivera",
    email: "sam.rivera@acme.test",
    face: { bg: "#d3f0e0", skin: "#e0ac83", hair: "#5b3a24", shirt: "#0f766e" },
  },
  ben: {
    name: "Ben Okafor",
    email: "ben.okafor@acme.test",
    face: { bg: "#dbe4ff", skin: "#7a4b2e", hair: "#141010", shirt: "#c2410c" },
  },
  lea: {
    name: "Lea Novak",
    email: "lea.novak@acme.test",
    face: { bg: "#f3d9fa", skin: "#f1c7a6", hair: "#b7791f", shirt: "#334155", long: true },
  },
}

const PEOPLE = Object.fromEntries(
  Object.entries(DRAWN).map(([key, { name, email }]) => [key, { name, email, image: `${FACE_HOST}/${key}.svg` }]),
)
const faces = Object.fromEntries(Object.entries(DRAWN).map(([key, look]) => [key, face(look.face)]))

const BILLING_V1 = `# Billing migration

Move every account from seat plans to usage-based billing by December 1, without a single double charge.

## Rollout

1. Move internal accounts first
2. Then 10% of teams, then everyone

## Pricing

| Plan | Today | After |
| --- | --- | --- |
| Starter | $8 per seat | $0.004 per run |
| Team | $20 per seat | $0.015 per run |
| Scale | Custom | Custom |

## Risks

- Invoices may double-send.
- Annual plans renew on the old price until their term ends.
`

const BILLING_V2 = `# Billing migration

Move every account from seat plans to usage-based billing by December 1, without a single double charge.

## Rollout

1. Move internal accounts first
2. Then 10% of teams, then everyone
3. Freeze plan changes on Nov 2

## Pricing

| Plan | Today | After |
| --- | --- | --- |
| Starter | $8 per seat | $0.004 per run |
| Team | $20 per seat | $0.015 per run |
| Scale | Custom | Custom |

## Risks

- Invoices may double-send during the switch. Pause the invoice job while it runs.
- Annual plans renew on the old price until their term ends.
`

const LAUNCH_BOARD = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Launch board</title>
<style>
  body { margin: 0; font: 14px/1.5 var(--font-sans, system-ui, sans-serif); background: var(--background, #fff); color: var(--foreground, #111); }
  main { max-width: 1040px; margin: 0 auto; padding: 40px 32px; }
  h1 { font-size: 24px; margin: 0 0 4px; }
  p.lede { margin: 0 0 28px; color: var(--muted-foreground, #666); }
  .board { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  section { background: var(--muted, #f5f5f5); border-radius: var(--radius, 10px); padding: 12px; }
  h2 { font-size: 13px; margin: 0 0 10px; display: flex; justify-content: space-between; color: var(--muted-foreground, #666); }
  article { background: var(--card, #fff); border: 1px solid var(--border, #e5e5e5); border-radius: 8px; padding: 10px 12px; margin-bottom: 8px; }
  article b { display: block; font-weight: 600; }
  article span { font-size: 12px; color: var(--muted-foreground, #666); }
</style>
</head>
<body>
<main>
  <h1>Usage billing launch</h1>
  <p class="lede">Dec 1 · owners: Ana, Sam, Ben, Lea</p>
  <div class="board">
    <section><h2>To do <span>6</span></h2>
      <article><b>FAQ: why did my bill change?</b><span>Ben · due Oct 28</span></article>
      <article><b>Pricing page copy</b><span>Lea · due Nov 4</span></article>
      <article><b>Email to annual plans</b><span>Sam · due Nov 10</span></article>
      <article><b>Update the billing docs</b><span>Ana · due Nov 12</span></article>
      <article><b>Train support on usage invoices</b><span>Ben · due Nov 18</span></article>
      <article><b>Update the status page template</b><span>Lea · due Nov 20</span></article>
    </section>
    <section><h2>In progress <span>5</span></h2>
      <article><b>Usage meter in the dashboard</b><span>Ana · 70%</span></article>
      <article><b>Pause the invoice job</b><span>Lea · runbook drafted</span></article>
      <article><b>Usage alerts before the first invoice</b><span>Sam · 40%</span></article>
      <article><b>Backfill 90 days of usage</b><span>Ben · running</span></article>
      <article><b>Refund policy for double charges</b><span>Sam · in review</span></article>
    </section>
    <section><h2>Done <span>6</span></h2>
      <article><b>Internal accounts on usage billing</b><span>Ana · Oct 14</span></article>
      <article><b>Plan change freeze announced</b><span>Ben · Oct 20</span></article>
      <article><b>Price per run approved</b><span>Lea · Oct 12</span></article>
      <article><b>Invoice template reviewed</b><span>Sam · Oct 9</span></article>
      <article><b>Metering API in production</b><span>Ana · Oct 3</span></article>
      <article><b>Usage events schema signed off</b><span>Lea · Sep 29</span></article>
    </section>
  </div>
</main>
</body>
</html>
`

async function person({ name, email, image }) {
  const { context, api } = await session()
  await api("/api/auth/sign-up/email", { name, email, image, password: PASSWORD })
  return { context, api }
}

const ana = await person(PEOPLE.ana)
const database = new DatabaseSync(new URL(process.env.DROP_DATABASE_URL))
// The Console's sign-up choice needs a Console session, so write the row it stores: Anyone may sign up.
database
  .prepare(
    "INSERT OR REPLACE INTO verification (id, identifier, value, expires_at) VALUES ('open-sign-ups', 'vitehub-sign-up-mode', 'open', 253402214400000)",
  )
  .run()
const sam = await person(PEOPLE.sam)
const ben = await person(PEOPLE.ben)
const lea = await person(PEOPLE.lea)
database.prepare("UPDATE user SET role = CASE WHEN email = ? THEN 'admin' ELSE 'member' END").run(PEOPLE.lea.email)

const plans = await lea.api("/api/folders", {
  title: "Plans",
  description: "One doc per project. Goal, rollout, risks.",
  team: true,
})

const v1 = await ana.api("/api/drops", {
  filename: "billing-migration.md",
  title: "Billing migration",
  content: BILLING_V1,
})
await ana.api(`/api/drops/${v1.id}`, { folder: plans.id, share: "team_edit" }, "PATCH")

const comment = (who, dropId, quote, body) =>
  who.api(`/api/drops/${dropId}/comments`, {
    kind: "text",
    selector: "",
    ox: 0,
    oy: 0,
    quote,
    body,
    requestId: crypto.randomUUID(),
  })
const reply = (who, threadId, body) =>
  who.api(`/api/comments/${threadId}/replies`, { body, requestId: crypto.randomUUID() })

const annual = await comment(sam, v1.id, "Invoices may double-send.", "What happens to annual plans?")
await ana.api(`/api/comments/${annual.id}`, { resolved: true }, "PATCH")

const v2 = await ana.api("/api/drops", {
  filename: "billing-migration.md",
  title: "Billing migration",
  content: BILLING_V2,
  supersedes: v1.id,
})

const doubleCharge = await comment(
  sam,
  v2.id,
  "without a single double charge",
  "Can we say what happens to annual plans up here too? Finance will read only this line.",
)
await reply(ana, doubleCharge.id, "Good call. It's under Risks now, I'll pull it up into the goal.")
await reply(sam, doubleCharge.id, "Perfect, thanks.")
await comment(ben, v2.id, "$0.015 per run", "Is this before or after the volume discount? Sales will quote it.")
await comment(lea, v2.id, "$0.004 per run", "Do Starter teams keep their 10,000 free runs?")

const threads = await ana.api(`/api/drops/${v2.id}/comments`)
await ana.api(
  `/api/drops/${v2.id}/seen`,
  { messages: threads.flatMap((thread) => [thread.messageId, ...thread.replies.map((item) => item.id)]) },
  "PUT",
)

const ONBOARDING = `# Onboarding emails

Three emails over the first week, each with one thing to do.

1. **Day 0:** connect your first workspace
2. **Day 2:** invite a teammate
3. **Day 6:** set a usage alert before the first invoice
`

const SEARCH = `# Search rollout

Ship typo-tolerant search to every workspace by the end of the quarter.

## Rollout

1. Staff workspaces this week
2. 25% of teams, then everyone

## Risks

- Index rebuilds slow down large workspaces for about an hour.
`

for (const [filename, title, content] of [
  ["search-rollout.md", "Search rollout", SEARCH],
  ["onboarding-emails.md", "Onboarding emails", ONBOARDING],
]) {
  const made = await ana.api("/api/drops", { filename, title, content })
  await ana.api(`/api/drops/${made.id}`, { folder: plans.id, share: "team" }, "PATCH")
}

await ana.api("/api/drops", {
  filename: "invoice-job-runbook.md",
  title: "Invoice job runbook",
  content: `# Invoice job runbook

Pause the invoice job before each billing switch, and turn it back on once usage totals match.

1. Pause the job in the scheduler
2. Compare usage totals with last month's
3. Resume it, and watch the first run
`,
})

const board = await ana.api("/api/apps", { name: "Launch board", files: { "index.html": LAUNCH_BOARD } })
await ana.api(`/api/drops/${board.id}`, { folder: plans.id, share: "team" }, "PATCH")

const site = await ana.api("/api/sites", { url: SITE, title: "Acme pricing preview" })
await ana.api(`/api/drops/${site.id}`, { share: "team" }, "PATCH")

const browser = await chromium.launch()
const view = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })
await serveSite(view.context())
await view.goto(`${SITE}/pricing?bare`)
await view.evaluate(() => document.fonts.ready.then(() => null))
const screenshot = await view.screenshot({ type: "jpeg", quality: 85 })
const boxOf = (selector) =>
  view.locator(selector).evaluate((element) => {
    const r = element.getBoundingClientRect()
    const [ox, oy, ow, oh] = [r.left / innerWidth, r.top / innerHeight, r.width / innerWidth, r.height / innerHeight]
    return Object.fromEntries(Object.entries({ ox, oy, ow, oh }).map(([key, value]) => [key, Math.round(value * 1000)]))
  })
const areas = { team: await boxOf("#team .price"), toggle: await boxOf(".toggle") }
await browser.close()

const asReviewer = async (who, path, body) => {
  const { sites } = await who.api("/api/review/sites", { origin: SITE })
  const { token } = await who.api("/api/review/token", { origin: SITE, choice: sites[0].choice })
  const response = await fetch(new URL(path, origin), {
    method: "POST",
    headers: { origin: SITE, authorization: `Bearer ${token}` },
    body,
  })
  if (!response.ok) throw new Error(`POST ${path} answered ${response.status}: ${await response.text()}`)
  return response.json()
}

async function siteComment(who, selector, area, body) {
  const form = new FormData()
  form.append(
    "data",
    JSON.stringify({
      body,
      page: "/pricing",
      requestId: crypto.randomUUID(),
      selector,
      spot: { x: 0, y: 0 },
      ...area,
      viewport: { width: 1280, height: 800 },
    }),
  )
  form.append("screenshot", new Blob([screenshot], { type: "image/jpeg" }), "screenshot")
  return asReviewer(who, "/api/review/comments", form)
}

await siteComment(
  sam,
  "#team .price",
  areas.team,
  "Show what a million runs costs under the price. $0.015 alone doesn't tell a team much.",
)
const annualToggle = await siteComment(
  ben,
  ".toggle",
  areas.toggle,
  "Annual plans keep the old price for now, so hide the 15% until finance signs off.",
)
const answer = new FormData()
answer.append(
  "data",
  JSON.stringify({ body: "Agreed. It goes behind a flag until then.", requestId: crypto.randomUUID() }),
)
await asReviewer(ana, `/api/review/comments/${annualToggle.n}/replies`, answer)

const now = Date.now()
const owner = database.prepare("select id from user where email = ?").get(PEOPLE.ana.email)
database
  .prepare(
    "insert or replace into oauth_client (id, client_id, name, redirect_uris, created_at, updated_at) values (?, ?, ?, ?, ?, ?)",
  )
  .run("claude-code", "claude-code", "Claude Code", JSON.stringify(["http://localhost:33418/callback"]), now, now)
database
  .prepare(
    "insert or replace into oauth_consent (id, client_id, user_id, scopes, created_at, updated_at) values (?, ?, ?, ?, ?, ?)",
  )
  .run("claude-code-consent", "claude-code", owner.id, "openid", now - 3 * 3_600_000, now)
database.close()

const state = {
  at: Date.now(),
  people: PEOPLE,
  faces,
  folder: plans.id,
  billing: { id: v2.id, thread: doubleCharge.id, comment: doubleCharge.n },
  board: board.id,
  site: { id: site.id, url: SITE, comment: annualToggle.n },
}
await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`)
for (const who of [ana, sam, ben, lea]) await who.context.dispose()
console.log(`Seeded ${origin.origin}: Plans ${plans.id}, Billing migration ${v2.id}, Launch board ${board.id}`)
