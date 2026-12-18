import { and, desc, eq, gte, inArray, notInArray, or } from "drizzle-orm"
import { PENDING_START_STATUSES } from "everyplace-connect/protocol"
import { type H3Event, HTTPError, readValidatedBody } from "vite-hub/server"
import { db } from "vite-hub/database"
import { type AgentStart, AgentStartSchema, type ResponsibleSession } from "#shared/agent-thread"
import { agentFeedEvents, dropVersions } from "../databases/default/index"
import { agentComputers, connect } from "./agent-feed"
import { notifyAgent } from "./agent-notices"
import { responsibleSession } from "./agent-sessions"
import type { DropRow } from "./drops"
import { logDrop } from "./logs"

type StartRow = typeof agentFeedEvents.$inferSelect

const startsOf = (drop: DropRow) =>
  and(eq(agentFeedEvents.dropId, drop.id), eq(agentFeedEvents.ownerId, drop.ownerId), eq(agentFeedEvents.kind, "start"))

const toLast = (row: StartRow): NonNullable<AgentStart["last"]> => ({
  status: row.status,
  at: row.ackedAt ?? row.createdAt,
  ...(row.session ? { session: row.session } : {}),
})

async function ownersLastAgent(drop: DropRow) {
  if (drop.publisherId === drop.ownerId) return drop.agent
  const [version] = await db
    .select({ agent: dropVersions.agent })
    .from(dropVersions)
    .where(and(eq(dropVersions.dropId, drop.id), eq(dropVersions.publisherId, drop.ownerId)))
    .orderBy(desc(dropVersions.version))
    .limit(1)
  return version?.agent
}

export async function agentStart(drop: DropRow): Promise<AgentStart> {
  const [agent, [last], projects] = await Promise.all([
    ownersLastAgent(drop),
    db.select().from(agentFeedEvents).where(startsOf(drop)).orderBy(desc(agentFeedEvents.seq)).limit(1),
    connect.projects(drop.ownerId),
  ])
  const folder = drop.ancestors?.find((node) => node.ownerId === drop.ownerId && node.agentProject)
  return {
    project: agent?.session?.project ?? folder?.agentProject ?? null,
    projects,
    last: last ? toLast(last) : null,
  }
}

async function sessionGone(drop: DropRow, responsible: ResponsibleSession) {
  const [latest] = await db
    .select({ status: agentFeedEvents.status })
    .from(agentFeedEvents)
    .where(
      and(
        eq(agentFeedEvents.dropId, drop.id),
        notInArray(agentFeedEvents.status, ["sent", "cancelled"]),
        eq(agentFeedEvents.ownerId, drop.ownerId),
        eq(agentFeedEvents.session, responsible.session),
        or(
          gte(agentFeedEvents.createdAt, responsible.at),
          and(eq(agentFeedEvents.kind, "start"), gte(agentFeedEvents.ackedAt, responsible.at)),
        ),
      ),
    )
    .orderBy(desc(agentFeedEvents.ackedAt), desc(agentFeedEvents.seq))
    .limit(1)
  return latest?.status === "gone" || latest?.status === "ended"
}

export const startAllowed = async (drop: DropRow, responsible: ResponsibleSession | null) =>
  !responsible || (await sessionGone(drop, responsible))

export async function startSession(event: H3Event, drop: DropRow): Promise<Omit<AgentStart, "projects">> {
  const { project, requestId } = await readValidatedBody(event, AgentStartSchema)
  const id = `${drop.id}:${drop.ownerId}:${requestId}`
  const asked = async () => {
    const [row] = await db
      .select()
      .from(agentFeedEvents)
      .where(
        and(startsOf(drop), or(eq(agentFeedEvents.id, id), inArray(agentFeedEvents.status, PENDING_START_STATUSES))),
      )
      .orderBy(desc(eq(agentFeedEvents.id, id)))
      .limit(1)
    return row && { project: row.project, last: toLast(row) }
  }
  const earlier = await asked()
  if (earlier) return earlier
  if (!(await startAllowed(drop, await responsibleSession(drop))))
    throw new HTTPError({ status: 409, statusText: "A session already answers for this drop. Send it a message." })
  if (!(await agentComputers(drop.ownerId)).canStart)
    throw new HTTPError({
      status: 409,
      statusText: "None of your computers can start sessions.",
      data: { code: "AGENT_START_OFF" },
    })
  const start = {
    id,
    owner: drop.ownerId,
    kind: "start" as const,
    dropId: drop.id,
    version: drop.version,
    session: null,
    project,
  }
  await connect.add(start)
  await notifyAgent(drop, event)
  logDrop(event, drop, { change: "agent-start" })
  return (await asked())!
}
