import { Buffer } from "node:buffer"
import { and, eq, inArray, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm"
import { blob } from "vite-hub/blob"
import { db } from "vite-hub/database"
import { drops, dropTexts, dropVersions } from "../databases/default/index"
import { type Board, boardText, parseBoard } from "#shared/board"
import { splitFrontmatter } from "#shared/frontmatter"
import { markdownBodyText } from "./document-text"
import { DROP_KINDS } from "#shared/types"

export const MAX_SEARCH_TEXT = 64_000
export const SEARCH_KINDS = ["markdown", "html", "board"] as const

const ENTITIES = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
])

export function searchableText(kind: string, source: string | Board) {
  let text = source
  if (kind === "board" || typeof text !== "string") {
    try {
      text = boardText(typeof source === "string" ? parseBoard(source) : source)
    } catch {
      text = ""
    }
  } else if (kind === "html") {
    text = text
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|template|svg|head|title)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<h1\b[^>]*>[\s\S]*?<\/h1\s*>/i, " ")
      .replace(/<[^>]*>/g, " ")
      .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name: string) => {
        if (name[0] === "#") {
          const code = name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
          return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " "
        }
        return ENTITIES.get(name.toLowerCase()) ?? entity
      })
  } else {
    text = markdownBodyText(splitFrontmatter(text).body.replace(/^\s*#\s[^\n]*\n/, ""))
  }
  for (let end = MAX_SEARCH_TEXT * 2; ; end *= 2) {
    const prefix = text.slice(0, end).replace(/\s+/g, " ").trim()
    if (prefix.length > MAX_SEARCH_TEXT) return prefix.slice(0, MAX_SEARCH_TEXT).replace(/[\uD800-\uDBFF]$/, "")
    if (end >= text.length) return prefix
  }
}

export const searchWords = (query?: string) =>
  query
    ?.toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/^#(?=\d+$)/, ""))
    .filter(Boolean)
    .slice(0, 10) ?? []

export const searchTerms = (query = "") => ({
  query: query.trim().toLowerCase(),
  words: searchWords(query),
})

export const searchKinds = (param?: string | null) => DROP_KINDS.filter((kind) => param?.split(",").includes(kind))

export function likePattern(...parts: string[]) {
  let escaped = ""
  let bytes = 0
  for (const [index, part] of parts.entries()) {
    let gap = index ? "%" : ""
    for (const char of part) {
      const next = gap + (char === "\\" || char === "%" || char === "_" ? `\\${char}` : char)
      bytes += Buffer.byteLength(next)
      if (bytes > 48) return `%${escaped}%`
      escaped += next
      gap = ""
    }
  }
  return `%${escaped}%`
}

function namePattern(word: string) {
  const ref = word.match(/^([^#]+)#(\d+)$/)
  return ref ? likePattern(ref[1]!, ref[2]!) : likePattern(word)
}

const links = sql`(SELECT group_concat(coalesce(json_extract(value, '$.url'), '') || ' ' || coalesce(json_extract(value, '$.title'), ''), ' ') FROM json_each(CASE WHEN json_valid(${drops.resources}) THEN ${drops.resources} ELSE '[]' END))`

const destination = sql`CASE WHEN ${drops.kind} = 'link' THEN ${drops.siteUrl} END`
const named = sql`lower(${drops.title} || ' ' || ${drops.filename} || ' ' || coalesce(${drops.slug}, '') || ' ' || coalesce(${drops.note}, '') || ' ' || coalesce(${destination}, '') || ' ' || coalesce(${links}, ''))`

const like = (text: SQL | typeof dropTexts.text | typeof dropVersions.note, pattern: string) =>
  sql`${text} LIKE ${pattern} ESCAPE '\\'`

const labelMatch = (word: string) =>
  /^[a-z]{4}-\d+$/.test(word)
    ? sql`(${drops.labelKey} || '-' || ${drops.labelNumber}) IS ${word.toUpperCase()}`
    : undefined

const nameFlags = (words: string[]) =>
  words.length
    ? sql`(SELECT ${sql.join(
        words.map((word, bit) => {
          const match = or(labelMatch(word), like(sql`name`, namePattern(word)))
          return sql`((${match}) << ${sql.raw(`${bit}`)})`
        }),
        sql` | `,
      )} FROM (SELECT ${named} AS name))`
    : sql`0`

function snippetOf(words: string[]) {
  if (!words.length) return sql`NULL`
  const at = sql.join(
    words.map((word) => sql`nullif(instr(lower(${dropTexts.text}), ${word}), 0)`),
    sql`, `,
  )
  const position = words.length > 1 ? sql`coalesce(${at})` : at
  return sql`CASE WHEN ${dropTexts.text} IS NULL THEN NULL
    ELSE (SELECT CASE WHEN p IS NULL THEN NULL ELSE (CASE WHEN p > 61 THEN '…' ELSE ' ' END) || substr(${dropTexts.text}, max(1, p - 60), 181) END FROM (SELECT ${position} AS p)) END`
}

function cleanSnippet(snippet: string | null) {
  if (!snippet) return undefined
  const [prefix, ...chars] = snippet
  const cut = chars.length > 180
  const firstSpace = chars.indexOf(" ")
  const lastSpace = chars.lastIndexOf(" ")
  const start = prefix === "…" && firstSpace < 60 ? firstSpace + 1 : 0
  const end = cut && lastSpace > 60 ? lastSpace : 180
  return `${prefix}${chars.slice(start, end).join("").trim()}${cut ? "…" : ""}`.trim()
}

export async function searchDrops(
  where: SQL | undefined,
  { query, words }: ReturnType<typeof searchTerms>,
  limit: number,
) {
  const every = sql.raw(`${2 ** words.length - 1}`)
  const priority = sql`CASE
    WHEN ${labelMatch(query) ?? sql`0`} THEN 3
    WHEN lower(${drops.title}) = ${query} THEN 2
    ELSE 1 END`
  const elsewhere = words.map(
    (word, bit) =>
      sql`(found.words >> ${sql.raw(`${bit}`)} & 1 OR ${like(dropTexts.text, likePattern(word))} OR EXISTS (SELECT 1 FROM ${dropVersions} WHERE ${dropVersions.dropId} = found.id AND ${like(dropVersions.note, likePattern(word))}))`,
  )
  const hits = sql`(WITH found AS MATERIALIZED (SELECT ${drops.id} AS id, ${drops.updatedAt} AS at, ${nameFlags(words)} AS words, ${priority} AS priority FROM ${drops} WHERE ${where ?? sql`1`})
    SELECT * FROM (SELECT id, at, NULL AS snippet, priority FROM found WHERE words = ${every} ORDER BY priority DESC, at DESC LIMIT ${limit})
    UNION ALL
    SELECT id, at, snippet, 0 FROM (SELECT found.id, found.at, ${snippetOf(words)} AS snippet FROM found LEFT JOIN ${dropTexts} ON ${dropTexts.dropId} = found.id
      WHERE ${sql.join([sql`found.words <> ${every}`, ...elsewhere], sql` AND `)}
      ORDER BY found.at DESC LIMIT max(0, ${limit} - (SELECT count(*) FROM found WHERE words = ${every})))) AS hits`
  const rows = await db
    .select({ drop: drops, snippet: sql<string | null>`hits.snippet` })
    .from(hits)
    .crossJoin(drops)
    .where(eq(drops.id, sql`hits.id`))
    .orderBy(sql`hits.priority DESC`, sql`hits.at DESC`)
  return rows.map((row) => ({
    drop: row.drop,
    snippet: cleanSnippet(row.snippet),
  }))
}

export function textStatements(row: { id: string; kind: string }, source: string | Board | undefined) {
  const remove = db.delete(dropTexts).where(eq(dropTexts.dropId, row.id))
  if (source === undefined || !SEARCH_KINDS.some((kind) => kind === row.kind)) return [remove] as const
  return [remove, db.insert(dropTexts).values({ dropId: row.id, text: searchableText(row.kind, source) })] as const
}

export function insertCurrentText(id: string, key: string, text: string) {
  return db.insert(dropTexts).select((qb) =>
    qb
      .select({ dropId: drops.id, text: sql<string>`${text}`.as("text") })
      .from(drops)
      .where(and(eq(drops.id, id), eq(drops.blobKey, key))),
  )
}

export async function indexMissingTexts(limit = 100) {
  const missing = await db
    .select({ id: drops.id, kind: drops.kind, blobKey: drops.blobKey })
    .from(drops)
    .leftJoin(dropTexts, eq(dropTexts.dropId, drops.id))
    .where(and(isNull(dropTexts.dropId), inArray(drops.kind, [...SEARCH_KINDS]), isNotNull(drops.blobKey)))
    .limit(limit)
  let indexed = 0
  const failed: { drop: string; error: string }[] = []
  for (const doc of missing) {
    const key = doc.blobKey!
    const [error, file] = await blob.get(key)
    if (error && error.code !== "BLOB_NOT_FOUND") {
      failed.push({ drop: doc.id, error: error.message })
      continue
    }
    let source = ""
    try {
      source = file ? new TextDecoder("utf-8").decode(await file.arrayBuffer()) : ""
    } catch (failure) {
      failed.push({ drop: doc.id, error: failure instanceof Error ? failure.message : String(failure) })
      continue
    }
    const added = await insertCurrentText(doc.id, key, searchableText(doc.kind, source))
      .onConflictDoNothing()
      .returning({ id: dropTexts.dropId })
    indexed += added.length
  }
  return { indexed, ...(failed.length ? { failed } : {}) }
}
