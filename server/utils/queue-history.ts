import { and, asc, desc, eq, gt, lt, sql } from "drizzle-orm"
import { HTTPError, type H3Event } from "h3"
import { db } from "vite-hub/database"
import type { HandledTask, QueueHistoryPage, QueueTask } from "#shared/queue"
import { dropQueueScans, dropQueueTasks, dropVersions } from "../databases/default/index"
import { type DropRow, readText } from "./drops"
import { queueTasks } from "./markdown-queue"

const SCAN_BATCH = 16
const SCAN_WRITE_BUDGET = 500
const ROWS_PER_INSERT = 15
const PAGE_SIZE = 200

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
  const writes = []
  for (let at = 0; at < tasks.length; at += ROWS_PER_INSERT) {
    const rows = tasks.slice(at, at + ROWS_PER_INSERT).map((task) => ({
      dropId,
      taskId: task.id,
      title: task.title,
      options: task.options,
      firstVersion: version,
      lastVersion: version,
    }))
    writes.push(
      db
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
        }),
    )
  }
  const cursor = db
    .insert(dropQueueScans)
    .values({ dropId, version })
    .onConflictDoUpdate({
      target: dropQueueScans.dropId,
      set: { version: sql`max(${dropQueueScans.version}, excluded.version)` },
    })
  await db.batch([cursor, ...writes])
}

const scanCursor = (id: string) =>
  db.select({ version: dropQueueScans.version }).from(dropQueueScans).where(eq(dropQueueScans.dropId, id))

async function scan(drop: DropRow, event?: H3Event) {
  const [cursor] = await scanCursor(drop.id)
  let from = cursor?.version ?? 0
  if (from >= drop.version) return true
  const older = await db
    .select({ version: dropVersions.version, kind: dropVersions.kind, blobKey: dropVersions.blobKey })
    .from(dropVersions)
    .where(
      and(eq(dropVersions.dropId, drop.id), gt(dropVersions.version, from), lt(dropVersions.version, drop.version)),
    )
    .orderBy(asc(dropVersions.version))
    .limit(SCAN_BATCH)
  const batch = older.length < SCAN_BATCH ? [...older, drop] : older
  let writes = 0
  for (const { version, kind, blobKey } of batch) {
    const tasks = kind === "markdown" && blobKey ? await tasksIn(blobKey, event) : []
    writes += Math.ceil(tasks.length / ROWS_PER_INSERT) + 1
    if (writes > SCAN_WRITE_BUDGET) break
    await record(drop.id, version, tasks)
    from = version
  }
  return from === drop.version
}

export async function handledTasks(
  drop: DropRow,
  answers: () => Promise<Map<string, NonNullable<HandledTask["answer"]>>>,
  offset: number,
  event?: H3Event,
): Promise<QueueHistoryPage> {
  if (drop.kind !== "markdown" || !drop.blobKey) return { scanning: false, tasks: [], nextOffset: null }
  if (!(await scan(drop, event))) return { scanning: true }
  const next = sql`${dropQueueTasks.lastVersion} + 1`
  const page = db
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
    .limit(PAGE_SIZE + 1)
    .offset(offset)
  const [[[cursor], rows], mine] = await Promise.all([db.batch([scanCursor(drop.id), page]), answers()])
  if (cursor?.version !== drop.version)
    throw new HTTPError({ status: 409, statusText: "The queue changed. Reload to view its history." })
  return {
    scanning: false,
    nextOffset: rows.length > PAGE_SIZE ? offset + PAGE_SIZE : null,
    tasks: rows.slice(0, PAGE_SIZE).map((row) => ({
      ...row,
      handledAt: row.handledAt ?? (row.version + 1 === drop.version ? drop.createdAt : null),
      answer: mine.get(row.id) ?? null,
    })),
  }
}
