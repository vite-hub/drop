import { sql } from "drizzle-orm"
import { decodeHTMLAttribute } from "entities"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { MAX_QUIZ_BLOCKS, QUIZ_KINDS, type QuizAnswerRequest, type QuizKind } from "#shared/quiz"
import type { DropQuiz, PollVoter, QuizAnswer, QuizResult } from "#shared/types"
import type { H3Event } from "vite-hub/server"
import type { DropRow } from "./drops"
import type { Identity } from "./identity"
import { logError } from "./logs"

const TABLE = [
  "CREATE TABLE IF NOT EXISTS `drop_answers` (`link` text NOT NULL, `question` text NOT NULL, `user_id` text NOT NULL, `kind` text NOT NULL, `first_choice` text NOT NULL, `first_correct` integer, `choice` text NOT NULL, `correct` integer, `attempts` integer NOT NULL, `created_at` integer NOT NULL, `updated_at` integer NOT NULL, PRIMARY KEY(`link`, `question`, `user_id`))",
  "CREATE INDEX IF NOT EXISTS `drop_answers_user_idx` ON `drop_answers` (`link`, `user_id`)",
  "CREATE TRIGGER IF NOT EXISTS `drop_answers_drop_delete` AFTER DELETE ON `drops` BEGIN DELETE FROM `drop_answers` WHERE `link` = OLD.id; END",
  "CREATE TRIGGER IF NOT EXISTS `drop_answers_user_delete` AFTER DELETE ON `user` BEGIN DELETE FROM `drop_answers` WHERE `user_id` = OLD.id; END",
]
const ADDED_COLUMNS = {
  first_session: "text",
  first_sequence: "integer",
  session: "text",
  sequence: "integer",
  first_issued_at: "integer",
  issued_at: "integer",
  note: "text",
  note_at: "integer",
  note_session: "text",
  note_sequence: "integer",
  note_issued_at: "integer",
}
let table: Promise<void> | undefined
function ensureTable() {
  table ??= (async () => {
    for (const statement of TABLE) await db.run(sql.raw(statement))
    const columns = await db.all<{ name: string }>(sql`PRAGMA table_info(drop_answers)`)
    for (const [name, type] of Object.entries(ADDED_COLUMNS)) {
      if (columns.some((column) => column.name === name)) continue
      try {
        await db.run(sql.raw(`ALTER TABLE drop_answers ADD COLUMN ${name} ${type}`))
      } catch (error) {
        if (!/duplicate column name/i.test(`${String(error)} ${error instanceof Error ? String(error.cause) : ""}`))
          throw error
      }
    }
  })().catch((error: unknown) => {
    table = undefined
    throw error
  })
  return table
}

const reading = <T>(read: () => Promise<T>) =>
  read().catch(async (error: unknown) => {
    if (
      !/no such (?:table|column|index)/i.test(`${String(error)} ${error instanceof Error ? String(error.cause) : ""}`)
    )
      throw error
    table = undefined
    await ensureTable()
    return read()
  })

export const answerable = (row: Pick<DropRow, "kind" | "expired">, who: Identity | null) =>
  who?.actorKind === "browser" && row.kind === "markdown" && !row.expired

function newerOrder(session: string, sequence: string, issuedAt: string, savedAt: string) {
  const page = sql.raw(session)
  const number = sql.raw(sequence)
  const issued = sql.raw(issuedAt)
  const previousIssuedAt = sql`min(${issued}, (${sql.raw(savedAt)} + 1) * 1000 - 1)`
  return sql`CASE
    WHEN excluded.${page} = ${page} THEN excluded.${number} > ${number}
    WHEN excluded.${issued} IS NOT NULL THEN ${issued} IS NULL OR excluded.${issued} > ${previousIssuedAt}
      OR (excluded.${issued} = ${previousIssuedAt} AND excluded.${page} > ${page})
    WHEN excluded.${page} IS NOT NULL THEN ${issued} IS NULL
    ELSE ${page} IS NULL END`
}

export async function recordAnswer(link: string, userId: string, answer: QuizAnswerRequest, now = Date.now()) {
  await ensureTable()
  const choice = JSON.stringify(answer.choice)
  const correct = answer.correct === null ? null : Number(answer.correct)
  const session = answer.order?.session ?? null
  const sequence = answer.order?.sequence ?? null
  const issuedAt = answer.order?.issuedAt === undefined ? null : Math.min(answer.order.issuedAt, (now + 1) * 1000 - 1)
  const note = answer.kind === "poll" ? answer.note : undefined
  const previousFirstIssuedAt = sql`min(first_issued_at, (created_at + 1) * 1000 - 1)`
  const first = sql`(excluded.first_session = first_session AND excluded.first_sequence < first_sequence)
    OR (excluded.first_session <> first_session AND (excluded.first_issued_at < ${previousFirstIssuedAt}
      OR (excluded.first_issued_at = ${previousFirstIssuedAt} AND excluded.first_session < first_session)))`
  const latest = newerOrder("session", "sequence", "issued_at", "updated_at")
  const latestNote = sql`excluded.note_at IS NOT NULL AND ${newerOrder("note_session", "note_sequence", "note_issued_at", "note_at")}`
  const kept = await db.all<{
    choice: string
    correct: number | null
    note: string | null
    session: string | null
    sequence: number | null
  }>(sql`INSERT INTO drop_answers
      (link, question, user_id, kind, first_choice, first_correct, choice, correct, attempts, created_at, updated_at,
       first_session, first_sequence, session, sequence, first_issued_at, issued_at, note, note_at,
       note_session, note_sequence, note_issued_at)
    SELECT ${link}, ${answer.id}, ${userId}, ${answer.kind}, ${choice}, ${correct}, ${choice}, ${correct}, 1, ${now}, ${now},
      ${session}, ${sequence}, ${session}, ${sequence}, ${issuedAt}, ${issuedAt}, ${note || null},
      ${note === undefined ? null : now}, ${note === undefined ? null : session},
      ${note === undefined ? null : sequence}, ${note === undefined ? null : issuedAt}
    WHERE EXISTS (SELECT 1 FROM drop_answers WHERE link = ${link} AND question = ${answer.id})
      OR (SELECT count(DISTINCT question) FROM drop_answers WHERE link = ${link}) < ${MAX_QUIZ_BLOCKS}
    ON CONFLICT (link, question, user_id) DO UPDATE SET
      first_choice = CASE WHEN ${first} THEN excluded.first_choice ELSE first_choice END,
      first_correct = CASE WHEN ${first} THEN excluded.first_correct ELSE first_correct END,
      first_session = CASE WHEN ${first} THEN excluded.first_session ELSE first_session END,
      first_sequence = CASE WHEN ${first} THEN excluded.first_sequence ELSE first_sequence END,
      first_issued_at = CASE WHEN ${first} THEN COALESCE(excluded.first_issued_at, first_issued_at) ELSE first_issued_at END,
      kind = CASE WHEN ${latest} THEN excluded.kind ELSE kind END,
      choice = CASE WHEN ${latest} THEN excluded.choice ELSE choice END,
      correct = CASE WHEN ${latest} THEN excluded.correct ELSE correct END,
      updated_at = CASE WHEN ${latest} THEN excluded.updated_at ELSE updated_at END,
      session = CASE WHEN ${latest} THEN excluded.session ELSE session END,
      sequence = CASE WHEN ${latest} THEN excluded.sequence ELSE sequence END,
      issued_at = CASE WHEN ${latest} THEN COALESCE(excluded.issued_at, issued_at) ELSE issued_at END,
      note = CASE WHEN ${latestNote} THEN excluded.note ELSE note END,
      note_at = CASE WHEN ${latestNote} THEN excluded.note_at
        WHEN note IS NOT NULL THEN COALESCE(note_at, updated_at) ELSE note_at END,
      note_session = CASE WHEN ${latestNote} THEN excluded.note_session ELSE note_session END,
      note_sequence = CASE WHEN ${latestNote} THEN excluded.note_sequence ELSE note_sequence END,
      note_issued_at = CASE WHEN ${latestNote} THEN COALESCE(excluded.note_issued_at, note_issued_at) ELSE note_issued_at END,
      attempts = attempts + 1
    RETURNING choice, correct, note, session, sequence`)
  const row = kept[0]
  return row
    ? { answer: latestAnswer(answer.kind, row), applied: row.session === session && row.sequence === sequence }
    : false
}

const latestAnswer = (kind: QuizKind, row: { choice: string; correct: number | null; note: unknown }): QuizAnswer => ({
  choice: v.parse(Keys, row.choice),
  correct: v.parse(Correct, row.correct),
  ...(kind === "poll" ? { note: v.parse(Note, row.note) } : {}),
})

const Keys = v.pipe(v.string(), v.parseJson(), v.array(v.string()))
const Correct = v.pipe(
  v.nullable(v.number()),
  v.transform((value) => (value === null ? null : value === 1)),
)
const Note = v.pipe(
  v.nullable(v.string()),
  v.transform((value) => value ?? ""),
)

const AnswerRow = v.object({
  question: v.string(),
  kind: v.picklist(QUIZ_KINDS),
  first_choice: Keys,
  first_correct: Correct,
  choice: v.string(),
  correct: v.nullable(v.number()),
  note: v.nullable(v.string()),
  attempts: v.number(),
  updated_at: v.number(),
})

export interface StoredAnswer {
  id: string
  kind: QuizKind
  first: QuizAnswer
  latest: QuizAnswer
  attempts: number
  answeredAt: number
}

export async function answersOf(link: string, userId: string): Promise<StoredAnswer[]> {
  const rows = await reading(() =>
    db.all(sql`SELECT question, kind, first_choice, first_correct, choice, correct, note, attempts, updated_at
      FROM drop_answers WHERE link = ${link} AND user_id = ${userId} ORDER BY created_at, question`),
  )
  return rows.map((row) => {
    const answer = v.parse(AnswerRow, row)
    return {
      id: answer.question,
      kind: answer.kind,
      first: { choice: answer.first_choice, correct: answer.first_correct },
      latest: latestAnswer(answer.kind, answer),
      attempts: answer.attempts,
      answeredAt: answer.updated_at,
    }
  })
}

export interface PollNote {
  voter: string
  choice: string[]
  note: string
  at: number
}

export async function pollNotes(link: string): Promise<Map<string, PollNote[]>> {
  const rows = await reading(() =>
    db.all<{ question: string; voter: string | null; choice: string; note: string; at: number }>(sql`
      SELECT a.question, u.name AS voter, a.choice, a.note, COALESCE(a.note_at, a.updated_at) AS at FROM drop_answers a
      LEFT JOIN user u ON u.id = a.user_id
      WHERE a.link = ${link} AND a.kind = 'poll' AND a.note IS NOT NULL
      ORDER BY at, a.user_id`),
  )
  const notes = new Map<string, PollNote[]>()
  for (const row of rows) {
    const list = notes.get(row.question) ?? []
    list.push({ voter: row.voter ?? "Someone", choice: v.parse(Keys, row.choice), note: row.note, at: row.at })
    notes.set(row.question, list)
  }
  return notes
}

export type QuizTally = QuizResult & { kind: Exclude<QuizKind, "recall"> }

type Among = { answeredBy?: string; question?: string }
const onlyAmong = (link: string, among: Among) =>
  among.question !== undefined
    ? sql` AND a.question = ${among.question}`
    : among.answeredBy !== undefined
      ? sql` AND a.question IN (
          SELECT question FROM drop_answers INDEXED BY drop_answers_user_idx
          WHERE link = ${link} AND user_id = ${among.answeredBy}
        )`
      : sql``

export async function quizResults(link: string, among: Among = {}): Promise<Map<string, QuizTally>> {
  const only = onlyAmong(link, among)
  const counted = sql`CASE a.kind WHEN 'poll' THEN a.choice ELSE a.first_choice END`
  const rows = await reading(() =>
    db.all<{ question: string; option: string | null; people: number; kind: string | null }>(sql`
      SELECT a.question, o.value AS option, count(*) AS people, NULL AS kind
      FROM drop_answers a, json_each(${counted}) o
      WHERE a.link = ${link} AND a.kind <> 'recall'${only}
      GROUP BY a.question, o.value
      UNION ALL
      SELECT a.question, NULL, count(*), max(a.kind) FROM drop_answers a
      WHERE a.link = ${link} AND a.kind <> 'recall' AND ${counted} <> '[]'${only}
      GROUP BY a.question`),
  )
  const tallies = new Map<string, { kind: QuizTally["kind"]; counts: Map<string, number>; total: number }>()
  for (const row of rows) {
    let tally = tallies.get(row.question)
    if (!tally) tallies.set(row.question, (tally = { kind: "question", counts: new Map(), total: 0 }))
    if (row.option === null) {
      tally.total = row.people
      tally.kind = row.kind === "poll" ? "poll" : "question"
    } else tally.counts.set(row.option, row.people)
  }
  return new Map(
    [...tallies].map(([id, { kind, counts, total }]) => [id, { kind, counts: Object.fromEntries(counts), total }]),
  )
}

const POLL_FACES = 3

export async function pollVoters(
  link: string,
  reader: string,
  question?: string,
): Promise<Map<string, Record<string, PollVoter[]>>> {
  const only = question === undefined ? sql`` : sql` AND question = ${question}`
  const rows = await reading(() =>
    db.all<{ question: string; option: string; name: string | null; image: string | null; mine: number }>(sql`
      SELECT question, option, name, image, mine FROM (
        SELECT a.question, o.value AS option, u.name, u.image, a.user_id = ${reader} AS mine,
          row_number() OVER (
            PARTITION BY a.question, o.value ORDER BY a.user_id = ${reader} DESC, a.updated_at, a.user_id
          ) AS place
        FROM drop_answers a JOIN json_each(a.choice) o LEFT JOIN user u ON u.id = a.user_id
        WHERE a.link = ${link} AND a.kind = 'poll'
          AND a.question IN (
            SELECT question FROM drop_answers
            WHERE link = ${link} AND user_id = ${reader} AND kind = 'poll' AND choice <> '[]'${only}
          )
      ) WHERE place <= ${POLL_FACES} ORDER BY question, option, place`),
  )
  const voters = new Map<string, Record<string, PollVoter[]>>()
  for (const row of rows) {
    const options = voters.get(row.question) ?? {}
    voters.set(row.question, options)
    ;(options[row.option] ??= []).push({
      name: row.mine ? "You" : (row.name ?? "Someone"),
      ...(row.image ? { image: row.image } : {}),
    })
  }
  return voters
}

export async function quizOf(row: Pick<DropRow, "id">, userId: string, event?: H3Event): Promise<DropQuiz> {
  const link = row.id
  try {
    const [mine, results, voters] = await Promise.all([
      answersOf(link, userId),
      quizResults(link, { answeredBy: userId }),
      pollVoters(link, userId),
    ])
    return {
      answers: Object.fromEntries(mine.map((answer) => [answer.id, answer.latest])),
      results: Object.fromEntries(
        [...results].map(([id, { counts, total }]) => [
          id,
          { counts, total, ...(voters.has(id) ? { voters: voters.get(id) } : {}) },
        ]),
      ),
    }
  } catch (error) {
    logError(event, error, { action: "drop-answers" })
    return { answers: {}, results: {} }
  }
}

export function quizBlocks(html: string) {
  const blocks = new Map<string, { kind: string; keys: Set<string>; correct: Set<string> }>()
  const found = [...html.matchAll(/<[a-z][^>]*\sdata-quiz-id="([^"]*)"[^>]*>/gi)]
  for (const [index, match] of found.entries()) {
    if (blocks.size >= MAX_QUIZ_BLOCKS) break
    const id = decodeHTMLAttribute(match[1]!)
    const kind = decodeHTMLAttribute(/\sdata-quiz-kind="([^"]*)"/.exec(match[0])?.[1] ?? "")
    if (!kind || blocks.has(id)) continue
    const options = html.slice(match.index + match[0].length, found[index + 1]?.index ?? html.length)
    const keys = new Set<string>()
    const correct = new Set<string>()
    for (const option of options.matchAll(/<[a-z][^>]*\sdata-key="([^"]*)"[^>]*>/gi)) {
      const key = decodeHTMLAttribute(option[1]!)
      keys.add(key)
      if (/\sdata-correct(?=[\s=>])/.test(option[0])) correct.add(key)
    }
    blocks.set(id, {
      kind,
      keys,
      correct,
    })
  }
  return blocks
}
