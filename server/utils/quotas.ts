import { and, count, eq, exists, inArray, isNull, lt, lte, sql, type SQL } from "drizzle-orm"
import type { BatchItem } from "drizzle-orm/batch"
import { type H3Event, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { blob } from "vite-hub/blob"
import { PUBLISH_BURST, publishBurst } from "./publish-burst"
import {
  MAX_APP_BYTES,
  MAX_APP_FILES,
  MAX_LARGE_FILE_BYTES,
  SERVER_APP_UNPACKED,
  MIB,
  fileSizeError,
  planLimits,
  quotaFailure,
  quotaToolFailure,
  type Plan,
  type QuotaFailure,
  type Usage,
} from "#shared/quotas"
import { useServerEnv } from "vite-hub/env"
import { codeImages, dropFiles, drops, quotaReservations, user } from "../databases/default/index"
import type { Identity } from "./identity"
import { isPaying } from "./teams"
import { appFileChunks, bindQuotaSQL, QUOTA_RESERVATION_TTL_MS, reserveSQL, usageSQL } from "./quota-sql"

type Statement = BatchItem<"sqlite">

const Finished = v.array(v.object({ id: v.string() }))

export function quotaConfig() {
  const { enabled, plan, proDrops, proBytes, proWrites, freeKept, appBytes, appFiles, multipart } =
    useServerEnv().drop.quotas
  const app = enabled ? { files: MAX_APP_FILES, bytes: MAX_APP_BYTES } : { files: appFiles, bytes: appBytes }
  if (![app.files, app.bytes].every((limit) => Number.isSafeInteger(limit) && limit > 0))
    throw new HTTPError({
      status: 500,
      message: "DROP_MAX_APP_BYTES and DROP_MAX_APP_FILES must be positive integers.",
    })
  return {
    enabled,
    defaultPlan: plan,
    pro: { drops: proDrops, bytes: proBytes, writes: proWrites },
    freeKept,
    app,
    multipart: !enabled && multipart,
  }
}

export function checkAppSize(files: number, bytes: number, server = false) {
  const { app } = quotaConfig()
  if (files > app.files) throw new HTTPError({ status: 413, statusText: `An app can have at most ${app.files} files.` })
  if (server && bytes > app.bytes * SERVER_APP_UNPACKED)
    throw new HTTPError({
      status: 413,
      statusText: `An app with a server can unpack to at most ${(app.bytes * SERVER_APP_UNPACKED) / MIB} MiB.`,
    })
  if (!server && bytes > app.bytes)
    throw new HTTPError({ status: 413, statusText: `An app can be at most ${app.bytes / MIB} MiB.` })
}

async function ownerUsage(ownerId: string, month: string) {
  const [row] = await db.all<{ drops: number; bytes: number; writes: number }>(
    bindQuotaSQL(usageSQL, [ownerId, month, Date.now() - QUOTA_RESERVATION_TTL_MS]),
  )
  return row ?? { drops: 0, bytes: 0, writes: 0 }
}

function planOf(stored: string | null | undefined): Plan {
  return stored === "free" || stored === "pro" ? stored : quotaConfig().defaultPlan
}

async function keptCount(ownerId: string) {
  const [row] = await db
    .select({ kept: count() })
    .from(drops)
    .where(
      and(
        eq(drops.ownerId, ownerId),
        eq(drops.lifetime, "keep"),
        isNull(drops.parentId),
        eq(drops.teamFolder, false),
        isNull(drops.trashedAt),
        isNull(drops.role),
      ),
    )
  return row?.kept ?? 0
}

async function ownerPlan(ownerId: string) {
  const [owner] = await db.select({ plan: user.plan }).from(user).where(eq(user.id, ownerId)).limit(1)
  const paid = await isPaying(ownerId)
  const plan = paid && planOf(owner?.plan) === "free" ? "pro" : planOf(owner?.plan)
  return { plan, paid }
}

export async function canOpenApp(ownerId: string) {
  return !quotaConfig().enabled || (await ownerPlan(ownerId)).plan !== "free"
}

async function ownerLimits(ownerId: string) {
  const config = quotaConfig()
  const { plan, paid } = await ownerPlan(ownerId)
  const limits = planLimits(config.enabled ? plan : "unlimited", config.pro, config.freeKept)
  const app = config.enabled ? { files: limits.appFiles, bytes: limits.appBytes } : config.app
  return { enabled: config.enabled, plan, paid, limits, app }
}

export function requireFileSize(file: { name: string; size: number }, limit?: number) {
  const statusText = fileSizeError(file, limit)
  if (statusText) throw new HTTPError({ status: 413, statusText })
}

export async function ownerFileBytes(who: Identity, ownerId: string) {
  if (who.role === "admin") return MAX_LARGE_FILE_BYTES
  return (await ownerLimits(ownerId)).limits.fileBytes
}

const currentMonth = () => new Date().toISOString().slice(0, 7)

export async function getUsage(ownerId: string): Promise<Usage> {
  const { enabled, plan, paid, limits, app } = await ownerLimits(ownerId)
  const month = currentMonth()
  const used = await ownerUsage(ownerId, month)
  return {
    enabled,
    plan,
    month,
    drops: { used: used.drops, limit: limits.drops },
    bytes: { used: used.bytes, limit: limits.bytes },
    writes: { used: used.writes, limit: limits.writes },
    kept: { used: limits.kept === null ? 0 : await keptCount(ownerId), limit: limits.kept },
    app,
    paid,
    selfHostUrl: "/docs/self-host",
  }
}

export async function requireKeepSlot(ownerId: string, life: { lifetime: string }, already: boolean, top: boolean) {
  if (life.lifetime !== "keep" || already || !top || !quotaConfig().enabled) return
  const usage = await getUsage(ownerId)
  if (usage.kept.limit !== null && usage.kept.used >= usage.kept.limit)
    throw new DropQuotaError(quotaFailure("kept", usage.kept.used, usage.kept.limit))
}

export class DropQuotaError extends HTTPError {
  readonly quotaBody: QuotaFailure
  constructor(body: QuotaFailure) {
    super({
      status: body.retryable ? 429 : 402,
      message: body.message,
      data: body,
      body: { ...body },
      headers: body.retryAfterSeconds ? { "Retry-After": String(body.retryAfterSeconds) } : undefined,
    })
    this.quotaBody = body
  }
}

export async function quotaToolResult<T>(operation: () => Promise<T>) {
  try {
    return await operation()
  } catch (error) {
    if (!(error instanceof DropQuotaError)) throw error
    return quotaToolFailure(error.quotaBody)
  }
}

interface Cost {
  drops: number
  bytes: number
  writes: number
  targetId?: string
  docImage?: boolean
  app?: { files: number; bytes: number; server?: boolean }
}

export async function withDropQuota<T>(
  ownerId: string,
  cost: Cost,
  event: H3Event | undefined,
  operation: (quota: {
    commit: (statements: Statement[], success?: SQL) => Promise<void>
    canDiscard: () => boolean
    fileInserts: (rows: (typeof dropFiles.$inferInsert)[]) => Statement[]
  }) => Promise<T>,
): Promise<T> {
  const config = quotaConfig()
  const { limits, app } = config.enabled
    ? await ownerLimits(ownerId)
    : { limits: planLimits("unlimited"), app: config.app }
  const month = currentMonth()
  if (cost.app) {
    if (cost.app.files > app.files) throw new DropQuotaError(quotaFailure("appFiles", cost.app.files, app.files))
    const bytes = app.bytes * (cost.app.server ? SERVER_APP_UNPACKED : 1)
    if (cost.app.bytes > bytes) throw new DropQuotaError(quotaFailure("appBytes", cost.app.bytes, bytes))
  }
  if (event && !useServerEnv().drop.testSignin) {
    const retryAfter = await publishBurst(event, ownerId, cost.docImage)
    if (retryAfter) throw new DropQuotaError(quotaFailure("burstPublishes", PUBLISH_BURST, PUBLISH_BURST, retryAfter))
  }

  const id = crypto.randomUUID()
  const now = Date.now()
  let reserved: { id: string }[]
  try {
    reserved = config.enabled
      ? await db.all<{ id: string }>(
          bindQuotaSQL(reserveSQL, [
            ownerId,
            month,
            now - QUOTA_RESERVATION_TTL_MS,
            id,
            cost.drops,
            cost.bytes,
            cost.writes,
            cost.targetId ?? null,
            now,
            limits.drops === null ? 0 : 1,
            cost.drops,
            limits.drops ?? 0,
            limits.bytes === null ? 0 : 1,
            cost.bytes,
            limits.bytes ?? 0,
            limits.writes === null ? 0 : 1,
            cost.writes,
            limits.writes ?? 0,
          ]),
        )
      : await db
          .insert(quotaReservations)
          .values({
            id,
            ownerId,
            month,
            drops: cost.drops,
            bytes: cost.bytes,
            writes: cost.writes,
            targetId: null,
            createdAt: now,
          })
          .returning({ id: quotaReservations.id })
  } catch (error) {
    if (/quota_pending_target_idx|quota_reservations.target_id/i.test(String(error)))
      throw new HTTPError({ status: 409, message: "This drop is being published. Wait for that publish to finish." })
    throw error
  }
  if (!reserved.length) {
    const used = await ownerUsage(ownerId, month)
    for (const unit of ["drops", "bytes", "writes"] as const) {
      const limit = limits[unit]
      if (limit !== null && cost[unit] > 0 && used[unit] + cost[unit] > limit)
        throw new DropQuotaError(quotaFailure(unit, used[unit], limit))
    }
    throw new HTTPError({
      status: 409,
      message: "Usage changed while publishing. Check usage before publishing again.",
    })
  }

  let committed = false
  let submitted = false
  let cancelled = false
  try {
    const result = await operation({
      canDiscard: () => !submitted || cancelled,
      fileInserts: (rows) => appFileChunks(rows).map((chunk) => db.insert(dropFiles).values(chunk)),
      commit: async (statements, success = sql`1`) => {
        const pending = exists(
          db
            .select({ id: quotaReservations.id })
            .from(quotaReservations)
            .where(and(eq(quotaReservations.id, id), eq(quotaReservations.committed, false))),
        )
        const finish = db
          .insert(quotaReservations)
          .values({
            id,
            ownerId,
            month,
            drops: 0,
            bytes: 0,
            createdAt: now,
            writes: sql`CASE WHEN ${pending} THEN 0 ELSE -1 END`,
          })
          .onConflictDoUpdate({
            target: quotaReservations.id,
            set: {
              committed: true,
              drops: 0,
              bytes: 0,
              writes: sql`CASE WHEN (${success}) THEN ${quotaReservations.writes} ELSE -1 END`,
            },
          })
          .returning({ id: quotaReservations.id })
        const batch: [Statement, ...Statement[]] = [finish]
        batch.unshift(...statements)
        let results
        submitted = true
        try {
          results = await db.batch(batch)
        } catch (error) {
          const [released] = await db
            .delete(quotaReservations)
            .where(and(eq(quotaReservations.id, id), eq(quotaReservations.committed, false)))
            .returning({ id: quotaReservations.id })
            .catch(() => [])
          cancelled = Boolean(released)
          if (!cancelled) {
            const [reservation] = await db
              .select({ committed: quotaReservations.committed })
              .from(quotaReservations)
              .where(eq(quotaReservations.id, id))
              .catch(() => [])
            if (reservation?.committed) {
              committed = true
              return
            }
          }
          if (/CHECK constraint failed.*writes/i.test(String(error)))
            throw new HTTPError({
              status: 409,
              message: "This drop changed while publishing. Read the latest version.",
              cause: error,
            })
          throw error
        }
        const finished = v.safeParse(Finished, results.at(-1))
        committed = finished.success && finished.output.some((row) => row.id === id)
        if (!committed)
          throw new HTTPError({ status: 409, message: "This drop changed while publishing. Read the latest version." })
      },
    })
    if (!committed) throw new Error("Publishing must commit its quota reservation with its metadata.")
    return result
  } finally {
    if (!submitted) await db.delete(quotaReservations).where(eq(quotaReservations.id, id))
  }
}

export async function cleanupQuotaReservations(now: Date) {
  const released = await db
    .delete(quotaReservations)
    .where(
      and(
        eq(quotaReservations.committed, false),
        lt(quotaReservations.createdAt, now.getTime() - QUOTA_RESERVATION_TTL_MS),
      ),
    )
    .returning()
  return {
    released: released.length,
    ...(released.length
      ? { reservations: released.map((row) => ({ ...row, ageMs: now.getTime() - row.createdAt })) }
      : {}),
  }
}

export async function cleanupCodeImages(now: Date) {
  let deleted = 0
  for (;;) {
    const rows = await db
      .select({ key: codeImages.blobKey })
      .from(codeImages)
      .where(lte(codeImages.expiresAt, now.getTime()))
      .limit(80)
    if (!rows.length) return { deleted }
    const keys = rows.map((row) => row.key)
    const [error] = await blob.delete(keys)
    if (error) throw error
    await db.delete(codeImages).where(inArray(codeImages.blobKey, keys))
    deleted += keys.length
  }
}
