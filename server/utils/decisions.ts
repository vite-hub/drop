import { eq, inArray } from "drizzle-orm"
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
      v.maxLength(8),
      v.description("Two to eight choices, each a short title and an optional detail of a sentence or two."),
    ),
  }),
  v.description(
    "A decision this version asks people to make, as { question, options: [{ title, detail? }] }: 2 to 8 options. The reviewer picks one on the drop's page; read_drop then shows you the question, the options, and the pick (with the version it was made on, and the comments). Each version declares its own: a version published without decision has none, so pass it again when it still applies. Works on any kind of drop.",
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

type PickRow = { at: number | null; version: number | null; option: number | null; by: string | null }

export function toPick(row: PickRow | undefined, who: Identity | null): DropPick | null {
  if (row?.at == null || row.version == null || row.option == null) return null
  return { option: row.option, version: row.version, at: row.at, by: who ? row.by : null }
}

export async function pickOf(dropId: string, who: Identity | null) {
  const [row] = await db
    .select({ at: dropPicks.at, version: dropPicks.version, option: dropPicks.option, by: user.name })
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
  const found = new Map<string, { decision: DropDecision; pick: DropPick }>()
  for (const chunk of chunkParameters(ids, { reserved: 10 }))
    for (const row of await db
      .select({
        dropId: dropPicks.dropId,
        at: dropPicks.at,
        version: dropPicks.version,
        option: dropPicks.option,
        by: user.name,
        decision: drops.decision,
      })
      .from(dropPicks)
      .innerJoin(drops, eq(drops.id, dropPicks.dropId))
      .leftJoin(user, eq(user.id, dropPicks.userId))
      .where(inArray(dropPicks.dropId, chunk))) {
      const pick = toPick(row, who)
      if (pick && row.decision) found.set(row.dropId, { decision: row.decision, pick })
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

export async function changePick(event: H3Event, drop: DropRow, who: Identity, option: number | null) {
  pickable(drop, who)
  if (!drop.decision) throw new HTTPError({ status: 400, statusText: "This drop has no decision." })
  if (option === null) {
    await db.delete(dropPicks).where(eq(dropPicks.dropId, drop.id))
    await noticeApproval(event, drop)
    return { ok: true as const }
  }
  if (!Number.isInteger(option) || option < 0 || option >= drop.decision.options.length)
    throw new HTTPError({ status: 400, statusText: "That option doesn't exist." })
  const values = { dropId: drop.id, userId: who.userId, option, version: drop.version, at: Date.now() }
  await db
    .insert(dropPicks)
    .values(values)
    .onConflictDoUpdate({
      target: dropPicks.dropId,
      set: { userId: values.userId, option, version: values.version, at: values.at },
    })
  await noticeApproval(event, drop)
  return { option, version: values.version, at: values.at, by: who.name }
}
