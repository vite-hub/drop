import { and, eq, gt, inArray, isNotNull, lt, ne, or, type SQL, sql } from "drizzle-orm"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { requireRateLimit } from "vite-hub/rate-limit"
import { type H3Event, HTTPError } from "vite-hub/server"
import {
  drops,
  member,
  organization,
  watchEvents,
  webhookAudit,
  webhookSends,
  webhookPolicies,
  webhooks,
} from "../databases/default/index"
import { TEAM_DROP } from "#shared/share"
import { hex } from "#shared/utils/bytes"
import {
  type ActivityEvent,
  DEFAULT_WEBHOOK_POLICY,
  WEBHOOK_LIMITS,
  type WebhookCreateInput,
  type WebhookEditInput,
  type WebhookEstimate,
  type WebhookEvent,
  type WebhookGroup,
  type WebhookList,
  type WebhookOwnerInput,
  type WebhookPausedReason,
  type WebhookPayload,
  type WebhookPolicyInput,
  type WebhookScope,
  type WebhookTeamPolicy,
  type WebhookTestPayload,
  type WebhookView,
  webhookHost,
  webhookPayload,
} from "#shared/webhooks"
import { ownerActivitySince } from "./activity"
import { levelOf } from "./drops/access"
import { findDrop, findDrops } from "./drops/query"
import type { DropRow } from "./drops/types"
import { type Identity, identityOf, sessionOf } from "./identity"
import { logAudit } from "./logs"
import { keyedName, seal, unseal } from "./review"
import { sameSecret } from "./same-secret"
import { isTeamDrop, runsTeam, settingsRole, teamOf, teamsEnabled } from "./teams"
import { installationHosts } from "./webhook-hosts"
import { openEndpoint, resumeEndpoint, retireEndpoint } from "./webhook-endpoints"
import { postWebhook, type WebhookResponse } from "./webhook-transport"

type Row = typeof webhooks.$inferSelect
type Owner = { kind: "user" | "team"; id: string }
type Who = Pick<Identity, "userId" | "actorKind" | "role" | "teams">

const HOUR = 3_600_000

const fail = (status: number, code: string, message: string) =>
  new HTTPError({ status, statusText: message, data: { code } })
const notFound = () => fail(404, "WEBHOOK_NOT_FOUND", "No such webhook.")

const ownerOf = (row: Pick<Row, "ownerKind" | "ownerId">): Owner => ({ kind: row.ownerKind, id: row.ownerId })
const ownerKey = (owner: Owner) => `${owner.kind}:${owner.id}`

function ownersOpen(owner: Owner, event?: H3Event) {
  if (isTeamDrop(event)) return owner.kind === "team" && owner.id === TEAM_DROP
  return owner.kind === "user" || teamsEnabled(event)
}

async function teamPolicy(teamId: string): Promise<WebhookTeamPolicy> {
  const [row] = await db.select().from(webhookPolicies).where(eq(webhookPolicies.teamId, teamId)).limit(1)
  return row
    ? { policy: row.policy, delegates: row.delegates, hosts: row.hosts }
    : { policy: DEFAULT_WEBHOOK_POLICY, delegates: [], hosts: [] }
}

function mayManage(who: Who, owner: Owner, policy?: WebhookTeamPolicy) {
  if (who.actorKind !== "browser") return false
  if (owner.kind === "user") return owner.id === who.userId
  const role = settingsRole(owner.id, who)
  if (!role || !policy) return false
  const leads = role === "owner" || role === "admin"
  if (policy.policy === "admins") return leads
  if (policy.policy === "delegates") return leads || policy.delegates.includes(who.userId)
  return policy.policy === "all"
}

function allowedHosts(policy: WebhookTeamPolicy | undefined, event?: H3Event) {
  const hosts = installationHosts(event)
  return policy?.hosts.length ? hosts.filter((host) => policy.hosts.includes(host)) : hosts
}

async function requireRecentSignIn(event: H3Event) {
  const signedIn = (await sessionOf(event))?.session.createdAt
  if (!signedIn || Date.now() - new Date(signedIn).getTime() > WEBHOOK_LIMITS.recentSignInMs)
    throw fail(403, "WEBHOOK_SIGN_IN_AGAIN", "Sign in again to change where your activity goes.")
}

function ownerFor(who: Who, input: WebhookOwnerInput): Owner {
  return input.kind === "user" ? { kind: "user", id: who.userId } : input
}

async function requireManage(event: H3Event, who: Who, owner: Owner) {
  if (!installationHosts(event).length) throw fail(503, "WEBHOOKS_OFF", "This Drop sends no webhooks.")
  const policy = owner.kind === "team" ? await teamPolicy(owner.id) : undefined
  if (!ownersOpen(owner, event) || !mayManage(who, owner, policy))
    throw fail(403, "WEBHOOK_NOT_ALLOWED", "You can't set up webhooks for this.")
  return policy
}

export async function managed(event: H3Event, who: Who, id: string, { leads: forLeads = false } = {}) {
  const [row] = await db.select().from(webhooks).where(eq(webhooks.id, id)).limit(1)
  if (!row) throw notFound()
  const owner = ownerOf(row)
  const policy = owner.kind === "team" ? await teamPolicy(owner.id) : undefined
  const leads = forLeads && owner.kind === "team" && who.actorKind === "browser" && runsTeam(owner.id, who)
  if (!ownersOpen(owner, event) || !(mayManage(who, owner, policy) || leads)) throw notFound()
  return { row, owner, policy }
}

function requireHost(url: string, policy: WebhookTeamPolicy | undefined, event: H3Event) {
  const host = webhookHost(url, allowedHosts(policy, event))
  if (!host) throw fail(400, "WEBHOOK_HOST_NOT_ALLOWED", "Use an https:// URL on one of the hosts this Drop trusts.")
  return host
}

const live = (row: DropRow) =>
  !row.expired && [row, ...(row.ancestors ?? [])].every((node) => !node.trashedAt && !node.quarantinedAt)

const inNotes = (row: DropRow) =>
  [row, ...(row.ancestors ?? [])].some((node) => node.role === "notes" || node.role === "notes-folder")

const newestSeq = sql`(SELECT coalesce(max(${watchEvents.seq}), 0) FROM ${watchEvents})`

function belongs(row: DropRow, owner: Owner) {
  const team = isTeamDrop() ? TEAM_DROP : teamOf(row)
  if (team === TEAM_DROP && levelOf(row, { teams: {} }) < 0) return false
  return owner.kind === "team" ? team === owner.id : team === null && row.ownerId === owner.id
}

type Scope = { kind: WebhookScope["kind"]; id: string | null; title: string | null; row?: DropRow }

async function resolveScope(scope: WebhookScope, owner: Owner, event?: H3Event): Promise<Scope> {
  if (scope.kind === "all") return { kind: "all", id: null, title: null }
  const row = await findDrop(scope.id, event)
  if (!row || !live(row) || (row.kind === "folder") !== (scope.kind === "folder") || !belongs(row, owner))
    throw fail(404, "WEBHOOK_SCOPE_NOT_FOUND", `No such ${scope.kind === "folder" ? "folder" : "doc"} to watch.`)
  return { kind: scope.kind, id: row.id, title: row.title, row }
}

const within = (next: Scope, previous: Pick<Row, "scopeKind" | "scopeId">) =>
  previous.scopeKind === "all" ||
  next.id === previous.scopeId ||
  (previous.scopeKind === "folder" && Boolean(next.row?.ancestors?.some((above) => above.id === previous.scopeId)))

const BUSY = "That's enough webhook registrations and tests for this hour. Try again later."

async function spendAttempt(event: H3Event, owner: Owner, who: Who, host: string) {
  const attempt = await requireRateLimit(event, "webhook-owner", {
    window: "1h",
    algorithm: "sliding-window",
    code: "WEBHOOK_BUSY",
    message: BUSY,
    key: ownerKey(owner),
    limit: 10,
  })
  try {
    await requireRateLimit(event, "webhook-host", {
      window: "1h",
      algorithm: "sliding-window",
      code: "WEBHOOK_BUSY",
      message: BUSY,
      key: `${who.userId}:${host}`,
      limit: 5,
    })
  } catch (error) {
    await attempt.refund()
    throw error
  }
}

const Sealed = v.object({ w: v.string(), r: v.number(), k: v.picklist(["url", "secret"]), v: v.string() })
type Sealable = Pick<Row, "id" | "revision">

const sealFor = (row: Sealable, kind: "url" | "secret", value: string, event?: H3Event) =>
  seal(event, "webhook", { w: row.id, r: row.revision, k: kind, v: value })

async function opened(row: Sealable, kind: "url" | "secret", text: string, event?: H3Event) {
  const value = await unseal(event, "webhook", Sealed, text, 4096)
  if (!value || value.w !== row.id || value.r !== row.revision || value.k !== kind)
    throw new Error(`Webhook ${row.id}'s ${kind} doesn't open.`)
  return value.v
}

const randomHex = (bytes: number) => hex(crypto.getRandomValues(new Uint8Array(bytes)))
const newSecret = () => `whsec_${randomHex(32)}`

const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (byte) => CODE_LETTERS[byte % 32]).join("")
const codeHash = (event: H3Event | undefined, row: Sealable, code: string) =>
  keyedName(event, "webhook-code", `${row.id}:${row.revision}:${code.toUpperCase().replace(/[\s-]/g, "")}`)

export type AuditTarget = Pick<Row, "id" | "ownerKind" | "ownerId">

export async function audit(
  event: H3Event | undefined,
  who: Who | null,
  target: AuditTarget,
  action: string,
  detail?: Record<string, unknown>,
) {
  await db.insert(webhookAudit).values({
    webhookId: target.id,
    ownerKind: target.ownerKind,
    ownerId: target.ownerId,
    actorId: who?.userId ?? null,
    action,
    detail: detail ?? null,
    at: Date.now(),
  })
  if (event && who) logAudit(event, who, `webhook.${action}`, { type: "webhook", id: target.id })
}

function view(row: Row, title: string | null, now = Date.now()): WebhookView {
  const verified = row.verifiedRevision === row.revision
  const waiting =
    row.codeHash !== null &&
    row.codeRevision === row.revision &&
    (row.codeExpiresAt ?? 0) > now &&
    row.codeAttempts < WEBHOOK_LIMITS.codeAttempts
  return {
    id: row.id,
    owner: ownerOf(row),
    managerId: row.managerId,
    name: row.name,
    description: row.description,
    host: row.host,
    events: row.events,
    scope: { kind: row.scopeKind, id: row.scopeId, title },
    status: row.state !== "draft" ? row.state : verified ? "verified" : waiting ? "awaiting_code" : "unverified",
    verified,
    pausedReason: row.state === "paused" ? row.pausedReason : null,
    code: waiting
      ? { expiresAt: row.codeExpiresAt!, attemptsLeft: WEBHOOK_LIMITS.codeAttempts - row.codeAttempts }
      : null,
    rotating: row.nextSecret !== null,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    activatedAt: row.activatedAt,
  }
}

async function views(rows: Row[]) {
  const ids = [...new Set(rows.flatMap((row) => (row.scopeId ? [row.scopeId] : [])))]
  const scopes = await findDrops(ids)
  return rows.map((row) => {
    const scope = row.scopeId && scopes.get(row.scopeId)
    return view(row, scope && live(scope) && belongs(scope, ownerOf(row)) ? scope.title : null)
  })
}

async function viewOf(id: string) {
  const [row] = await db.select().from(webhooks).where(eq(webhooks.id, id)).limit(1)
  if (!row) throw notFound()
  return (await views([row]))[0]!
}

export async function listWebhooks(event: H3Event, who: Identity): Promise<WebhookList> {
  const hosts = installationHosts(event)
  if (!hosts.length || who.actorKind !== "browser") return { enabled: false, hosts: [], groups: [] }
  const teamIds = teamsEnabled(event) ? Object.keys(who.teams ?? {}) : []
  const teams = teamIds.length
    ? await db
        .select({ id: organization.id, name: organization.name })
        .from(organization)
        .where(inArray(organization.id, teamIds))
    : []
  const groups: WebhookGroup[] = []
  if (ownersOpen({ kind: "user", id: who.userId }, event))
    groups.push({
      owner: { kind: "user", id: who.userId, name: who.name },
      used: 0,
      hosts,
      limit: WEBHOOK_LIMITS.personal,
      canManage: true,
      webhooks: [],
    })
  if (isTeamDrop(event) && who.role === "admin")
    groups.push({
      owner: { kind: "team", id: TEAM_DROP, name: "This Drop" },
      used: 0,
      hosts,
      limit: WEBHOOK_LIMITS.team,
      canManage: true,
      webhooks: [],
    })
  for (const team of teams) {
    const policy = await teamPolicy(team.id)
    const canManage = mayManage(who, { kind: "team", id: team.id }, policy)
    const leads = runsTeam(team.id, who)
    if (!canManage && !leads) continue
    groups.push({
      owner: { kind: "team", id: team.id, name: team.name },
      used: 0,
      hosts: allowedHosts(policy, event),
      limit: WEBHOOK_LIMITS.team,
      canManage,
      ...(leads ? { policy } : {}),
      webhooks: [],
    })
  }
  const rows = groups.length
    ? await db
        .select()
        .from(webhooks)
        .where(
          or(...groups.map(({ owner }) => and(eq(webhooks.ownerKind, owner.kind), eq(webhooks.ownerId, owner.id)))),
        )
        .orderBy(webhooks.createdAt)
    : []
  const shown = await views(rows)
  for (const group of groups) {
    group.webhooks = shown.filter((item) => item.owner.kind === group.owner.kind && item.owner.id === group.owner.id)
    group.used = group.webhooks.length
  }
  return { enabled: true, hosts, groups }
}

export async function createWebhook(event: H3Event, who: Identity, input: WebhookCreateInput) {
  const owner = ownerFor(who, input.owner)
  const policy = await requireManage(event, who, owner)
  await requireRecentSignIn(event)
  const host = requireHost(input.url, policy, event)
  const scope = await resolveScope(input.scope, owner, event)
  await pruneWebhooks()
  await spendAttempt(event, owner, who, host)
  const row = { id: `wh_${randomHex(12)}`, revision: 1 }
  const [url, secret] = await Promise.all([
    sealFor(row, "url", input.url, event),
    sealFor(row, "secret", newSecret(), event),
  ])
  const now = Date.now()
  const limit = owner.kind === "user" ? WEBHOOK_LIMITS.personal : WEBHOOK_LIMITS.team
  const inserted = await db.all(sql`INSERT INTO ${webhooks}
      (id, owner_kind, owner_id, manager_id, name, description, host, url, secret, events, scope_kind, scope_id, state,
       revision, created_by, created_at, updated_at)
    SELECT ${row.id}, ${owner.kind}, ${owner.id}, ${who.userId}, ${input.name}, ${input.description || null}, ${host},
      ${url}, ${secret}, ${JSON.stringify(input.events)}, ${scope.kind}, ${scope.id}, 'draft', 1, ${who.userId}, ${now},
      ${now}
    WHERE (SELECT count(*) FROM ${webhooks} WHERE owner_kind = ${owner.kind} AND owner_id = ${owner.id}) < ${limit}
    RETURNING id`)
  if (!inserted.length)
    throw fail(
      409,
      "WEBHOOK_LIMIT",
      `${owner.kind === "user" ? "You have" : "This team has"} ${limit} webhooks already.`,
    )
  await audit(event, who, { id: row.id, ownerKind: owner.kind, ownerId: owner.id }, "created", {
    host,
    events: input.events,
    scope: scope.kind,
  })
  return viewOf(row.id)
}

export async function editWebhook(event: H3Event, who: Identity, id: string, input: WebhookEditInput) {
  const { row, owner, policy } = await managed(event, who, id)
  const scope = input.scope ? await resolveScope(input.scope, owner, event) : null
  const wider =
    Boolean(input.events?.some((type) => !row.events.includes(type))) || Boolean(scope && !within(scope, row))
  const url = input.url !== undefined && input.url !== (await opened(row, "url", row.url, event)) ? input.url : null
  if (wider && !input.confirm)
    throw fail(409, "WEBHOOK_CONFIRM_BROADER", "This sends more activity than before. Check the estimate and confirm.")
  if (wider || url) await requireRecentSignIn(event)
  const set: { [K in keyof Row]?: Row[K] | SQL } = { updatedAt: Date.now() }
  if (input.name !== undefined) set.name = input.name
  if (input.description !== undefined) set.description = input.description || null
  if (input.events) set.events = input.events
  if (scope) Object.assign(set, { scopeKind: scope.kind, scopeId: scope.id })
  if (wider && row.state === "active") set.cursor = newestSeq
  if (url) {
    const host = requireHost(url, policy, event)
    await spendAttempt(event, owner, who, host)
    const next = { id: row.id, revision: row.revision + 1 }
    Object.assign(set, {
      host,
      revision: next.revision,
      url: await sealFor(next, "url", url, event),
      secret: await sealFor(next, "secret", newSecret(), event),
      secretShown: false,
      nextSecret: null,
      endpointId: null,
      codeHash: null,
      codeRevision: null,
      codeExpiresAt: null,
      codeAttempts: 0,
      ...(row.state === "draft" ? {} : { state: "paused", pausedReason: "url_changed" }),
    })
  }
  const [changed] = await db
    .update(webhooks)
    .set(set)
    .where(and(eq(webhooks.id, id), eq(webhooks.revision, row.revision)))
    .returning({ id: webhooks.id })
  if (!changed) throw fail(409, "WEBHOOK_CHANGED", "Someone changed this webhook meanwhile. Reload and try again.")
  if (url) await retireEndpoint(row, "remove")
  await audit(event, who, row, "edited", {
    fields: Object.keys(input).filter((key) => key !== "confirm"),
    wider,
    ...(url ? { host: set.host, revision: set.revision } : {}),
  })
  return viewOf(id)
}

interface WebhookTestResult {
  response: WebhookResponse
  code: { expiresAt: number; attemptsLeft: number }
}

export async function testWebhook(event: H3Event, who: Identity, id: string, fetcher?: typeof fetch) {
  const { row, owner, policy } = await managed(event, who, id)
  const hosts = allowedHosts(policy, event)
  if (!hosts.includes(row.host))
    throw fail(409, "WEBHOOK_HOST_NOT_ALLOWED", "This Drop no longer trusts this webhook's host.")
  await spendAttempt(event, owner, who, row.host)
  const code = newCode()
  const expiresAt = Date.now() + WEBHOOK_LIMITS.codeMs
  const [set] = await db
    .update(webhooks)
    .set({
      codeHash: await codeHash(event, row, code),
      codeRevision: row.revision,
      codeExpiresAt: expiresAt,
      codeAttempts: 0,
    })
    .where(and(eq(webhooks.id, id), eq(webhooks.revision, row.revision)))
    .returning({ id: webhooks.id })
  if (!set) throw fail(409, "WEBHOOK_CHANGED", "Someone changed this webhook meanwhile. Reload and try again.")
  const body: WebhookTestPayload = {
    schema: 1,
    type: "webhook.verification",
    webhook_id: id,
    code,
    expires_at: new Date(expiresAt).toISOString(),
  }
  const response = await postWebhook(
    {
      url: await opened(row, "url", row.url, event),
      secret: await opened(row, "secret", row.secret, event),
      body: JSON.stringify(body),
      event: body.type,
      delivery: crypto.randomUUID(),
    },
    hosts,
    fetcher,
  )
  await audit(event, who, row, "tested", { host: row.host, status: response.status, error: response.error })
  return { response, code: { expiresAt, attemptsLeft: WEBHOOK_LIMITS.codeAttempts } } satisfies WebhookTestResult
}

export async function verifyWebhookCode(event: H3Event, who: Identity, id: string, code: string) {
  const { row } = await managed(event, who, id)
  const [claimed] = await db
    .update(webhooks)
    .set({ codeAttempts: sql`${webhooks.codeAttempts} + 1` })
    .where(
      and(
        eq(webhooks.id, id),
        isNotNull(webhooks.codeHash),
        eq(webhooks.codeRevision, webhooks.revision),
        gt(webhooks.codeExpiresAt, Date.now()),
        lt(webhooks.codeAttempts, WEBHOOK_LIMITS.codeAttempts),
      ),
    )
    .returning({ hash: webhooks.codeHash, revision: webhooks.revision, attempts: webhooks.codeAttempts })
  if (!claimed) throw fail(409, "WEBHOOK_CODE_EXPIRED", "This code expired or ran out of tries. Send a new test.")
  const hash = await codeHash(event, { id, revision: claimed.revision }, code)
  if (!sameSecret(hash, claimed.hash)) {
    await audit(event, who, row, "code_rejected", { attempt: claimed.attempts })
    const left = WEBHOOK_LIMITS.codeAttempts - claimed.attempts
    throw fail(400, "WEBHOOK_CODE_WRONG", left ? `That's not the code. ${left} tries left.` : "That's not the code.")
  }
  const [verified] = await db
    .update(webhooks)
    .set({
      verifiedRevision: claimed.revision,
      codeHash: null,
      codeRevision: null,
      codeExpiresAt: null,
      codeAttempts: 0,
      updatedAt: Date.now(),
    })
    .where(
      and(
        eq(webhooks.id, id),
        eq(webhooks.revision, claimed.revision),
        eq(webhooks.codeHash, hash),
        gt(webhooks.codeExpiresAt, Date.now()),
      ),
    )
    .returning({ id: webhooks.id })
  if (!verified) throw fail(409, "WEBHOOK_CODE_EXPIRED", "This code is no longer valid. Send a new test.")
  await audit(event, who, row, "verified", { revision: claimed.revision })
  return viewOf(id)
}

export async function startWebhook(event: H3Event, who: Identity, id: string, from: "draft" | "paused") {
  const { row, owner, policy } = await managed(event, who, id)
  if (row.state !== from) throw fail(409, "WEBHOOK_STATE", from === "draft" ? "It's on already." : "It isn't paused.")
  await requireRecentSignIn(event)
  if (row.verifiedRevision !== row.revision)
    throw fail(409, "WEBHOOK_NOT_VERIFIED", "Send a test and type in its code first.")
  const url = await opened(row, "url", row.url, event)
  requireHost(url, policy, event)
  if (row.scopeKind !== "all") await resolveScope({ kind: row.scopeKind, id: row.scopeId! }, owner, event)
  const target = { url, secret: await opened(row, "secret", row.secret, event), host: row.host }
  const now = Date.now()
  const [started] = await db
    .update(webhooks)
    .set({
      state: "active",
      pausedReason: null,
      cursor: newestSeq,
      managerId: who.userId,
      activatedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(webhooks.id, id),
        eq(webhooks.state, from),
        eq(webhooks.revision, row.revision),
        eq(webhooks.verifiedRevision, row.revision),
      ),
    )
    .returning({ id: webhooks.id })
  if (!started) throw fail(409, "WEBHOOK_CHANGED", "Someone changed this webhook meanwhile. Reload and try again.")
  const activation = and(
    eq(webhooks.id, id),
    eq(webhooks.state, "active"),
    eq(webhooks.revision, row.revision),
    eq(webhooks.managerId, who.userId),
    eq(webhooks.activatedAt, now),
  )!
  const endpointId = await bindEndpoint(row, who.userId, target, activation)
  const [bound] = await db
    .update(webhooks)
    .set({ endpointId, secretShown: true })
    .where(activation)
    .returning({ secret: webhooks.secret })
  if (!bound) {
    if (endpointId !== row.endpointId) await retireEndpoint({ id, managerId: who.userId, endpointId }, "remove")
    throw fail(409, "WEBHOOK_CHANGED", "Someone changed this webhook meanwhile. Reload and try again.")
  }
  await audit(event, who, row, from === "draft" ? "activated" : "resumed", { revision: row.revision })
  return {
    webhook: await viewOf(id),
    secret: !row.secretShown && sameSecret(bound.secret, row.secret) ? target.secret : null,
  }
}

async function bindEndpoint(row: Row, managerId: string, target: Parameters<typeof openEndpoint>[2], activation: SQL) {
  try {
    if (row.endpointId && row.managerId === managerId && (await resumeEndpoint(row.endpointId))) return row.endpointId
    await retireEndpoint(row, "remove")
    return await openEndpoint(row, managerId, target)
  } catch {
    await db
      .update(webhooks)
      .set({
        state: row.state,
        pausedReason: row.pausedReason,
        cursor: row.cursor,
        managerId: row.managerId,
        activatedAt: row.activatedAt,
      })
      .where(activation)
    throw fail(502, "WEBHOOK_UNAVAILABLE", "Drop couldn't connect this webhook. Try again.")
  }
}

export async function pauseWebhook(event: H3Event, who: Identity, id: string) {
  const { row } = await managed(event, who, id, { leads: true })
  await db
    .update(webhooks)
    .set({ state: "paused", pausedReason: "owner", updatedAt: Date.now() })
    .where(and(eq(webhooks.id, id), eq(webhooks.state, "active")))
  await retireEndpoint(row, "disable")
  await audit(event, who, row, "paused")
  return viewOf(id)
}

export async function rotateWebhook(event: H3Event, who: Identity, id: string, confirm = false) {
  const { row } = await managed(event, who, id)
  await requireRecentSignIn(event)
  if (!confirm) {
    const secret = newSecret()
    const [started] = await db
      .update(webhooks)
      .set({ nextSecret: await sealFor(row, "secret", secret, event), updatedAt: Date.now() })
      .where(and(eq(webhooks.id, id), eq(webhooks.revision, row.revision)))
      .returning({ id: webhooks.id })
    if (!started) throw fail(409, "WEBHOOK_CHANGED", "Someone changed this webhook meanwhile. Reload and try again.")
    await audit(event, who, row, "rotation_started")
    return { webhook: await viewOf(id), secret }
  }
  const [rotated] = row.nextSecret
    ? await db
        .update(webhooks)
        .set({ secret: row.nextSecret, nextSecret: null, secretShown: true, updatedAt: Date.now() })
        .where(and(eq(webhooks.id, id), eq(webhooks.revision, row.revision), eq(webhooks.nextSecret, row.nextSecret)))
        .returning({ id: webhooks.id })
    : []
  if (!rotated) throw fail(409, "WEBHOOK_NO_ROTATION", "Start a rotation first.")
  await audit(event, who, row, "rotated")
  return { webhook: await viewOf(id), secret: null }
}

export async function deleteWebhook(event: H3Event, who: Identity, id: string) {
  const { row } = await managed(event, who, id, { leads: true })
  await retireEndpoint(row, "remove")
  await db.delete(webhooks).where(eq(webhooks.id, id))
  await audit(event, who, row, "deleted")
}

function requireTeamLead(event: H3Event, who: Who, teamId: string) {
  if (!teamsEnabled(event) || who.actorKind !== "browser" || !runsTeam(teamId, who))
    throw fail(403, "WEBHOOK_NOT_ALLOWED", "Only the team's owners and admins set its webhook policy.")
}

export async function readTeamPolicy(event: H3Event, who: Identity, teamId: string) {
  requireTeamLead(event, who, teamId)
  return teamPolicy(teamId)
}

export async function setTeamPolicy(event: H3Event, who: Identity, teamId: string, input: WebhookPolicyInput) {
  requireTeamLead(event, who, teamId)
  await requireRecentSignIn(event)
  const trusted = installationHosts(event)
  const strays = input.hosts.filter((host) => !trusted.includes(host))
  if (strays.length) throw fail(400, "WEBHOOK_HOST_NOT_ALLOWED", `This Drop doesn't trust ${strays.join(", ")}.`)
  const delegates = [...new Set(input.policy === "delegates" ? input.delegates : [])]
  const members = delegates.length
    ? await db
        .select({ id: member.userId })
        .from(member)
        .where(and(eq(member.organizationId, teamId), inArray(member.userId, delegates)))
    : []
  if (members.length !== delegates.length) throw fail(400, "WEBHOOK_DELEGATE", "Delegates must be on the team.")
  const policy: WebhookTeamPolicy = { policy: input.policy, delegates, hosts: [...new Set(input.hosts)] }
  const now = Date.now()
  await db
    .insert(webhookPolicies)
    .values({ teamId, ...policy, updatedBy: who.userId, updatedAt: now })
    .onConflictDoUpdate({ target: webhookPolicies.teamId, set: { ...policy, updatedBy: who.userId, updatedAt: now } })
  await audit(event, who, { id: `policy:${teamId}`, ownerKind: "team", ownerId: teamId }, "policy", { ...policy })
  const owner: Owner = { kind: "team", id: teamId }
  const active = await db
    .select()
    .from(webhooks)
    .where(and(eq(webhooks.ownerKind, "team"), eq(webhooks.ownerId, teamId), eq(webhooks.state, "active")))
  for (const row of active) {
    const reason = await revoked(row, owner, policy, event)
    if (reason) await pauseForDelivery(row, reason)
  }
  return policy
}

const ESTIMATE_ROWS = 1000

export async function estimateWebhook(
  event: H3Event,
  who: Identity,
  input: { owner: WebhookOwnerInput; events: WebhookEvent[]; scope: WebhookScope },
): Promise<WebhookEstimate> {
  const owner = ownerFor(who, input.owner)
  await requireManage(event, who, owner)
  const scope = await resolveScope(input.scope, owner, event)
  const since = Date.now() - 24 * HOUR
  const row = {
    ownerKind: owner.kind,
    ownerId: owner.id,
    events: input.events,
    scopeKind: scope.kind,
    scopeId: scope.id,
  }
  const recent = await ownerActivitySince(owner, input.events, since, ESTIMATE_ROWS + 1)
  const matched = recent.slice(0, ESTIMATE_ROWS).filter((item) => sends(row, item))
  const now = await findDrops([...new Set(matched.map((item) => item.dropId))], event)
  return {
    events: input.events,
    scope: scope.kind,
    documents: scope.kind === "drop" ? 1 : await documentsUnder(owner, scope.id),
    futureDocuments: scope.kind !== "drop",
    activity: {
      count: matched.filter((item) => exportable(row, owner, now.get(item.dropId))).length,
      partial: recent.length > ESTIMATE_ROWS,
      since,
    },
  }
}

async function documentsUnder(owner: Owner, folder: string | null) {
  const roots = folder
    ? sql`id = ${folder}`
    : owner.kind === "team"
      ? owner.id === TEAM_DROP
        ? sql`share != 'private'`
        : sql`team_folder = 1 AND team_id = ${owner.id}`
      : sql`parent_id IS NULL AND team_folder = 0 AND owner_id = ${owner.id}`
  const mine = owner.kind === "user" ? sql`AND owner_id = ${owner.id}` : sql``
  const [row] = await db.all<{ documents: number }>(sql`WITH RECURSIVE tree(id) AS (
      SELECT id FROM ${drops} WHERE ${roots} AND trashed_at IS NULL AND quarantined_at IS NULL
      UNION SELECT d.id FROM ${drops} d JOIN tree ON d.parent_id = tree.id
        WHERE d.trashed_at IS NULL AND d.quarantined_at IS NULL
    )
    SELECT count(*) AS documents FROM ${drops} WHERE id IN (SELECT id FROM tree) AND kind != 'folder' ${mine}`)
  return row?.documents ?? 0
}

type Sends = Pick<Row, "ownerKind" | "ownerId" | "events" | "scopeKind" | "scopeId">

const activityTeam = (activity: ActivityEvent) => (isTeamDrop() ? TEAM_DROP : activity.teamId)

function sends(row: Sends, activity: ActivityEvent) {
  if (!row.events.includes(activity.type)) return false
  const team = activityTeam(activity)
  const owned = row.ownerKind === "team" ? team === row.ownerId : team === null && activity.ownerId === row.ownerId
  if (!owned || row.scopeKind === "all") return owned
  return row.scopeKind === "drop" ? activity.dropId === row.scopeId : activity.folderIds.includes(row.scopeId!)
}

export async function matchingWebhooks(activity: ActivityEvent) {
  const team = activityTeam(activity)
  const rows = await db
    .select()
    .from(webhooks)
    .where(
      and(
        sql`likely(${eq(webhooks.state, "active")})`,
        lt(webhooks.cursor, activity.seq),
        team === null
          ? and(eq(webhooks.ownerKind, "user"), eq(webhooks.ownerId, activity.ownerId))
          : and(eq(webhooks.ownerKind, "team"), eq(webhooks.ownerId, team)),
      ),
    )
  return rows.flatMap((row) => {
    const { id, managerId, endpointId, activatedAt } = row
    return endpointId && activatedAt !== null && sends(row, activity)
      ? [{ id, managerId, endpointId, activatedAt }]
      : []
  })
}

function exportable(row: Pick<Row, "scopeKind" | "scopeId">, owner: Owner, drop: DropRow | undefined) {
  if (!drop || drop.ownerBanned || !live(drop) || !belongs(drop, owner) || inNotes(drop)) return false
  if (row.scopeKind === "drop") return drop.id === row.scopeId
  if (row.scopeKind === "folder") return Boolean(drop.ancestors?.some((above) => above.id === row.scopeId))
  return true
}

async function revoked(row: Row, owner: Owner, policy: WebhookTeamPolicy | undefined, event?: H3Event) {
  if (!allowedHosts(policy, event).includes(row.host)) return "access_lost" as const
  const manager = await identityOf(row.managerId)
  if (!manager || !ownersOpen(owner, event) || !mayManage(manager, owner, policy)) return "manager_lost" as const
  return null
}

export async function pauseForDelivery(
  row: Pick<Row, "id" | "managerId" | "endpointId" | "activatedAt">,
  reason: WebhookPausedReason,
) {
  const [paused] = await db
    .update(webhooks)
    .set({ state: "paused", pausedReason: reason, updatedAt: Date.now() })
    .where(
      and(
        eq(webhooks.id, row.id),
        eq(webhooks.state, "active"),
        eq(webhooks.managerId, row.managerId),
        sql`${webhooks.endpointId} IS ${row.endpointId}`,
        sql`${webhooks.activatedAt} IS ${row.activatedAt}`,
      ),
    )
    .returning({ id: webhooks.id, ownerKind: webhooks.ownerKind, ownerId: webhooks.ownerId })
  if (!paused) return false
  const gap = await retireEndpoint(row, "disable")
  await audit(undefined, null, paused, "paused", { reason, ...gap })
  return true
}

interface WebhookDelivery {
  activatedAt: number
  webhookId: string
  revision: number
  managerId: string
  endpointId: string | null
  host: string
  url: string
  secret: string
  payload: WebhookPayload
}

export async function authorizeDelivery(
  id: string,
  activity: ActivityEvent,
  event?: H3Event,
): Promise<WebhookDelivery | null> {
  const [row] = await db.select().from(webhooks).where(eq(webhooks.id, id)).limit(1)
  if (!row || row.state !== "active" || row.cursor === null || row.activatedAt === null) return null
  if (!sends(row, activity)) return null
  const owner = ownerOf(row)
  const reason = await revoked(row, owner, owner.kind === "team" ? await teamPolicy(owner.id) : undefined, event)
  if (reason) {
    await pauseForDelivery(row, reason)
    return null
  }
  if (!exportable(row, owner, (await findDrop(activity.dropId, event)) ?? undefined)) return null
  return {
    activatedAt: row.activatedAt,
    webhookId: row.id,
    revision: row.revision,
    managerId: row.managerId,
    endpointId: row.endpointId,
    host: row.host,
    url: await opened(row, "url", row.url, event),
    secret: await opened(row, "secret", row.secret, event),
    payload: webhookPayload(activity),
  }
}

export async function pruneWebhooks(now = Date.now()) {
  const expired = await db
    .delete(webhooks)
    .where(
      and(
        eq(webhooks.state, "draft"),
        lt(webhooks.createdAt, now - WEBHOOK_LIMITS.draftMs),
        or(sql`${webhooks.verifiedRevision} IS NULL`, ne(webhooks.verifiedRevision, webhooks.revision)),
      ),
    )
    .returning()
  for (const row of expired) await audit(undefined, null, row, "expired")
  await db.delete(webhookSends).where(lt(webhookSends.at, now - HOUR))
  return { expired: expired.length }
}
