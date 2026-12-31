import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { event, insertDrop, migrate, reset, sql, state, who } from "../cost/harness.mjs"
import { createLedger } from "./ledger.mjs"

const hooks = await import("../../server/utils/webhooks.ts")
const { postWebhook } = await import("../../server/utils/webhook-transport.ts")
const { listActivity } = await import("../../server/utils/activity.ts")

// Webhook settings and their checks (server/utils/webhooks.ts), against the migrated schema: who may set one up, the
// quotas, the one-use code, and the recheck before every send.
migrate()

let signedInAt
let sent
beforeEach(() => {
  state.ledger = createLedger()
  state.burstCounts = new Map()
  reset()
  sql.exec("DELETE FROM webhooks; DELETE FROM webhook_policies; DELETE FROM webhook_audit; DELETE FROM watch_events")
  state.webhookHosts = "hooks.example, other.example"
  state.who = { ...who }
  state.identities = { owner: { ...who } }
  signedInAt = Date.now()
  state.auth = {
    api: {
      getSession: async () => ({ headers: new Headers(), response: { session: { createdAt: new Date(signedInAt) } } }),
    },
  }
  sent = []
})

const request = () => event("/api/webhooks", "POST")
const draft = (overrides = {}) =>
  hooks.createWebhook(request(), state.who, {
    owner: { kind: "user" },
    name: "Reviews",
    url: "https://hooks.example/drop",
    events: ["approval.granted"],
    scope: { kind: "all" },
    ...overrides,
  })
const receiver =
  (status = 200) =>
  async (url, init) => {
    sent.push({ url, init, body: JSON.parse(init.body) })
    return new Response(null, { status })
  }
const refused = (code) => (error) => {
  assert.equal(error.data?.code, code)
  return true
}
const row = (id) => sql.prepare("SELECT * FROM webhooks WHERE id = ?").get(id)
const auditOf = (id) =>
  sql
    .prepare("SELECT action FROM webhook_audit WHERE webhook_id = ? ORDER BY id")
    .all(id)
    .map((entry) => entry.action)

async function verified(overrides) {
  const webhook = await draft(overrides)
  await hooks.testWebhook(request(), state.who, webhook.id, receiver())
  await hooks.verifyWebhookCode(request(), state.who, webhook.id, sent.at(-1).body.code)
  return webhook
}

function team(id, members) {
  sql.prepare("INSERT INTO organization (id, name, slug) VALUES (?, ?, ?)").run(id, id, id)
  for (const [user, role] of Object.entries(members)) {
    sql.prepare("INSERT OR IGNORE INTO user (id, name, email) VALUES (?, ?, ?)").run(user, user, `${user}@example.com`)
    sql
      .prepare("INSERT INTO member (id, organization_id, user_id, role) VALUES (?, ?, ?, ?)")
      .run(`${id}:${user}`, id, user, role)
    state.identities[user] = {
      ...who,
      userId: user,
      name: user,
      teams: { ...state.identities[user]?.teams, [id]: role },
    }
  }
  state.teams = true
  insertDrop(`${id}-folder`, { kind: "folder", team_folder: 1, team_id: id, blob_key: null })
}
const as = (user) => (state.who = state.identities[user])

// Real activity: an approval goes through the database triggers, and this reads back the fact they recorded.
async function approved(drop, { version = 1, at = Date.UTC(2026, 11, 12) } = {}) {
  sql
    .prepare(
      "INSERT INTO drop_approvals (drop_id, user_id, version, at) VALUES (?, 'owner', ?, ?) ON CONFLICT (drop_id) DO UPDATE SET version = excluded.version, at = excluded.at",
    )
    .run(drop, version, at)
  const recorded = (await listActivity(0)).at(-1)
  assert.equal(recorded?.dropId, drop, "the approval recorded activity")
  return recorded
}

test("runtime hosts alone cannot enable a build without member endpoints", async () => {
  state.ledger = undefined
  assert.deepEqual(await hooks.listWebhooks(request(), state.who), { enabled: false, hosts: [], groups: [] })
  await assert.rejects(draft(), refused("WEBHOOKS_OFF"))
})

test("webhooks are off until the installation lists trusted hosts", async () => {
  state.webhookHosts = ""
  assert.deepEqual(await hooks.listWebhooks(request(), state.who), { enabled: false, hosts: [], groups: [] })
  await assert.rejects(draft(), refused("WEBHOOKS_OFF"))
})

test("saving a webhook sends nothing and keeps the URL and secret sealed", async () => {
  const fetch = globalThis.fetch
  globalThis.fetch = () => assert.fail("saving must not send")
  try {
    const webhook = await draft()
    assert.equal(webhook.status, "unverified")
    assert.equal(webhook.host, "hooks.example")
    assert.ok(!JSON.stringify(webhook).includes("https://"))
    const stored = row(webhook.id)
    assert.ok(!stored.url.includes("hooks.example/drop") && !stored.secret.includes("whsec_"))
    assert.deepEqual(auditOf(webhook.id), ["created"])
  } finally {
    globalThis.fetch = fetch
  }
})

test("only exact trusted https hosts, from a person signed in recently", async () => {
  for (const url of [
    "https://evil.example/x",
    "https://sub.hooks.example/x",
    "https://hooks.example:8443/x",
    "https://u:p@hooks.example/x",
  ])
    await assert.rejects(draft({ url }), refused("WEBHOOK_HOST_NOT_ALLOWED"), url)
  state.who = { ...who, actorKind: "agent" }
  await assert.rejects(draft(), refused("WEBHOOK_NOT_ALLOWED"))
  state.who = { ...who }
  signedInAt = Date.now() - 11 * 60_000
  await assert.rejects(draft(), refused("WEBHOOK_SIGN_IN_AGAIN"))
})

test("a person has at most three webhooks, even when saving at once", async () => {
  const results = await Promise.allSettled(
    ["a", "b", "c", "d"].map((name) =>
      draft({ name, url: `https://${name === "d" ? "other" : "hooks"}.example/${name}` }),
    ),
  )
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 3)
  assert.equal(results.find((result) => result.status === "rejected").reason.data.code, "WEBHOOK_LIMIT")
})

test("registrations and tests share an hourly budget that deleting doesn't reset", async () => {
  state.burstCounts = new Map()
  const webhook = await draft()
  for (let i = 0; i < 4; i++) await hooks.testWebhook(request(), state.who, webhook.id, receiver())
  await hooks.deleteWebhook(request(), state.who, webhook.id)
  for (let i = 0; i < 5; i++) await assert.rejects(draft(), refused("WEBHOOK_BUSY"))
  assert.deepEqual(state.bursts.map(({ bucket, window, algorithm }) => [bucket, window, algorithm]).slice(-2), [
    ["webhook-owner", "1h", "sliding-window"],
    ["webhook-host", "1h", "sliding-window"],
  ])
  await draft({ url: "https://other.example/x" })
  state.burstCounts = new Map()
  await draft({ name: "Again" })
})

test("a test posts a signed one-use code, and only that code verifies", async () => {
  const webhook = await draft()
  const { response, code } = await hooks.testWebhook(request(), state.who, webhook.id, receiver(500))
  assert.equal(response.ok, false)
  assert.equal(code.attemptsLeft, 5)
  const [{ url, init, body }] = sent
  assert.equal(url, "https://hooks.example/drop")
  assert.equal(init.redirect, "manual")
  assert.match(new Headers(init.headers).get("x-hub-signature-256"), /^sha256=[0-9a-f]{64}$/)
  assert.equal(body.type, "webhook.verification")
  assert.equal((await hooks.listWebhooks(request(), state.who)).groups[0].webhooks[0].status, "awaiting_code")

  await assert.rejects(
    hooks.verifyWebhookCode(request(), state.who, webhook.id, "WRONGCODE1"),
    refused("WEBHOOK_CODE_WRONG"),
  )
  const ok = await hooks.verifyWebhookCode(request(), state.who, webhook.id, body.code.toLowerCase())
  assert.equal(ok.status, "verified")
  await assert.rejects(
    hooks.verifyWebhookCode(request(), state.who, webhook.id, body.code),
    refused("WEBHOOK_CODE_EXPIRED"),
  )
})

test("only one of two simultaneous confirmations can use the code", async () => {
  const { id } = await draft()
  await hooks.testWebhook(request(), state.who, id, receiver())
  const confirm = () => hooks.verifyWebhookCode(request(), state.who, id, sent[0].body.code)
  const results = await Promise.allSettled([confirm(), confirm()])
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1)
  assert.equal(results.find((result) => result.status === "rejected").reason.data.code, "WEBHOOK_CODE_EXPIRED")
  assert.equal(auditOf(id).filter((action) => action === "verified").length, 1)
})

test("a personal subscription cannot show the new title after the document moves into a team", async () => {
  team("acme", { pat: "admin" })
  insertDrop("doc", { title: "Budget" })
  const webhook = await draft({ scope: { kind: "drop", id: "doc" } })
  assert.equal(webhook.scope.title, "Budget")
  sql.exec("UPDATE drops SET parent_id = 'acme-folder', title = 'Team budget' WHERE id = 'doc'")
  const list = await hooks.listWebhooks(request(), state.who)
  assert.equal(list.groups[0].webhooks[0].scope.title, null)
})

test("a code ends after five tries or ten minutes", async () => {
  const webhook = await draft()
  await hooks.testWebhook(request(), state.who, webhook.id, receiver())
  const { code } = sent[0].body
  for (let i = 0; i < 5; i++)
    await assert.rejects(
      hooks.verifyWebhookCode(request(), state.who, webhook.id, "NOTTHECODE"),
      refused("WEBHOOK_CODE_WRONG"),
    )
  await assert.rejects(hooks.verifyWebhookCode(request(), state.who, webhook.id, code), refused("WEBHOOK_CODE_EXPIRED"))

  await hooks.testWebhook(request(), state.who, webhook.id, receiver())
  sql.prepare("UPDATE webhooks SET code_expires_at = ? WHERE id = ?").run(Date.now() - 1, webhook.id)
  await assert.rejects(
    hooks.verifyWebhookCode(request(), state.who, webhook.id, sent[1].body.code),
    refused("WEBHOOK_CODE_EXPIRED"),
  )
})

test("activating starts after the newest activity and shows the secret once", async () => {
  const webhook = await draft()
  await assert.rejects(hooks.startWebhook(request(), state.who, webhook.id, "draft"), refused("WEBHOOK_NOT_VERIFIED"))
  await hooks.testWebhook(request(), state.who, webhook.id, receiver())
  await hooks.verifyWebhookCode(request(), state.who, webhook.id, sent[0].body.code)
  insertDrop("doc")
  sql.exec("INSERT INTO watch_events (drop_id, kind, recorded_at) VALUES ('doc', 'approval', 1), ('doc', 'comment', 2)")
  const on = await hooks.startWebhook(request(), state.who, webhook.id, "draft")
  assert.equal(on.webhook.status, "active")
  assert.match(on.secret, /^whsec_[0-9a-f]{64}$/)
  assert.equal(row(webhook.id).cursor, sql.prepare("SELECT max(seq) AS seq FROM watch_events").get().seq)

  await hooks.pauseWebhook(request(), state.who, webhook.id)
  const again = await hooks.startWebhook(request(), state.who, webhook.id, "paused")
  assert.equal(again.secret, null)
  assert.deepEqual(auditOf(webhook.id), ["created", "tested", "verified", "activated", "paused", "resumed"])
})

test("a URL changed while activation is finishing keeps the new target unverified and unbound", async () => {
  const webhook = await verified()
  const create = state.ledger.createMemberEndpoint
  state.ledger.createMemberEndpoint = async (input) => {
    const created = await create(input)
    await hooks.editWebhook(request(), state.who, webhook.id, { url: "https://other.example/new" })
    return created
  }

  await assert.rejects(hooks.startWebhook(request(), state.who, webhook.id, "draft"), refused("WEBHOOK_CHANGED"))
  const saved = row(webhook.id)
  assert.equal(saved.host, "other.example")
  assert.equal(saved.state, "paused")
  assert.equal(saved.paused_reason, "url_changed")
  assert.equal(saved.endpoint_id, null)
  assert.equal(saved.secret_shown, 0)
  assert.equal(state.ledger.endpoints.size, 0)
  assert.ok(!auditOf(webhook.id).includes("activated"))
})

test("a new URL pauses the webhook until it's verified again", async () => {
  const webhook = await verified()
  await hooks.startWebhook(request(), state.who, webhook.id, "draft")
  const before = row(webhook.id)
  const edited = await hooks.editWebhook(request(), state.who, webhook.id, { url: "https://other.example/new" })
  assert.equal(edited.status, "paused")
  assert.equal(edited.pausedReason, "url_changed")
  assert.equal(edited.verified, false)
  assert.equal(edited.host, "other.example")
  assert.notEqual(row(webhook.id).secret, before.secret)
  await assert.rejects(hooks.startWebhook(request(), state.who, webhook.id, "paused"), refused("WEBHOOK_NOT_VERIFIED"))
  insertDrop("doc")
  assert.equal(await hooks.authorizeDelivery(webhook.id, await approved("doc")), null)
})

test("sending more needs confirmation; sending less doesn't", async () => {
  insertDrop("doc")
  const webhook = await draft({ scope: { kind: "drop", id: "doc" } })
  await assert.rejects(
    hooks.editWebhook(request(), state.who, webhook.id, { events: ["approval.granted", "comment.created"] }),
    refused("WEBHOOK_CONFIRM_BROADER"),
  )
  await assert.rejects(
    hooks.editWebhook(request(), state.who, webhook.id, { scope: { kind: "all" } }),
    refused("WEBHOOK_CONFIRM_BROADER"),
  )
  const wider = await hooks.editWebhook(request(), state.who, webhook.id, { scope: { kind: "all" }, confirm: true })
  assert.equal(wider.scope.kind, "all")
  const narrower = await hooks.editWebhook(request(), state.who, webhook.id, { scope: { kind: "drop", id: "doc" } })
  assert.equal(narrower.scope.title, "doc")
})

test("a wider rule sends only what happens after it's confirmed", async () => {
  insertDrop("doc")
  insertDrop("other")
  const webhook = await verified({ scope: { kind: "drop", id: "doc" } })
  await hooks.startWebhook(request(), state.who, webhook.id, "draft")
  const before = await approved("other")
  assert.deepEqual(await hooks.matchingWebhooks(before), [])
  await hooks.editWebhook(request(), state.who, webhook.id, { scope: { kind: "all" }, confirm: true })
  assert.deepEqual(await hooks.matchingWebhooks(before), [], "the wider scope doesn't reach back")
  const after = await approved("other", { version: 2 })
  assert.deepEqual(await hooks.matchingWebhooks(after), [
    {
      id: webhook.id,
      managerId: "owner",
      endpointId: row(webhook.id).endpoint_id,
      activatedAt: row(webhook.id).activated_at,
    },
  ])
  await hooks.editWebhook(request(), state.who, webhook.id, { scope: { kind: "drop", id: "doc" } })
  assert.equal(await hooks.authorizeDelivery(webhook.id, after), null, "a narrower rule drops what fell outside")
})

test("a doc moved into Browser notes exports nothing, and notes never record activity", async () => {
  insertDrop("notes", { kind: "folder", role: "notes-folder", blob_key: null })
  insertDrop("doc")
  insertDrop("note", { parent_id: "notes", role: "notes" })
  const webhook = await verified()
  await hooks.startWebhook(request(), state.who, webhook.id, "draft")
  const activity = await approved("doc")
  assert.ok(await hooks.authorizeDelivery(webhook.id, activity))
  sql.prepare("UPDATE drops SET parent_id = 'notes' WHERE id = 'doc'").run()
  assert.equal(await hooks.authorizeDelivery(webhook.id, activity), null)
  sql.prepare("INSERT INTO drop_approvals (drop_id, user_id, version, at) VALUES ('note', 'owner', 1, 1)").run()
  assert.equal((await listActivity(0)).length, 1)
  sql.prepare("UPDATE drops SET parent_id = NULL, role = NULL WHERE id = 'note'").run()
  assert.equal((await listActivity(0)).length, 1, "moving a note out doesn't surface its past")
})

test("rotation issues a new secret and switches once confirmed", async () => {
  const webhook = await verified()
  const { secret } = await hooks.rotateWebhook(request(), state.who, webhook.id)
  assert.match(secret, /^whsec_/)
  await hooks.startWebhook(request(), state.who, webhook.id, "draft")
  insertDrop("doc")
  const activity = await approved("doc")
  assert.notEqual((await hooks.authorizeDelivery(webhook.id, activity)).secret, secret)
  await hooks.rotateWebhook(request(), state.who, webhook.id, true)
  assert.equal((await hooks.authorizeDelivery(webhook.id, activity)).secret, secret)
  await assert.rejects(hooks.rotateWebhook(request(), state.who, webhook.id, true), refused("WEBHOOK_NO_ROTATION"))
})

test("a new secret is never shown when the webhook changed before it was saved", async () => {
  const webhook = await verified()
  state.holdWrites = async () => {
    state.holdWrites = undefined
    sql.prepare("UPDATE webhooks SET revision = revision + 1 WHERE id = ?").run(webhook.id)
  }
  await assert.rejects(hooks.rotateWebhook(request(), state.who, webhook.id), refused("WEBHOOK_CHANGED"))
  assert.equal(row(webhook.id).next_secret, null)
})

test("a delivery carries ids only, and personal webhooks never send a team's activity", async () => {
  team("acme", { owner: "owner" })
  insertDrop("doc")
  insertDrop("team-doc", { parent_id: "acme-folder" })
  const webhook = await verified()
  await hooks.startWebhook(request(), state.who, webhook.id, "draft")
  const activity = await approved("doc")
  const delivery = await hooks.authorizeDelivery(webhook.id, activity)
  assert.deepEqual(delivery.payload, {
    schema: 1,
    id: activity.id,
    type: "approval.granted",
    occurred_at: "2026-12-12T00:00:00.000Z",
    drop_id: "doc",
    version: 1,
  })
  assert.equal(delivery.url, "https://hooks.example/drop")
  assert.deepEqual(await hooks.matchingWebhooks(activity), [
    {
      id: webhook.id,
      managerId: "owner",
      endpointId: row(webhook.id).endpoint_id,
      activatedAt: row(webhook.id).activated_at,
    },
  ])
  const teamActivity = await approved("team-doc")
  assert.deepEqual([teamActivity.teamId, teamActivity.folderIds], ["acme", ["acme-folder"]])
  assert.deepEqual(await hooks.matchingWebhooks(teamActivity), [])
  assert.equal(await hooks.authorizeDelivery(webhook.id, teamActivity), null)
  assert.equal(await hooks.authorizeDelivery(webhook.id, { ...activity, type: "comment.created" }), null)
})

test("a team's policy decides who sets up its webhooks", async () => {
  team("acme", { lead: "admin", pat: "member" })
  const teamDraft = () => draft({ owner: { kind: "team", id: "acme" }, scope: { kind: "folder", id: "acme-folder" } })
  as("pat")
  await assert.rejects(teamDraft(), refused("WEBHOOK_NOT_ALLOWED"))
  as("lead")
  const webhook = await teamDraft()
  await hooks.setTeamPolicy(request(), state.who, "acme", { policy: "delegates", delegates: ["pat"], hosts: [] })
  as("pat")
  await teamDraft()
  as("lead")
  await hooks.setTeamPolicy(request(), state.who, "acme", { policy: "all", delegates: [], hosts: ["other.example"] })
  as("pat")
  const [personal, managed] = (await hooks.listWebhooks(request(), state.who)).groups
  assert.deepEqual(personal.hosts, ["hooks.example", "other.example"])
  assert.deepEqual(managed.hosts, ["other.example"])
  assert.equal(managed.policy, undefined)
  await assert.rejects(teamDraft(), refused("WEBHOOK_HOST_NOT_ALLOWED"))
  as("lead")
  await assert.rejects(
    hooks.setTeamPolicy(request(), state.who, "acme", { policy: "all", delegates: [], hosts: ["evil.example"] }),
    refused("WEBHOOK_HOST_NOT_ALLOWED"),
  )
  await assert.rejects(
    hooks.setTeamPolicy(request(), state.who, "acme", { policy: "delegates", delegates: ["stranger"], hosts: [] }),
    refused("WEBHOOK_DELEGATE"),
  )
  await hooks.setTeamPolicy(request(), state.who, "acme", { policy: "disabled", delegates: [], hosts: [] })
  const list = await hooks.listWebhooks(request(), state.who)
  assert.equal(list.groups[1].canManage, false)
  await hooks.deleteWebhook(request(), state.who, webhook.id)
  as("pat")
  await assert.rejects(hooks.readTeamPolicy(request(), state.who, "acme"), refused("WEBHOOK_NOT_ALLOWED"))
})

test("on a team Drop its admins set up webhooks, for what the team can open and nothing restricted", async () => {
  Object.assign(state, { mode: "team", teams: false })
  const admin = { ...who, role: "admin" }
  const person = { ...who, userId: "person", role: "member" }
  state.identities = { owner: admin, person }
  insertDrop("shared", { share: "team" })
  insertDrop("secret", { share: "private" })
  insertDrop("open-folder", { kind: "folder", team_folder: 1, share: "team", blob_key: null })
  insertDrop("inside", { share: "private", parent_id: "open-folder" })
  const owner = { kind: "team", id: "drop" }

  state.who = person
  assert.deepEqual((await hooks.listWebhooks(request(), person)).groups, [])
  await assert.rejects(draft({ owner }), refused("WEBHOOK_NOT_ALLOWED"))
  state.who = admin
  await assert.rejects(draft(), refused("WEBHOOK_NOT_ALLOWED"))
  await assert.rejects(draft({ owner: { kind: "team", id: "acme" } }), refused("WEBHOOK_NOT_ALLOWED"))
  await assert.rejects(draft({ owner, scope: { kind: "drop", id: "secret" } }), refused("WEBHOOK_SCOPE_NOT_FOUND"))

  const hook = await verified({ owner })
  await hooks.startWebhook(request(), admin, hook.id, "draft")
  const [group] = (await hooks.listWebhooks(request(), admin)).groups
  assert.deepEqual([group.owner.id, group.used, group.policy], ["drop", 1, undefined])
  for (const [drop, goes] of [
    ["shared", true],
    ["secret", false],
    ["inside", true],
  ]) {
    const activity = await approved(drop)
    assert.equal((await hooks.matchingWebhooks(activity)).length, 1)
    assert.equal(Boolean(await hooks.authorizeDelivery(hook.id, activity)), goes, drop)
  }
  const { documents, activity } = await hooks.estimateWebhook(request(), admin, {
    owner,
    events: ["approval.granted"],
    scope: { kind: "all" },
  })
  assert.equal(documents, 2)
  assert.equal(activity.partial, false)

  state.identities.owner = { ...admin, role: "member" }
  assert.equal(await hooks.authorizeDelivery(hook.id, await approved("shared", { version: 2 })), null)
  assert.equal(row(hook.id).paused_reason, "manager_lost")
})

test("with teams turned off, a doc left in a team folder is out of a personal webhook's reach", async () => {
  state.teams = false
  insertDrop("team-folder", { kind: "folder", team_folder: 1, team_id: "acme", blob_key: null })
  insertDrop("left", { parent_id: "team-folder" })
  await assert.rejects(draft({ scope: { kind: "drop", id: "left" } }), refused("WEBHOOK_SCOPE_NOT_FOUND"))
})

test("a team allows five webhooks at most", async () => {
  team("acme", { owner: "owner" })
  as("owner")
  const teamDraft = (i) =>
    draft({
      owner: { kind: "team", id: "acme" },
      url: `https://${i % 2 ? "hooks" : "other"}.example/${i}`,
      scope: { kind: "all" },
    })
  const results = await Promise.allSettled([0, 1, 2, 3, 4, 5].map(teamDraft))
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 5)
  assert.equal(results.find((result) => result.status === "rejected").reason.data.code, "WEBHOOK_LIMIT")
})

test("a webhook stops when its manager leaves the team or the policy shuts them out", async () => {
  team("acme", { lead: "admin", pat: "member" })
  insertDrop("team-doc", { parent_id: "acme-folder" })
  as("lead")
  await hooks.setTeamPolicy(request(), state.who, "acme", { policy: "delegates", delegates: ["pat"], hosts: [] })
  as("pat")
  const webhook = await verified({ owner: { kind: "team", id: "acme" }, scope: { kind: "folder", id: "acme-folder" } })
  await hooks.startWebhook(request(), state.who, webhook.id, "draft")
  const teamActivity = await approved("team-doc")
  assert.ok(await hooks.authorizeDelivery(webhook.id, teamActivity))

  delete state.identities.pat.teams.acme
  assert.equal(await hooks.authorizeDelivery(webhook.id, teamActivity), null)
  assert.equal(row(webhook.id).paused_reason, "manager_lost")

  state.identities.pat.teams.acme = "member"
  await hooks.startWebhook(request(), state.who, webhook.id, "paused")
  as("lead")
  await hooks.setTeamPolicy(request(), state.who, "acme", { policy: "admins", delegates: [], hosts: [] })
  assert.equal(row(webhook.id).state, "paused")
  assert.equal(row(webhook.id).paused_reason, "manager_lost")
})

test("unverified drafts expire after a day", async () => {
  const webhook = await draft()
  const kept = await verified({ url: "https://other.example/kept" })
  assert.deepEqual(await hooks.pruneWebhooks(Date.now() + 25 * 3_600_000), { expired: 1 })
  assert.equal(row(webhook.id), undefined)
  assert.ok(row(kept.id))
  assert.deepEqual(auditOf(webhook.id), ["created", "expired"])
})

test("the transport reaches only trusted hosts and follows no redirect", async () => {
  const post = { url: "https://hooks.example/x", secret: "whsec_test", body: "{}", event: "e", delivery: "d" }
  assert.equal((await postWebhook(post, ["other.example"], () => assert.fail("no fetch"))).error, "host")
  assert.equal(
    (await postWebhook(post, ["hooks.example"], async () => new Response(null, { status: 302 }))).error,
    "redirect",
  )
  const timeout = async () => {
    throw new DOMException("slow", "TimeoutError")
  }
  assert.equal((await postWebhook(post, ["hooks.example"], timeout)).error, "timeout")
  assert.equal((await postWebhook(post, ["hooks.example"], async () => new Response("ok"))).ok, true)
})

test("the estimate counts the docs a scope covers and the last day's activity it may send", async () => {
  team("acme", { owner: "owner" })
  insertDrop("folder", { kind: "folder", blob_key: null })
  insertDrop("a", { parent_id: "folder" })
  insertDrop("b", { parent_id: "folder" })
  insertDrop("loose")
  insertDrop("gone")
  insertDrop("team-doc", { parent_id: "acme-folder" })
  const now = Date.now()
  await approved("a", { at: now })
  await approved("loose", { at: now })
  await approved("b", { at: now - 25 * 3_600_000 })
  await approved("gone", { at: now })
  await approved("team-doc", { at: now })
  sql.prepare("UPDATE drops SET trashed_at = ? WHERE id = 'gone'").run(now)
  const estimate = (scope, events = ["approval.granted"]) =>
    hooks.estimateWebhook(request(), state.who, { owner: { kind: "user" }, events, scope })
  const folder = await estimate({ kind: "folder", id: "folder" })
  assert.deepEqual([folder.documents, folder.futureDocuments, folder.activity.count], [2, true, 1])
  const all = await estimate({ kind: "all" })
  assert.deepEqual([all.documents, all.activity.count, all.activity.partial], [3, 2, false])
  assert.equal((await estimate({ kind: "all" }, ["comment.created"])).activity.count, 0)
  assert.equal((await estimate({ kind: "drop", id: "a" })).futureDocuments, false)
})
