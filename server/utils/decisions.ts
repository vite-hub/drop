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

const MAX_QUESTIONS = 10

const Question = v.object({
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

export const DecisionInput = v.pipe(
  v.union([Question, v.pipe(v.array(Question), v.minLength(1), v.maxLength(MAX_QUESTIONS))]),
  v.description(
    `What this version asks people to decide: one { question, options: [{ title, detail? }], multiple? } with 2 to 9 options, or a list of up to ${MAX_QUESTIONS} of them when there are several things to decide. Reviewers answer one question at a time on the drop's page: they pick one option, or several with multiple: true, and can always write their own answer instead, after the options. read_drop then shows you each question, its options, and its answer (the options picked and any words written, with the version it was made on, and the comments). Each version declares its own: a version published without decision has none, so pass it again when it still applies. Keep the questions in the same order across versions: an answer belongs to the question at its place in the list. Works on any kind of drop.`,
  ),
)
export type DecisionInput = v.InferOutput<typeof DecisionInput>

export function toDecisions(input: DecisionInput | undefined): DropDecision[] | undefined {
  if (!input) return undefined
  return (Array.isArray(input) ? input : [input]).map((one) => ({
    question: one.question.trim(),
    options: one.options.map(({ title, detail }) =>
      detail?.trim() ? { title: title.trim(), detail: detail.trim() } : { title: title.trim() },
    ),
    ...(one.multiple ? { multiple: true as const } : {}),
  }))
}

export const questionsOf = (stored: DropRow["decision"]): DropDecision[] =>
  !stored ? [] : Array.isArray(stored) ? stored : [stored]

export const MAX_ANSWER_TEXT = 500

type PickRow = {
  index: number | null
  at: number | null
  version: number | null
  choices: DropChoice[] | null
  text: string | null
  question: string | null
  by: string | null
  revisedAt: number | null
}

const revisionAt = (index: number | typeof dropPicks.questionIndex) => sql<number>`coalesce(
  case when json_type(${drops.decision}) = 'array'
    then json_extract(${drops.decision}, '$[' || cast(${index} as integer) || '].revisedAt')
    else json_extract(${drops.decision}, '$.revisedAt') end, 0)`

export const reviseDecision = (now: number) => {
  const revision = sql`max(${now}, ${revisionAt(0)} + 1,
    coalesce((select max(${dropPicks.at}) from ${dropPicks} where ${dropPicks.dropId} = ${drops.id}), 0) + 1)`
  return sql`case
    when json_type(${drops.decision}) = 'array' then (
      select json_group_array(json_set(value, '$.revisedAt', ${revision}) order by key) from json_each(${drops.decision})
    )
    when ${drops.decision} is not null then json_set(${drops.decision}, '$.revisedAt', ${revision}) end`
}

function toPick(row: PickRow | undefined, who: Identity | null): DropPick | null {
  if (row?.at == null || row.index == null || row.version == null || row.choices == null || row.question == null)
    return null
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

const pickColumns = {
  index: dropPicks.questionIndex,
  at: dropPicks.at,
  version: dropPicks.version,
  choices: dropPicks.choices,
  text: dropPicks.text,
  question: dropPicks.question,
  by: user.name,
  revisedAt: revisionAt(dropPicks.questionIndex),
}

export async function decisionsOf(row: Pick<DropRow, "id" | "decision">, who: Identity | null) {
  const questions = questionsOf(row.decision)
  if (!questions.length) return undefined
  const rows = await db
    .select(pickColumns)
    .from(dropPicks)
    .innerJoin(drops, eq(drops.id, dropPicks.dropId))
    .leftJoin(user, eq(user.id, dropPicks.userId))
    .where(eq(dropPicks.dropId, row.id))
  const picks = new Map(rows.map((one) => [one.index, toPick(one, who)]))
  return questions.map((question, index) => ({ ...question, pick: picks.get(index) ?? null }))
}

export async function picksOf(ids: string[], who: Identity | null) {
  const found = new Map<string, DropPick[]>()
  for (const chunk of chunkParameters(ids, { reserved: 10 }))
    for (const row of await db
      .select({ dropId: dropPicks.dropId, ...pickColumns })
      .from(dropPicks)
      .innerJoin(drops, eq(drops.id, dropPicks.dropId))
      .leftJoin(user, eq(user.id, dropPicks.userId))
      .where(inArray(dropPicks.dropId, chunk))) {
      const pick = toPick(row, who)
      if (pick) found.set(row.dropId, [...(found.get(row.dropId) ?? []), pick])
    }
  for (const picks of found.values()) picks.sort((a, b) => a.index - b.index)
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
  const questions = questionsOf(drop.decision)
  const decision = Number.isInteger(index) ? questions[index] : undefined
  const version = drop.version
  const revision = decision?.revisedAt ?? 0
  const binding = event.url.searchParams.get("v")
  if (
    (binding !== null && binding !== String(version)) ||
    (event.url.searchParams.get("revision") ?? "0") !== String(revision)
  )
    throw stale()
  if (!questions.length) throw new HTTPError({ status: 400, statusText: "This drop has no decision." })
  if (!decision) throw new HTTPError({ status: 400, statusText: "That question doesn't exist." })
  const current = and(eq(drops.id, drop.id), eq(drops.version, version), eq(revisionAt(index), revision))!
  if (answer === null) {
    const [matched] = await db.batch([
      db.select({ id: drops.id }).from(drops).where(current),
      db
        .delete(dropPicks)
        .where(
          and(
            eq(dropPicks.dropId, drop.id),
            eq(dropPicks.version, version),
            eq(dropPicks.questionIndex, index),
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
          userId: sql<string>`${who.userId}`.as("user_id"),
          questionIndex: sql<number>`${index}`.as("question_index"),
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
      target: [dropPicks.dropId, dropPicks.questionIndex],
      set: { userId: who.userId, choices, text: text ?? null, question: decision.question, version, at },
    })
    .returning({ dropId: dropPicks.dropId })
  if (!saved.length) throw stale()
  await noticeApproval(event, drop)
  return { index, choices, ...(text ? { text } : {}), question: decision.question, version, at, by: who.name }
}
