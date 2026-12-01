import { and, asc, desc, eq, gt, lt, sql } from "drizzle-orm"
import { HTTPError, type H3Event } from "h3"
import { db } from "vite-hub/database"
import type { HandledTask, QueueTask } from "#shared/queue"
import type { QuizAnswer } from "#shared/types"
import { dropQueueScans, dropQueueTasks, dropVersions } from "../databases/default/index"
import { type DropRow, readText } from "./drops"
import { queueTasks } from "./markdown-queue"

const SCAN_BATCH = 40
const SCAN_LIMIT = 400
const ROWS_PER_INSERT = 15
const MAX_HANDLED = 500

async function tasksIn(key: string, event?: H3Event): Promise<QueueTask[]> {
  const { renderMarkdownCached } = await import("./markdown-document")
  try {
    return queueTasks((await renderMarkdownCached(key, () => readText(key), event)).html)
  } catch (error) {
    if (error instanceof HTTPError && error.status === 404) return []
    throw error
  }
}

async function record(dropId: string, version: number, tasks: QueueTask[]) {
  for (let at = 0; at < tasks.length; at += ROWS_PER_INSERT) {
    const rows = tasks.slice(at, at + ROWS_PER_INSERT).map((task) => ({
      dropId,
      taskId: task.id,
      title: task.title,
      options: task.options,
      firstVersion: version,
      lastVersion: version,
    }))
    await db
      .insert(dropQueueTasks)
      .values(rows)
      .onConflictDoUpdate({
        target: [dropQueueTasks.dropId, dropQueueTasks.taskId],
        set: {
          title: sql`CASE WHEN excluded.last_version >= ${dropQueueTasks.lastVersion} THEN excluded.title ELSE ${dropQueueTasks.title} END`,
          options: sql`CASE WHEN excluded.last_version >= ${dropQueueTasks.lastVersion} THEN excluded.options ELSE ${dropQueueTasks.options} END`,
          firstVersion: sql`min(${dropQueueTasks.firstVersion}, excluded.first_version)`,
          lastVersion: sql`max(${dropQueueTasks.lastVersion}, excluded.last_version)`,
        },
      })
  }
  await db
    .insert(dropQueueScans)
    .values({ dropId, version })
    .onConflictDoUpdate({
      target: dropQueueScans.dropId,
      set: { version: sql`max(${dropQueueScans.version}, excluded.version)` },
    })
}

async function scan(drop: DropRow, event?: H3Event) {
  const [cursor] = await db
    .select({ version: dropQueueScans.version })
    .from(dropQueueScans)
    .where(eq(dropQueueScans.dropId, drop.id))
  let from = cursor?.version ?? 0
  for (let scanned = 0; from < drop.version && scanned < SCAN_LIMIT; scanned += SCAN_BATCH) {
    const older = await db
      .select({ version: dropVersions.version, kind: dropVersions.kind, blobKey: dropVersions.blobKey })
      .from(dropVersions)
      .where(
        and(eq(dropVersions.dropId, drop.id), gt(dropVersions.version, from), lt(dropVersions.version, drop.version)),
      )
      .orderBy(asc(dropVersions.version))
      .limit(SCAN_BATCH)
    const batch = older.length < SCAN_BATCH ? [...older, drop] : older
    for (const { version, kind, blobKey } of batch) {
      await record(drop.id, version, kind === "markdown" && blobKey ? await tasksIn(blobKey, event) : [])
      from = version
    }
  }
}

export async function handledTasks(
  drop: DropRow,
  answers: Map<string, QuizAnswer>,
  event?: H3Event,
): Promise<HandledTask[]> {
  if (drop.kind !== "markdown" || !drop.blobKey) return []
  await scan(drop, event)
  const current = new Set((await tasksIn(drop.blobKey, event)).map((task) => task.id))
  const next = sql`${dropQueueTasks.lastVersion} + 1`
  const rows = await db
    .select({
      id: dropQueueTasks.taskId,
      title: dropQueueTasks.title,
      options: dropQueueTasks.options,
      version: dropQueueTasks.lastVersion,
      handledAt: dropVersions.createdAt,
    })
    .from(dropQueueTasks)
    .leftJoin(dropVersions, and(eq(dropVersions.dropId, dropQueueTasks.dropId), eq(dropVersions.version, next)))
    .where(and(eq(dropQueueTasks.dropId, drop.id), lt(dropQueueTasks.lastVersion, drop.version)))
    .orderBy(desc(dropQueueTasks.lastVersion), asc(dropQueueTasks.taskId))
    .limit(MAX_HANDLED)
  return rows
    .filter((row) => !current.has(row.id))
    .map((row) => ({
      ...row,
      handledAt: row.handledAt ?? (row.version + 1 === drop.version ? drop.createdAt : null),
      answer: answers.get(row.id) ?? null,
    }))
}
