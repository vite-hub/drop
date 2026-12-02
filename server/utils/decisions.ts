import { and, eq, inArray, sql } from "drizzle-orm"
import { type H3Event, HTTPError } from "h3"
import * as v from "valibot"
import { chunkParameters, db } from "vite-hub/database"
import type { DropChoice, DropPick } from "#shared/types"
import { dropPicks, drops, user } from "../databases/default/index"
import { permissions } from "./drops/access"
import type { DropRow } from "./drops/types"
import type { Identity } from "./identity"
import { MAX_POLLS_MARKDOWN, pollsOf } from "./decision-polls"
import { isAttachment } from "./nodes"
import { noticeApproval } from "./presence"

export const DecisionsInput = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(MAX_POLLS_MARKDOWN),
  v.description(
    'Questions this version asks people to answer, written as comark-ui ::poll blocks and nothing else, 1 to 10 of them. Each poll needs an #id, its question on the next line, and 2 to 9 options as "- [ ] Option", with an optional "> detail" line under an option, {recommended} after the one you would pick, multiple when people may pick several, and note="placeholder" for the box where they write their own answer. Example: "::poll{#layout}\\nWhich layout?\\n\\n- [ ] Rows {recommended}\\n  > Scans fastest.\\n- [ ] Cards\\n::". Drop shows them as a checklist on the drop\'s page, one open at a time, and people can always write their own answer; read_drop then shows each question by its id with its answer (the options picked and any words written, with the version it was made on). Answers follow the id, so keep an id when you reword its question. Each version declares its own: a version published without decisions has none, so pass them again when they still apply. A Markdown doc asks its questions with ::poll blocks in its body instead, so leave this out for one.',
  ),
)

export const toDecisions = (input: string | undefined) => (input === undefined ? undefined : pollsOf(input))

export const MAX_ANSWER_TEXT = 500

type PickRow = {
  id: string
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
    id: row.id,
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
      ? row.decisions?.map((decision) => ({
          ...decision,
          pick: picks.find((pick) => pick.id === decision.id) ?? null,
        }))
      : undefined,
    previousDecisionAnswers: includeRemoved
      ? picks.filter((pick) => !row.decisions?.some(({ id }) => id === pick.id) && pick.version < row.version)
      : [],
  }
}

/** Where a pick's poll sits among the drop's current questions; answers to removed polls go last. */
const place = sql`coalesce((select key from json_each(${drops.decisions}) where json_extract(value, '$.id') = ${dropPicks.questionId}), ${Number.MAX_SAFE_INTEGER})`

export async function picksOf(ids: string[], who: Identity | null) {
  const found = new Map<string, DropPick[]>()
  for (const chunk of chunkParameters(ids, { reserved: 10 }))
    for (const row of await db
      .select({
        dropId: dropPicks.dropId,
        id: dropPicks.questionId,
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
      .orderBy(dropPicks.dropId, place, dropPicks.at)) {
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

export async function changePick(event: H3Event, drop: DropRow, who: Identity, id: string, answer: Answer | null) {
  pickable(drop, who)
  const version = drop.version
  const revision = drop.decisionsRevisedAt ?? 0
  const binding = event.url.searchParams.get("v")
  if (
    (binding !== null && binding !== String(version)) ||
    (event.url.searchParams.get("revision") ?? "0") !== String(revision)
  )
    throw stale()
  const decision = drop.decisions?.find((question) => question.id === id)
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
            eq(dropPicks.questionId, id),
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
          questionId: sql<string>`${id}`.as("question_id"),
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
      target: [dropPicks.dropId, dropPicks.questionId],
      set: { userId: who.userId, choices, text: text ?? null, question: decision.question, version, at },
    })
    .returning({ dropId: dropPicks.dropId })
  if (!saved.length) throw stale()
  await noticeApproval(event, drop)
  return { id, choices, ...(text ? { text } : {}), question: decision.question, version, at, by: who.name }
}
