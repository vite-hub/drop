import * as v from "valibot"

export const DRAFT_ID = /^[\w-]{1,40}$/
export const MAX_DRAFT_NOTES = 4000

export const DraftAnchor = v.variant("kind", [
  v.object({
    kind: v.literal("block"),
    key: v.pipe(v.string(), v.maxLength(20_000)),
    nth: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(10_000)),
    index: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(10_000)),
    count: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10_000)),
  }),
  v.object({ kind: v.literal("draft"), id: v.pipe(v.string(), v.regex(DRAFT_ID)) }),
])
export type DraftAnchor = v.InferOutput<typeof DraftAnchor>

export const DraftNotes = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_DRAFT_NOTES))

export const DraftWrite = v.variant("op", [
  v.object({ op: v.literal("add"), anchor: DraftAnchor, notes: DraftNotes }),
  v.object({ op: v.literal("edit"), id: v.pipe(v.string(), v.regex(DRAFT_ID)), notes: DraftNotes }),
])
export type DraftWrite = v.InferOutput<typeof DraftWrite>

export const blockKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")

interface Block {
  start: number
  end: number
  key: string
  draft: string | null
}

const FENCE = /^(`{3,}|~{3,})/
const OPEN = /^:{2,}[\w-]/
const CLOSE = /^:{2,}\s*$/
const DRAFT_OPEN = /^::draft\{([^}]*)\}\s*$/

const draftIdOf = (attrs: string) => attrs.match(/(?:^|\s)#([\w-]{1,40})(?=\s|$)/)?.[1] ?? null

const plainKey = (markdown: string) =>
  blockKey(
    markdown
      .split("\n")
      .filter((line) => !OPEN.test(line) && !CLOSE.test(line) && !FENCE.test(line))
      .join("\n")
      .replace(/\]\([^)]*\)/g, "")
      .replace(/<[^>]+>/g, ""),
  )

function blocksOf(body: string): Block[] {
  const blocks: Block[] = []
  let start = -1
  let end = 0
  let fence = ""
  let depth = 0
  let at = 0
  const close = () => {
    if (start < 0) return
    const text = body.slice(start, end)
    const attrs = text.split("\n", 1)[0]?.match(DRAFT_OPEN)?.[1]
    blocks.push({ start, end, key: plainKey(text), draft: attrs === undefined ? null : draftIdOf(attrs) })
    start = -1
  }
  for (const line of body.split("\n")) {
    const lineEnd = at + line.length
    if (fence) {
      if (line.startsWith(fence) && !line.slice(fence.length).trim()) fence = ""
      end = lineEnd
    } else if (!line.trim() && depth === 0) {
      close()
    } else {
      if (start < 0) start = at
      end = lineEnd
      const opens = line.match(FENCE)?.[1]
      if (opens) fence = opens
      else if (CLOSE.test(line)) depth = Math.max(0, depth - 1)
      else if (OPEN.test(line)) depth += 1
    }
    at = lineEnd + 1
  }
  close()
  return blocks
}

function blockAt(blocks: Block[], anchor: DraftAnchor): Block | null {
  if (anchor.kind === "draft") return blocks.find((block) => block.draft === anchor.id) ?? null
  const spans: Block[] = []
  for (let i = 0; i < blocks.length; i++) {
    let joined = ""
    for (let j = i; j < blocks.length; j++) {
      joined += blocks[j]!.key
      if (!joined || !anchor.key.startsWith(joined)) break
      if (joined === anchor.key) {
        spans.push(blocks[j]!)
        break
      }
    }
  }
  if (anchor.key && spans[anchor.nth]) return spans[anchor.nth]!
  return blocks.length === anchor.count ? (blocks[anchor.index] ?? null) : null
}

const usedIds = (body: string) =>
  new Set(
    body
      .split("\n")
      .map((line) => line.match(DRAFT_OPEN)?.[1])
      .flatMap((attrs) => (attrs === undefined ? [] : [draftIdOf(attrs)]))
      .filter((id): id is string => id !== null),
  )

export function nextDraftId(body: string) {
  const used = usedIds(body)
  let n = 1
  while (used.has(`d${n}`)) n += 1
  return `d${n}`
}

const SLOT = /^#[\w-]+\s*$/

export const notesMarkdown = (notes: string) =>
  notes
    .replace(/\r\n?/g, "\n")
    .trim()
    .replace(/\n{3,}/g, "\n\n")
    .split("\n")
    .map((line) => (OPEN.test(line) || CLOSE.test(line) || SLOT.test(line) ? `\\${line}` : line))
    .join("\n")

const authorAttr = (name: string) =>
  name
    .replace(/["\\\n\r{}]/g, "")
    .trim()
    .slice(0, 80)

export function addDraft(
  body: string,
  anchor: DraftAnchor,
  notes: string,
  author: string,
): { body: string; id: string } | { error: string } {
  const block = blockAt(blocksOf(body), anchor)
  if (!block) return { error: "Drop couldn't find that paragraph in the Markdown. Add the draft in edit mode instead." }
  const id = nextDraftId(body)
  const name = authorAttr(author)
  const opener = `::draft{#${id}${name ? ` author="${name}"` : ""}}`
  return { body: `${body.slice(0, block.end)}\n\n${opener}\n${notesMarkdown(notes)}\n::${body.slice(block.end)}`, id }
}

export function editDraftNotes(body: string, id: string, notes: string): { body: string } | { error: string } {
  const block = blocksOf(body).find((candidate) => candidate.draft === id)
  if (!block) return { error: `Draft #${id} isn't in this version any more.` }
  const text = body.slice(block.start, block.end)
  const lines = text.split("\n")
  const reply = lines.findIndex((line, index) => index > 0 && /^#reply\s*$/.test(line))
  const kept = reply > 0 ? ["", ...lines.slice(reply)] : lines.slice(-1)
  const next = [lines[0]!, notesMarkdown(notes), ...kept].join("\n")
  return { body: body.slice(0, block.start) + next + body.slice(block.end) }
}
