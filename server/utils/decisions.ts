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
    multiple: v.optional(
      v.pipe(v.boolean(), v.description("true when people may pick more than one option. Leave it out for one.")),
    ),
  }),
  v.description(
    "A decision this version asks people to make, as { question, options: [{ title, detail? }], multiple? }: 2 to 9 options. The reviewer picks one, or several with multiple: true, on the drop's page, and can always write their own answer instead, after the options; read_drop then shows you the question, the options, and the answer (the options picked and any words written, with the version it was made on, and the comments). Each version declares its own: a version published without decision has none, so pass it again when it still applies. Works on any kind of drop.",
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
    ...(input.multiple ? { multiple: true as const } : {}),
  }
}

export const MAX_ANSWER_TEXT = 500

type PickRow = {
  at: number | null
  version: number | null
  choices: DropChoice[] | null
  text: string | null
  question: string | null
  by: string | null
}

function toPick(row: PickRow | undefined, who: Identity | null): DropPick | null {
  if (row?.at == null || row.version == null || row.choices == null || row.question == null) return null
  return {
    choices: row.choices,
    ...(row.text ? { text: row.text } : {}),
    question: row.question,
    version: row.version,
    at: row.at,
    by: who ? row.by : null,
  }
}

async function pickOf(dropId: string, who: Identity | null) {
  const [row] = await db
    .select({
      at: dropPicks.at,
      version: dropPicks.version,
      choices: dropPicks.choices,
      text: dropPicks.text,
      question: dropPicks.question,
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
        choices: dropPicks.choices,
        text: dropPicks.text,
        question: dropPicks.question,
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

export type Answer = { options: number[]; text?: string }

export async function changePick(event: H3Event, drop: DropRow, who: Identity, answer: Answer | null, bound?: number) {
  pickable(drop, who)
  const decision = drop.decision
  if (!decision) throw new HTTPError({ status: 400, statusText: "This drop has no decision." })
  if (answer === null) {
    await db.delete(dropPicks).where(and(eq(dropPicks.dropId, drop.id), eq(dropPicks.version, bound ?? drop.version)))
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
  const version = bound ?? drop.version
  const at = Date.now()
  const saved = await db
    .insert(dropPicks)
    .select(
      db
        .select({
          dropId: drops.id,
          userId: sql<string>`${who.userId}`.as("user_id"),
          choices: sql<string>`${JSON.stringify(choices)}`.as("choices"),
          text: sql<string | null>`${text ?? null}`.as("text"),
          question: sql<string>`${decision.question}`.as("question"),
          version: drops.version,
          at: sql<number>`${at}`.as("at"),
        })
        .from(drops)
        .where(and(eq(drops.id, drop.id), eq(drops.version, version))),
    )
    .onConflictDoUpdate({
      target: dropPicks.dropId,
      set: { userId: who.userId, choices, text: text ?? null, question: decision.question, version, at },
    })
    .returning({ dropId: dropPicks.dropId })
  if (!saved.length)
    throw new HTTPError({ status: 409, statusText: "A newer revision is available. Open it before deciding." })
  await noticeApproval(event, drop)
  return { choices, ...(text ? { text } : {}), question: decision.question, version, at, by: who.name }
}
