import { mkdir, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { origin, PASSWORD, session, statePath } from "./local.mjs"

const PEOPLE = {
  ana: { name: "Ana Costa", email: "ana.costa@acme.test" },
  sam: { name: "Sam Rivera", email: "sam.rivera@acme.test" },
  ben: { name: "Ben Okafor", email: "ben.okafor@acme.test" },
  lea: { name: "Lea Novak", email: "lea.novak@acme.test" },
}

const BILLING_V1 = `# Billing migration

## Goal

Move every account to usage-based billing by December.

## Rollout

1. Move internal accounts first
2. Then 10% of teams, then everyone

## Risks

- Invoices may double-send.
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
    <section><h2>To do <span>3</span></h2>
      <article><b>FAQ: why did my bill change?</b><span>Ben · due Oct 28</span></article>
      <article><b>Pricing page copy</b><span>Lea · due Nov 4</span></article>
      <article><b>Email to annual plans</b><span>Sam · due Nov 10</span></article>
    </section>
    <section><h2>In progress <span>2</span></h2>
      <article><b>Usage meter in the dashboard</b><span>Ana · 70%</span></article>
      <article><b>Pause the invoice job</b><span>Lea · runbook drafted</span></article>
    </section>
    <section><h2>Done <span>2</span></h2>
      <article><b>Internal accounts on usage billing</b><span>Ana · Oct 14</span></article>
      <article><b>Plan change freeze announced</b><span>Ben · Oct 20</span></article>
    </section>
  </div>
</main>
</body>
</html>
`

async function person({ name, email }) {
  const { context, api } = await session()
  try {
    await api("/api/auth/sign-up/email", { name, email, password: PASSWORD })
  } catch (error) {
    if (!/answered 4(00|22)/.test(error.message)) throw error
    await api("/api/auth/sign-in/email", { email, password: PASSWORD })
  }
  return { context, api }
}

const ana = await person(PEOPLE.ana)
const sam = await person(PEOPLE.sam)
const ben = await person(PEOPLE.ben)
const lea = await person(PEOPLE.lea)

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
await comment(lea, v2.id, "Pause the invoice job", "I'll own pausing the job. Who flips it back on?")

const threads = await ana.api(`/api/drops/${v2.id}/comments`)
await ana.api(
  `/api/drops/${v2.id}/seen`,
  { messages: threads.flatMap((thread) => [thread.messageId, ...thread.replies.map((item) => item.id)]) },
  "PUT",
)

const board = await ana.api("/api/apps", { name: "Launch board", files: { "index.html": LAUNCH_BOARD } })
await ana.api(`/api/drops/${board.id}`, { folder: plans.id, share: "team" }, "PATCH")

const state = {
  at: Date.now(),
  people: PEOPLE,
  folder: plans.id,
  billing: { id: v2.id, thread: doubleCharge.id, comment: doubleCharge.n },
  board: board.id,
}
await mkdir(dirname(statePath), { recursive: true })
await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`)
for (const who of [ana, sam, ben, lea]) await who.context.dispose()
console.log(`Seeded ${origin.origin}: Plans ${plans.id}, Billing migration ${v2.id}, Launch board ${board.id}`)
