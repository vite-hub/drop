import { and, eq, inArray, sql } from "drizzle-orm"
import { type H3Event, HTTPError } from "h3"
import * as v from "valibot"
import { chunkParameters, db } from "vite-hub/database"
import type { DropDecision, DropPick } from "#shared/types"
import { dropPicks, drops, user } from "../databases/default/index"
import { permissions } from "./drops/access"
import type { DropRow } from "./drops/types"
import type { Identity } from "./identity"
import { isAttachment } from "./nodes"
import { noticeApproval } from "./presence"

export const MAX_OPTION_TITLE = 160
export const MAX_OPTION_DETAIL = 400

export const DecisionInput = v.pipe(
  v.object({
    question: v.pipe(v.string(), v.minLength(1), v.maxLength(160), v.description("The question people answer.")),
    options: v.pipe(
      v.array(
        v.object({
          title: v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_OPTION_TITLE)),
          detail: v.optional(v.pipe(v.string(), v.maxLength(MAX_OPTION_DETAIL))),
        }),
      ),
      v.minLength(2),
      v.maxLength(9),
      v.description("Two to nine choices, each a short title and an optional detail of a sentence or two."),
    ),
  }),
  v.description(
    "A decision this version asks people to make, as { question, options: [{ title, detail? }] }: 2 to 9 options. The reviewer picks one on the drop's page; read_drop then shows you the question, the options, and the pick (with the version it was made on, and the comments). Each version declares its own: a version published without decision has none, so pass it again when it still applies. Works on any kind of drop.",
  ),
)
export type DecisionInput = v.InferOutput<typeof DecisionInput>

export function toDecision(input: DecisionInput | undefined): DropDecision | undefined {
  if (!input) return undefined
  return {
    question: input.question.trim(),
    options: input.options.map(({ title, detail }) =>
      detail?.trim() ? { title: title.trim(), detail: detail.trim() } : { title: title.trim() },
    ),
  }
}

type PickRow = {
  at: number | null
  version: number | null
  option: number | null
  question: string | null
  title: string | null
  by: string | null
}

export function toPick(row: PickRow | undefined, who: Identity | null): DropPick | null {
  if (row?.at == null || row.version == null || row.option == null || row.question == null || row.title == null)
    return null
  return {
    option: row.option,
    question: row.question,
    title: row.title,
    version: row.version,
    at: row.at,
    by: who ? row.by : null,
  }
}

export async function pickOf(dropId: string, who: Identity | null) {
  const [row] = await db
    .select({
      at: dropPicks.at,
      version: dropPicks.version,
      option: dropPicks.option,
      question: dropPicks.question,
      title: dropPicks.title,
      by: user.name,
    })
    .from(dropPicks)
    .leftJoin(user, eq(user.id, dropPicks.userId))
    .where(eq(dropPicks.dropId, dropId))
  return toPick(row, who)
}

export async function decisionOf(row: Pick<DropRow, "id" | "decision">, who: Identity | null) {
  if (!row.decision) return undefined
  return { ...row.decision, pick: await pickOf(row.id, who) }
}

export async function picksOf(ids: string[], who: Identity | null) {
  const found = new Map<string, DropPick>()
  for (const chunk of chunkParameters(ids, { reserved: 10 }))
    for (const row of await db
      .select({
        dropId: dropPicks.dropId,
        at: dropPicks.at,
        version: dropPicks.version,
        option: dropPicks.option,
        question: dropPicks.question,
        title: dropPicks.title,
        by: user.name,
      })
      .from(dropPicks)
      .leftJoin(user, eq(user.id, dropPicks.userId))
      .where(inArray(dropPicks.dropId, chunk))) {
      const pick = toPick(row, who)
      if (pick) found.set(row.dropId, pick)
    }
  return found
}

function pickable(drop: DropRow, who: Identity) {
  if (who.actorKind !== "browser")
    throw new HTTPError({ status: 403, statusText: "Only people can pick an option, not agents." })
  if (drop.trashedAt || drop.expired || isAttachment(drop))
    throw new HTTPError({ status: 400, statusText: "This drop can't take a decision." })
  if (!permissions(drop, who).comment)
    throw new HTTPError({ status: 403, statusText: "Only people who can comment on this drop can pick an option." })
}

export async function changePick(event: H3Event, drop: DropRow, who: Identity, option: number | null, bound?: number) {
  pickable(drop, who)
  if (!drop.decision) throw new HTTPError({ status: 400, statusText: "This drop has no decision." })
  if (option === null) {
    await db
      .delete(dropPicks)
      .where(and(eq(dropPicks.dropId, drop.id), bound === undefined ? undefined : eq(dropPicks.version, bound)))
    await noticeApproval(event, drop)
    return { ok: true as const }
  }
  const chosen = drop.decision.options[option]
  if (!Number.isInteger(option) || !chosen)
    throw new HTTPError({ status: 400, statusText: "That option doesn't exist." })
  const version = bound ?? drop.version
  const at = Date.now()
  const saved = await db
    .insert(dropPicks)
    .select(
      db
        .select({
          dropId: drops.id,
          userId: sql<string>`${who.userId}`.as("user_id"),
          option: sql<number>`${option}`.as("option"),
          question: sql<string>`${drop.decision.question}`.as("question"),
          title: sql<string>`${chosen.title}`.as("title"),
          version: drops.version,
          at: sql<number>`${at}`.as("at"),
        })
        .from(drops)
        .where(and(eq(drops.id, drop.id), eq(drops.version, version))),
    )
    .onConflictDoUpdate({
      target: dropPicks.dropId,
      set: {
        userId: who.userId,
        option,
        question: drop.decision.question,
        title: chosen.title,
        version,
        at,
      },
    })
    .returning({ dropId: dropPicks.dropId })
  if (!saved.length)
    throw new HTTPError({ status: 409, statusText: "A newer revision is available. Open it before deciding." })
  await noticeApproval(event, drop)
  return { option, question: drop.decision.question, title: chosen.title, version, at, by: who.name }
}
