import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { beforeEach, test, vi } from "vite-plus/test"
import { createDrizzleWebhookStore, webhooksTables } from "vite-hub/webhooks/database"
import { cancelWebhookDelivery, installWebhooks, listPendingWebhookDeliveries } from "vite-hub/webhooks/runtime"
import {
  deferred,
  event,
  insertDrop,
  migrate,
  planOf,
  queries,
  reset,
  settle,
  sql,
  state,
  who,
} from "../cost/harness.mjs"
import { createLedger, eventIdOf } from "./ledger.mjs"

const hooks = await import("../../server/utils/webhooks.ts")
const deliveries = await import("../../server/utils/webhook-deliveries.ts")
const { publishActivity } = await import("../../server/utils/activity-events.ts")
const { authorizeMemberRequest, repairWebhooks } = await import("../../server/utils/webhook-subscriptions.ts")
const { default: subscriptions } = await import("../../server/plugins/webhook-subscriptions.ts")
const { addThread, replyTo } = await import("../../server/utils/comments.ts")
const { findDrop } = await import("../../server/utils/drops.ts")
const { addReviewComment } = await import("../../server/utils/review.ts")

// Deliveries, from a person's comment written through the comment store and its database triggers, through Drop's
// activity events and the member ledger of ViteHub Webhooks (test/webhooks/ledger.mjs stands in for it), to a receiver
// that checks the signature: one delivery per webhook, retries, caps, and the checks that run again before every try.
migrate()
sql.function("ledger_rows", () => JSON.stringify(state.ledger.deliveries))

const MINUTE = 60_000
// What ViteHub Events calls a Drop activity: the id the receiver, the history and a replay all show.
const eventOf = (activityId, type = "comment.created") => eventIdOf(`drop.${type}`, activityId)
let signedInAt
let onResponse
beforeEach(async () => {
  reset()
  sql.exec(
    "DELETE FROM webhook_sends; DELETE FROM webhooks; DELETE FROM webhook_policies; DELETE FROM webhook_audit; DELETE FROM watch_events; DELETE FROM activity_cursor",
  )
  sql.prepare("INSERT INTO user (id, name, email) VALUES ('mate', 'Mate', 'mate@example.com')").run()
  state.webhookHosts = "hooks.example, other.example"
  state.ledger = createLedger()
  sql.exec(`CREATE TEMP VIEW IF NOT EXISTS vitehub_webhook_deliveries AS
    SELECT value ->> 'key' AS key, value ->> 'webhook' AS webhook, value ->> 'state' AS state, value ->> 'id' AS id,
      value ->> 'createdAt' AS created_at, value ->> 'body' AS body FROM json_each(ledger_rows())`)
  await subscriptions({
    hooks: {
      hook: (name, handler) => {
        assert.equal(name, "response")
        onResponse = handler
      },
    },
  })
  state.who = { ...who }
  state.identities = { owner: { ...who } }
  signedInAt = Date.now()
  state.auth = {
    api: {
      getSession: async () => ({ headers: new Headers(), response: { session: { createdAt: new Date(signedInAt) } } }),
    },
  }
})

const request = () => event("/api/webhooks", "POST")
const refused = (code) => (error) => {
  assert.equal(error.data?.code, code)
  return true
}

// A receiver that answers with the given statuses in turn, then 200. It takes over the ledger's posts.
function receiver(...answers) {
  const calls = []
  const fetcher = async (url, init) => {
    calls.push({ url, headers: init.headers, body: init.body })
    const answer = answers.shift() ?? 200
    const { status, headers } = typeof answer === "number" ? { status: answer } : answer
    return new Response(null, { status, headers })
  }
  return { calls, fetcher, listen: () => (state.ledger.fetcher = fetcher) }
}
// The wake after a write, repeated by the schedule: each activity is one event, so it never sends twice.
const wake = () => publishActivity()

async function verify(id) {
  const setup = receiver()
  await hooks.testWebhook(request(), state.who, id, setup.fetcher)
  await hooks.verifyWebhookCode(request(), state.who, id, JSON.parse(setup.calls[0].body).code)
}

async function active({ url = "https://hooks.example/drop", ...overrides } = {}) {
  const webhook = await hooks.createWebhook(request(), state.who, {
    owner: { kind: "user" },
    name: "Comments",
    url,
    events: ["comment.created"],
    scope: { kind: "all" },
    ...overrides,
  })
  await verify(webhook.id)
  const { secret } = await hooks.startWebhook(request(), state.who, webhook.id, "draft")
  return { id: webhook.id, secret }
}

const page = {
  kind: "page",
  selector: "",
  ox: 0,
  oy: 0,
  ow: 0,
  oh: 0,
  quote: null,
  label: null,
  page: null,
  elementX: null,
  elementY: null,
}
// A person's comment as the app writes it; returns the activity id the triggers recorded for it.
async function comment(drop, body = "The budget line is wrong") {
  const thread = await addThread(await findDrop(drop), { fields: page, body, author: { id: "mate", name: "Mate" } })
  return sql.prepare("SELECT id FROM watch_events WHERE message_id = ?").get(thread.messages[0].id)?.id ?? null
}

const endpointOf = (webhookId) => webhookRow(webhookId).endpoint_id
// What the ledger holds for a webhook's endpoint, oldest first.
const rows = (webhookId) => state.ledger.deliveries.filter((item) => item.webhook === `@${endpointOf(webhookId)}`)
const webhookRow = (id) => sql.prepare("SELECT * FROM webhooks WHERE id = ?").get(id)
const signature = (secret, body) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`

test("a person's comment reaches the matching verified webhook once, signed, with ids only", async () => {
  insertDrop("folder", { kind: "folder", blob_key: null })
  insertDrop("doc", { parent_id: "folder" })
  insertDrop("elsewhere")
  const hook = await active({ scope: { kind: "folder", id: "folder" } })
  const approvals = await active({ url: "https://other.example/a", events: ["approval.granted"] })
  const target = receiver()
  target.listen()

  const activityId = await comment("doc")
  const { req } = event("/api/drops/doc/comments", "POST")
  delete req.waitUntil
  req.context.dropPage = event("/d/doc")
  onResponse(new Response(), event("/d/doc"))
  onResponse(new Response(null, { status: 500 }), { req })
  assert.equal(deferred.length, 0)
  onResponse(new Response(), { req })
  assert.equal(deferred.length, 1)
  await settle()
  assert.equal(target.calls.length, 1)
  const [call] = target.calls
  assert.equal(call.url, "https://hooks.example/drop")
  assert.equal(call.headers["x-hub-signature-256"], signature(hook.secret, call.body))
  assert.equal(call.headers["x-vitehub-event"], "drop.comment.created")
  const body = JSON.parse(call.body)
  assert.deepEqual(Object.keys(body).sort(), [
    "drop_id",
    "id",
    "message_id",
    "occurred_at",
    "schema",
    "thread_id",
    "type",
  ])
  const message = sql.prepare("SELECT id, thread_id FROM vitehub_comment_messages").get()
  assert.deepEqual([body.thread_id, body.message_id], [message.thread_id, message.id])
  assert.deepEqual([body.id, body.type, body.drop_id], [eventOf(activityId), "comment.created", "doc"])
  assert.ok(!call.body.includes("budget") && !call.body.includes("mate"), "no text, no author")

  const [stored] = rows(hook.id)
  assert.deepEqual(rows(approvals.id), [])

  await wake()
  await wake()
  assert.equal(target.calls.length, 1, "the same activity is one delivery however often the wake repeats")
  await comment("elsewhere")
  await wake()
  assert.equal(target.calls.length, 1, "activity outside the scope sends nothing")

  const history = await deliveries.listDeliveries(request(), state.who, hook.id)
  assert.deepEqual(history.deliveries, [
    {
      id: stored.id,
      eventId: eventOf(activityId),
      type: "comment.created",
      occurredAt: stored.createdAt,
      attempts: 1,
      status: "sent",
      httpStatus: 200,
      durationMs: null,
    },
  ])
})

test("a screenshot comment and its reply reach both the preview and folder webhooks with the preview id", async () => {
  insertDrop("reviews", { kind: "folder", blob_key: null })
  await active({ scope: { kind: "folder", id: "reviews" }, url: "https://hooks.example/folder" })
  const origin = "https://preview.example.com"
  insertDrop("preview", { kind: "site", site_url: origin, parent_id: "reviews", blob_key: null })
  await active({ scope: { kind: "drop", id: "preview" }, url: "https://hooks.example/preview" })
  const target = receiver()
  target.listen()

  const { row } = await addReviewComment(
    await findDrop("preview"),
    { who, name: who.name, guest: null },
    {
      ...page,
      kind: "area",
      page: "/orders",
      ow: 100,
      oh: 100,
      body: "Wrong total",
      viewport: { width: 800, height: 600 },
    },
    { bytes: new Uint8Array([1]), contentType: "image/png" },
    origin,
  )
  assert.notEqual(row.meta.dropId, "preview")
  await replyTo(row, { id: "mate", name: "Mate" }, "Same here")
  await wake()

  assert.equal(target.calls.length, 4)
  for (const url of ["https://hooks.example/folder", "https://hooks.example/preview"]) {
    const events = target.calls.filter((call) => call.url === url).map((call) => JSON.parse(call.body))
    assert.deepEqual(
      events.map((event) => event.drop_id),
      ["preview", "preview"],
    )
    assert.notEqual(events[0].id, events[1].id)
  }
})

test("activity from before the webhook was on, or an event that isn't Drop's, queues nothing", async () => {
  insertDrop("doc")
  await comment("doc")
  await active()
  const target = receiver()
  target.listen()
  await wake()
  await state.ledger.emit("form.submitted", { id: "x" }, { key: "x" })
  assert.equal(target.calls.length, 0)
  assert.equal(state.ledger.deliveries.length, 0)
})

const cursorRow = () => sql.prepare("SELECT seq FROM activity_cursor WHERE name = 'events'").get()?.seq ?? 0
const lastSeq = () => sql.prepare("SELECT max(seq) AS seq FROM watch_events").get().seq

test("each event in a backlog looks up only its owner's webhooks", async () => {
  insertDrop("doc")
  await active()
  await comment("doc")
  queries.length = 0
  assert.equal(await publishActivity(), 1)
  const lookup = queries.find(({ query }) => query.includes('"webhooks"."cursor" <'))
  assert.match(planOf(lookup), /webhooks_owner_idx \(owner_kind=\? AND owner_id=\?\)/)
})

test("a restart finds recent activity behind more than 500 old rows that no webhook takes", async () => {
  insertDrop("doc")
  await active()
  const target = receiver()
  target.listen()
  const old = Date.now() - 5 * 3_600_000
  const insert = sql.prepare(
    "INSERT INTO watch_events (kind, type, occurred_at, activity_drop_id, owner_id, folder_ids) VALUES ('approval', 'approval.granted', ?, 'doc', 'owner', '[]')",
  )
  sql.exec("BEGIN")
  for (let i = 0; i < 1100; i++) insert.run(old)
  sql.exec("COMMIT")
  await comment("doc")

  // Each call is a process that remembers nothing: only the watermark in the database carries over.
  assert.equal(await publishActivity(), 1101)
  assert.equal(target.calls.length, 1)
  assert.equal(cursorRow(), lastSeq())
  assert.equal(await publishActivity(), 0, "a restart rereads nothing")
  assert.equal(state.ledger.emitted.length, 1101)

  await comment("doc")
  assert.equal(await publishActivity(), 1, "and picks up what is new")
  assert.equal(target.calls.length, 2)
})

test("the watermark moves only after an emit, and overlapping publishers never double-send", async () => {
  insertDrop("doc")
  await active()
  const target = receiver()
  target.listen()
  const first = await comment("doc")
  await comment("doc")
  const third = await comment("doc")
  const seqOf = (id) => sql.prepare("SELECT seq FROM watch_events WHERE id = ?").get(id).seq

  state.ledger.failEmitAfter = 1
  await assert.rejects(publishActivity(), /emit failed/)
  assert.equal(cursorRow(), seqOf(first), "the failed emit and everything after it wait")
  assert.equal(target.calls.length, 1)

  state.ledger.failEmitAfter = undefined
  const [a, b] = await Promise.all([publishActivity(), publishActivity()])
  assert.equal(a, b)
  assert.equal(cursorRow(), seqOf(third))
  assert.equal(target.calls.length, 3)

  // Another process that started from an older watermark emits the same events: they are the same events.
  sql.prepare("UPDATE activity_cursor SET seq = ? WHERE name = 'events'").run(seqOf(first))
  await publishActivity()
  assert.equal(target.calls.length, 3)
  assert.equal(cursorRow(), seqOf(third), "the watermark only moves forward")
  assert.equal(state.ledger.emitted.length, 3)
})

test("a failed send retries with backoff and Retry-After, four tries at most", async () => {
  insertDrop("doc")
  const hook = await active()
  const target = receiver(503, { status: 429, headers: { "retry-after": "600" } }, 500, 500)
  target.listen()
  await comment("doc")
  await wake()
  const [row] = rows(hook.id)
  const start = row.updatedAt
  assert.deepEqual([row.state, row.attempts, row.lastStatus], ["pending", 1, 503])

  await state.ledger.sweep(start + 30_000)
  assert.equal(target.calls.length, 1, "not due yet")
  await state.ledger.sweep(start + MINUTE)
  assert.deepEqual(
    [row.attempts, row.dueAt],
    [2, start + MINUTE + 600_000],
    "the receiver's wait is longer, so it wins",
  )
  await state.ledger.sweep(start + 11 * MINUTE)
  await state.ledger.sweep(start + 60 * MINUTE)
  assert.deepEqual([row.state, row.attempts, row.lastStatus], ["dead", 4, 500])
  assert.equal(new Set(target.calls.map((call) => call.headers["x-vitehub-delivery"])).size, 1)
  assert.equal(new Set(target.calls.map((call) => call.body)).size, 1, "a retry sends the same body")
  const { deliveries: history } = await deliveries.listDeliveries(request(), state.who, hook.id)
  assert.deepEqual([history[0].status, history[0].attempts], ["failed", 4])
})

test("a manager who leaves the team between tries stops the retry and pauses the webhook", async () => {
  sql.prepare("INSERT INTO organization (id, name, slug) VALUES ('acme', 'Acme', 'acme')").run()
  sql.prepare("INSERT INTO member (id, organization_id, user_id, role) VALUES ('m', 'acme', 'owner', 'admin')").run()
  state.who = state.identities.owner = { ...who, teams: { acme: "admin" } }
  state.teams = true
  insertDrop("acme-folder", { kind: "folder", team_folder: 1, team_id: "acme", blob_key: null })
  insertDrop("team-doc", { parent_id: "acme-folder" })
  const hook = await active({ owner: { kind: "team", id: "acme" }, scope: { kind: "folder", id: "acme-folder" } })
  const target = receiver(500)
  target.listen()
  await comment("team-doc")
  await wake()
  assert.equal(target.calls.length, 1)

  state.identities.owner = { ...who, teams: {} }
  await state.ledger.sweep(Date.now() + MINUTE)
  assert.equal(target.calls.length, 1)
  assert.equal(rows(hook.id)[0].state, "cancelled")
  assert.deepEqual([webhookRow(hook.id).state, webhookRow(hook.id).paused_reason], ["paused", "manager_lost"])
})

test("a new URL cancels what's queued for the old one and leaves other members' endpoints alone", async () => {
  insertDrop("doc")
  const hook = await active()
  const [, agent] = await state.ledger.createMemberEndpoint({
    owner: "owner",
    address: "agent:notes",
    name: "Notes agent",
    agent: "notes",
    kind: "url",
    url: "https://relay.t3.codes/notes",
    secret: "s",
  })
  const target = receiver(500)
  target.listen()
  await comment("doc")
  await wake()
  const before = endpointOf(hook.id)
  const [queued] = rows(hook.id)
  await hooks.editWebhook(request(), state.who, hook.id, { url: "https://other.example/new" })
  assert.equal(queued.state, "cancelled")
  assert.equal(webhookRow(hook.id).endpoint_id, null)
  assert.ok(!state.ledger.endpoints.has(before), "the old endpoint is gone")
  assert.ok(state.ledger.endpoints.has(agent.id), "another agent's endpoint stays")
  await state.ledger.sweep(Date.now() + MINUTE)
  assert.equal(target.calls.length, 1)
  assert.deepEqual(
    await authorizeMemberRequest({
      phase: "send",
      endpoint: agent,
      event: "x",
      delivery: { id: "d", key: "k" },
      body: {},
    }),
    { action: "allow" },
  )
})

test("a doc trashed or moved into notes between tries sends nothing more, without pausing", async () => {
  insertDrop("notes", { kind: "folder", role: "notes-folder", blob_key: null })
  insertDrop("doc")
  insertDrop("other")
  const hook = await active()
  const target = receiver(500, 500)
  target.listen()
  await comment("doc")
  await comment("other")
  await wake()
  sql.prepare("UPDATE drops SET parent_id = 'notes' WHERE id = 'doc'").run()
  sql.prepare("UPDATE drops SET trashed_at = ? WHERE id = 'other'").run(Date.now())
  await state.ledger.sweep(Date.now() + MINUTE)
  assert.equal(target.calls.length, 2)
  assert.deepEqual(
    rows(hook.id).map((row) => row.state),
    ["cancelled", "cancelled"],
  )
  assert.equal(webhookRow(hook.id).state, "active")
})

test("the schedule checks only endpoints with pending or failed deliveries", async () => {
  insertDrop("doc")
  const healthy = await active()
  const gone = await active({ url: "https://other.example/gone" })
  const target = receiver()
  state.ledger.fetcher = (url, init) =>
    url.endsWith("/gone") ? new Response(null, { status: 410 }) : target.fetcher(url, init)
  await comment("doc")
  await wake()
  const settled = vi.spyOn(state.ledger, "listMemberDeliveries")
  assert.equal(await repairWebhooks(), 1)
  assert.deepEqual(
    settled.mock.calls.map(([, options]) => options.endpointId),
    [endpointOf(gone.id)],
  )
  assert.equal(webhookRow(healthy.id).state, "active")
  assert.equal(webhookRow(gone.id).paused_reason, "gone")
})

test("410 pauses at once, and ten failed deliveries in a row pause too", async () => {
  insertDrop("doc")
  const gone = await active()
  receiver(410).listen()
  await comment("doc")
  await wake()
  await repairWebhooks()
  assert.deepEqual([webhookRow(gone.id).state, webhookRow(gone.id).paused_reason], ["paused", "gone"])
  const endpoint = state.ledger.endpoints.get(endpointOf(gone.id))
  assert.notEqual(endpoint.disabledAt, null, "the paused webhook's endpoint is off")
  await hooks.deleteWebhook(request(), state.who, gone.id)
  assert.equal(state.ledger.endpoints.has(endpoint.id), false, "deleting removes its endpoint")

  const failing = await active({ url: "https://other.example/x" })
  receiver(...Array(10).fill(400)).listen()
  for (let i = 0; i < 9; i++) {
    await comment("doc")
    await wake()
  }
  await repairWebhooks()
  assert.equal(webhookRow(failing.id).state, "active")
  await comment("doc")
  await wake()
  await repairWebhooks()
  assert.deepEqual([webhookRow(failing.id).state, webhookRow(failing.id).paused_reason], ["paused", "failures"])
})

for (const { reason, failures } of [
  { reason: "gone", failures: [410] },
  { reason: "failures", failures: Array(10).fill(400) },
]) {
  test(`resuming after ${reason} keeps the history and starts a fresh failure count`, async () => {
    insertDrop("doc")
    const clock = vi.spyOn(Date, "now").mockReturnValue(signedInAt)
    const hook = await active()
    const endpoint = endpointOf(hook.id)
    const target = receiver(...failures)
    target.listen()
    for (let i = 0; i < failures.length; i++) await comment("doc")
    await wake()
    assert.equal(await repairWebhooks(), 1)
    assert.equal(webhookRow(hook.id).paused_reason, reason)
    clock.mockReturnValue(signedInAt + MINUTE)
    await hooks.startWebhook(request(), state.who, hook.id, "paused")
    assert.equal(endpointOf(hook.id), endpoint)
    assert.equal(await repairWebhooks(), 0)
    await comment("doc")
    await wake()
    assert.equal(target.calls.length, failures.length + 1)
    const history = await deliveries.listDeliveries(request(), state.who, hook.id)
    assert.equal(history.deliveries.length, failures.length + 1)
    assert.equal(history.deliveries[0].status, "sent")
  })
}

for (const path of ["repair", "delivery"]) {
  test(`a stale ${path} health check cannot pause or send through a new activation`, async () => {
    insertDrop("doc")
    const clock = vi.spyOn(Date, "now").mockReturnValue(signedInAt)
    const hook = await active()
    const target = receiver(410)
    target.listen()
    await comment("doc")
    await wake()
    if (path === "delivery") await comment("doc")
    state.holdWrites = async () => {
      delete state.holdWrites
      if (path === "repair") {
        await hooks.pauseWebhook(request(), state.who, hook.id)
        clock.mockReturnValue(signedInAt + MINUTE)
      } else {
        await hooks.editWebhook(request(), state.who, hook.id, { url: "https://other.example/new" })
        await verify(hook.id)
      }
      await hooks.startWebhook(request(), state.who, hook.id, "paused")
    }
    if (path === "repair") assert.equal(await repairWebhooks(), 0)
    else await wake()
    assert.equal(target.calls.length, 1)
    assert.equal(webhookRow(hook.id).state, "active")
    assert.equal(state.ledger.endpoints.get(endpointOf(hook.id)).disabledAt, null)
  })
}

test("a send that fails across a pause and resume stops retrying but remains replayable", async () => {
  insertDrop("doc")
  const clock = vi.spyOn(Date, "now").mockReturnValue(signedInAt)
  const hook = await active()
  const target = receiver(503)
  state.ledger.fetcher = async (url, init) => {
    await hooks.pauseWebhook(request(), state.who, hook.id)
    clock.mockReturnValue(signedInAt + MINUTE)
    await hooks.startWebhook(request(), state.who, hook.id, "paused")
    return target.fetcher(url, init)
  }
  await comment("doc")
  await wake()
  const [delivery] = rows(hook.id)
  assert.equal(delivery.state, "pending")
  target.listen()
  await state.ledger.sweep(delivery.dueAt)
  assert.equal(delivery.state, "cancelled")
  assert.equal(target.calls.length, 1)
  await deliveries.replayDelivery(request(), state.who, hook.id, delivery.id)
  assert.equal(target.calls.length, 2)
  assert.equal(rows(hook.id)[1].state, "sent")
})

test("a destination gets 30 requests a minute, and the rest wait their turn", async () => {
  insertDrop("doc")
  const hook = await active()
  const target = receiver()
  target.listen()
  for (let i = 0; i < 31; i++) await comment("doc")
  await wake()
  assert.equal(target.calls.length, 30)
  const waiting = rows(hook.id).filter((row) => row.state === "pending")
  assert.deepEqual([waiting.length, waiting[0].attempts], [1, 0])
  sql.prepare("UPDATE webhook_sends SET at = at - ?").run(MINUTE + 1)
  await state.ledger.sweep(Date.now() + MINUTE + 1)
  assert.equal(target.calls.length, 31)
})

test("repair looks up each active endpoint and ignores unrelated failures and superseded attempts", async () => {
  const hook = await active()
  const webhook = `@${endpointOf(hook.id)}`
  sql.exec("DROP VIEW temp.vitehub_webhook_deliveries")
  for (const statement of webhooksTables) sql.exec(statement)
  const store = createDrizzleWebhookStore(state.db)
  const now = Date.now()
  for (const [id, state, target] of [
    ["a", "dead", webhook],
    ["b", "sent", webhook],
    ["c", "cancelled", webhook],
    ["d", "dead", "@removed"],
  ]) {
    await store.record({ id, webhook: target, key: id, event: "drop.comment.created", body: "{}", dueAt: now, now })
    sql.prepare("UPDATE vitehub_webhook_deliveries SET state = ? WHERE id = ?").run(state, id)
  }
  const check = vi.spyOn(state.ledger, "listMemberDeliveries")
  queries.length = 0
  await repairWebhooks()
  assert.equal(check.mock.calls.length, 0)
  const plan = planOf(queries[0])
  assert.match(plan, /vitehub_webhook_deliveries_webhook_state_created \(webhook=\? AND state=\?\)/)
  assert.match(plan, /vitehub_webhook_deliveries_webhook_created \(webhook=\? AND created_at>\?\)/)

  // ViteHub keeps an expired send for deduplication but omits it from delivery history.
  sql.exec("UPDATE vitehub_webhook_deliveries SET body = '' WHERE id = 'b'")
  await repairWebhooks()
  assert.equal(check.mock.calls.length, 1)
})

test("the 1,000th pending delivery pauses the webhook in ViteHub with tied timestamps", async () => {
  const hook = await active()
  const webhook = `@${endpointOf(hook.id)}`
  sql.exec("DROP VIEW temp.vitehub_webhook_deliveries")
  for (const statement of webhooksTables) sql.exec(statement)
  const store = createDrizzleWebhookStore(state.db)
  installWebhooks({ webhooks: {}, store })
  Object.assign(state.ledger, { listPendingWebhookDeliveries, cancelWebhookDelivery })
  const now = Date.now()
  const seed = (id) =>
    store.record({ id, webhook, key: id, event: "drop.comment.created", body: "{}", dueAt: now, now })
  await seed("old")
  await seed("expired")
  sql
    .prepare("UPDATE vitehub_webhook_deliveries SET created_at = ? WHERE id = 'old'")
    .run(webhookRow(hook.id).activated_at - 1)
  sql.exec("UPDATE vitehub_webhook_deliveries SET body = '' WHERE id = 'expired'")
  for (let i = 0; i < 999; i++) await seed(`seed_${i}`)
  queries.length = 0
  assert.equal(await repairWebhooks(), 0)
  const backlog = queries.slice(1).filter(({ query }) => query.includes("vitehub_webhook_deliveries"))
  assert.equal(backlog.length, 1)
  assert.equal(sql.prepare(backlog[0].query).all(...backlog[0].params).length, 0)
  // Ordering by key keeps this on the pending index even after a long history of successful deliveries.
  assert.match(planOf(backlog[0]), /vitehub_webhook_deliveries_pending \(webhook=\?/)
  await seed("last")
  assert.equal(await repairWebhooks(), 1)
  assert.equal(webhookRow(hook.id).paused_reason, "backlog")
  assert.deepEqual(await store.pending({ webhook }), [])
})

test("a full queue or a day-old backlog pauses the webhook and records the gap", async () => {
  insertDrop("doc")
  const hook = await active()
  const now = Date.now() + 1000
  const clock = vi.spyOn(Date, "now").mockReturnValue(now)
  state.ledger.seedPending(endpointOf(hook.id), 1000, now)
  const target = receiver()
  target.listen()
  await comment("doc")
  await wake()
  assert.deepEqual([webhookRow(hook.id).state, webhookRow(hook.id).paused_reason], ["paused", "backlog"])
  const paused = sql.prepare("SELECT detail FROM webhook_audit WHERE webhook_id = ? AND action = 'paused'").get(hook.id)
  assert.deepEqual(JSON.parse(paused.detail), { reason: "backlog", dropped: 1000, from: now - 999, to: now })
  assert.equal(target.calls.length, 0)

  const late = await active({ url: "https://other.example/late" })
  state.ledger.seedPending(endpointOf(late.id), 1, now)
  clock.mockReturnValue(now + 25 * 3_600_000)
  await repairWebhooks()
  assert.deepEqual([webhookRow(late.id).state, webhookRow(late.id).paused_reason], ["paused", "backlog"])
})

test("history and replay follow the same permissions as managing the webhook", async () => {
  insertDrop("doc")
  const hook = await active()
  const target = receiver(400)
  target.listen()
  const activityId = await comment("doc")
  await wake()
  const [{ id: first }] = rows(hook.id)

  const stranger = { ...who, userId: "mate", name: "Mate" }
  await assert.rejects(deliveries.listDeliveries(request(), stranger, hook.id), refused("WEBHOOK_NOT_FOUND"))
  await assert.rejects(deliveries.replayDelivery(request(), stranger, hook.id, first), refused("WEBHOOK_NOT_FOUND"))
  const agent = { ...who, actorKind: "agent" }
  await assert.rejects(deliveries.replayDelivery(request(), agent, hook.id, first), refused("WEBHOOK_NOT_FOUND"))
  await assert.rejects(
    deliveries.replayDelivery(request(), state.who, hook.id, "whd_nope"),
    refused("WEBHOOK_DELIVERY_NOT_FOUND"),
  )

  const { delivery } = await deliveries.replayDelivery(request(), state.who, hook.id, first)
  assert.notEqual(delivery.id, first)
  assert.deepEqual([delivery.eventId, delivery.status, delivery.httpStatus], [eventOf(activityId), "sent", 200])
  const [original, replay] = target.calls
  assert.equal(JSON.parse(replay.body).id, JSON.parse(original.body).id, "the event id stays")
  assert.notEqual(replay.headers["x-vitehub-delivery"], original.headers["x-vitehub-delivery"])
  const audit = sql
    .prepare("SELECT actor_id FROM webhook_audit WHERE webhook_id = ? AND action = 'replayed'")
    .get(hook.id)
  assert.equal(audit.actor_id, "owner")

  const history = await deliveries.listDeliveries(request(), state.who, hook.id)
  assert.equal(history.deliveries.length, 2)
  assert.deepEqual(
    history.deliveries.map((item) => item.eventId),
    [eventOf(activityId), eventOf(activityId)],
  )
  const repeated = await deliveries.replayDelivery(request(), state.who, hook.id, delivery.id)
  assert.equal(repeated.delivery.eventId, eventOf(activityId))
  assert.ok(!JSON.stringify(history).includes("hooks.example") && !JSON.stringify(history).includes("whsec_"))

  sql.prepare("UPDATE drops SET trashed_at = ? WHERE id = 'doc'").run(Date.now())
  await assert.rejects(
    deliveries.replayDelivery(request(), state.who, hook.id, first),
    refused("WEBHOOK_REPLAY_NOT_ALLOWED"),
  )
  sql.prepare("UPDATE drops SET trashed_at = NULL WHERE id = 'doc'").run()
  await hooks.pauseWebhook(request(), state.who, hook.id)
  await assert.rejects(
    deliveries.replayDelivery(request(), state.who, hook.id, first),
    refused("WEBHOOK_REPLAY_NOT_ALLOWED"),
  )
  assert.equal(target.calls.length, 3)
})
