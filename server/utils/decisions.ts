import { and, eq, inArray, sql } from "drizzle-orm"
import { type H3Event, HTTPError } from "h3"
import * as v from "valibot"
import { chunkParameters, db } from "vite-hub/database"
import type { DropChoice, DropDecision, DropPick } from "#shared/types"
import { dropPicks, drops, user } from "../databases/default/index"
import { permissions } from "./drops/access"
import type { DropRow } from "./drops/types"
import type { Identity } from "./identity"
import { isAttachment } from "./nodes"
import { noticeApproval } from "./presence"

const MAX_OPTION_TITLE = 160
const MAX_OPTION_DETAIL = 400

const DecisionInput = v.object({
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
  multiple: v.optional(
    v.pipe(v.boolean(), v.description("true when people may pick more than one option. Leave it out for one.")),
  ),
})

export const DecisionsInput = v.pipe(
  v.array(DecisionInput),
  v.minLength(1),
  v.maxLength(5),
  v.description(
    "Questions this version asks people to answer, 1 to 5, each as { question, options: [{ title, detail? }], multiple? } with 2 to 9 options. The reviewer sees one at a time and steps between them, picks one option, or several with multiple: true, and can always write their own answer after the options; read_drop then shows you each question, its options, and its answer (the options picked and any words written, with the version it was made on, and the comments). Ask several only when they are about this same drop. Each version declares its own: a version published without decisions has none, so pass them again when they still apply. Works on any kind of drop.",
  ),
)

export function toDecisions(input: v.InferOutput<typeof DecisionsInput> | undefined): DropDecision[] | undefined {
  return input?.map((decision) => ({
    question: decision.question.trim(),
    options: decision.options.map(({ title, detail }) =>
      detail?.trim() ? { title: title.trim(), detail: detail.trim() } : { title: title.trim() },
    ),
    ...(decision.multiple ? { multiple: true as const } : {}),
  }))
}

export const MAX_ANSWER_TEXT = 500

type PickRow = {
  index: number
  at: number | null
  version: number | null
  choices: DropChoice[] | null
  text: string | null
  question: string | null
  by: string | null
  revisedAt: number | null
}

const revisedAt = sql<number>`coalesce(${drops.decisionsRevisedAt}, 0)`

export const reviseDecisions = (now: number) => sql`
  case when ${drops.decisions} is not null then max(${now}, ${revisedAt} + 1,
    coalesce((select max(${dropPicks.at}) from ${dropPicks} where ${dropPicks.dropId} = ${drops.id}), 0) + 1) end`

function toPick(row: PickRow | undefined, who: Identity | null): DropPick | null {
  if (row?.at == null || row.version == null || row.choices == null || row.question == null) return null
  return {
    index: row.index,
    choices: row.choices,
    ...(row.text ? { text: row.text } : {}),
    question: row.question,
    version: row.version,
    at: row.at,
    by: who ? row.by : null,
    ...(row.at < (row.revisedAt ?? 0) ? { beforeEdit: true as const } : {}),
  }
}

export async function decisionsOf(
  row: Pick<DropRow, "id" | "decisions" | "version">,
  who: Identity | null,
  includeRemoved: boolean,
) {
  const count = row.decisions?.length ?? 0
  if (!count && !includeRemoved) return undefined
  const picks = (await picksOf([row.id], who)).get(row.id) ?? []
  return {
    decisions: count
      ? row.decisions?.map((decision, index) => ({
          ...decision,
          pick: picks.find((pick) => pick.index === index) ?? null,
        }))
      : undefined,
    previousDecisionAnswers: includeRemoved
      ? picks.filter((pick) => pick.index >= count && pick.version < row.version)
      : [],
  }
}

export async function picksOf(ids: string[], who: Identity | null) {
  const found = new Map<string, DropPick[]>()
  for (const chunk of chunkParameters(ids, { reserved: 10 }))
    for (const row of await db
      .select({
        dropId: dropPicks.dropId,
        index: dropPicks.index,
        at: dropPicks.at,
        version: dropPicks.version,
        choices: dropPicks.choices,
        text: dropPicks.text,
        question: dropPicks.question,
        by: user.name,
        revisedAt,
      })
      .from(dropPicks)
      .innerJoin(drops, eq(drops.id, dropPicks.dropId))
      .leftJoin(user, eq(user.id, dropPicks.userId))
      .where(inArray(dropPicks.dropId, chunk))
      .orderBy(dropPicks.dropId, dropPicks.index)) {
      const pick = toPick(row, who)
      if (pick) found.set(row.dropId, [...(found.get(row.dropId) ?? []), pick])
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

export type Answer = { options: number[]; text?: string }

const stale = () =>
  new HTTPError({ status: 409, statusText: "A newer revision is available. Open it before deciding." })

export async function changePick(event: H3Event, drop: DropRow, who: Identity, index: number, answer: Answer | null) {
  pickable(drop, who)
  const version = drop.version
  const revision = drop.decisionsRevisedAt ?? 0
  const binding = event.url.searchParams.get("v")
  if (
    (binding !== null && binding !== String(version)) ||
    (event.url.searchParams.get("revision") ?? "0") !== String(revision)
  )
    throw stale()
  const decision = drop.decisions?.[index]
  if (!decision) throw new HTTPError({ status: 400, statusText: "This drop has no such question." })
  const current = and(eq(drops.id, drop.id), eq(drops.version, version), eq(revisedAt, revision))!
  if (answer === null) {
    const [matched] = await db.batch([
      db.select({ id: drops.id }).from(drops).where(current),
      db
        .delete(dropPicks)
        .where(
          and(
            eq(dropPicks.dropId, drop.id),
            eq(dropPicks.index, index),
            eq(dropPicks.version, version),
            sql`exists (select 1 from ${drops} where ${current})`,
          ),
        ),
    ])
    if (!matched.length) throw stale()
    await noticeApproval(event, drop)
    return { ok: true as const }
  }
  const options = [...new Set(answer.options)].sort((a, b) => a - b)
  if (options.some((option) => !Number.isInteger(option) || !decision.options[option]))
    throw new HTTPError({ status: 400, statusText: "That option doesn't exist." })
  const text = answer.text?.trim() || undefined
  if (!options.length && !text) throw new HTTPError({ status: 400, statusText: "Pick an option or write an answer." })
  if (!decision.multiple && options.length + (text ? 1 : 0) > 1)
    throw new HTTPError({ status: 400, statusText: "This decision takes one answer." })
  const choices = options.map((option) => ({ option, title: decision.options[option]!.title }))
  const at = Math.max(Date.now(), revision)
  const saved = await db
    .insert(dropPicks)
    .select(
      db
        .select({
          dropId: drops.id,
          index: sql<number>`${index}`.as("question_index"),
          userId: sql<string>`${who.userId}`.as("user_id"),
          choices: sql<string>`${JSON.stringify(choices)}`.as("choices"),
          text: sql<string | null>`${text ?? null}`.as("text"),
          question: sql<string>`${decision.question}`.as("question"),
          version: drops.version,
          at: sql<number>`${at}`.as("at"),
        })
        .from(drops)
        .where(current),
    )
    .onConflictDoUpdate({
      target: [dropPicks.dropId, dropPicks.index],
      set: { userId: who.userId, choices, text: text ?? null, question: decision.question, version, at },
    })
    .returning({ dropId: dropPicks.dropId })
  if (!saved.length) throw stale()
  await noticeApproval(event, drop)
  return { index, choices, ...(text ? { text } : {}), question: decision.question, version, at, by: who.name }
}
