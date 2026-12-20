import * as v from "valibot"

export const DRAFT_ID = /^[\w-]{1,40}$/
export const MAX_DRAFT_NOTES = 4000
export const MAX_DRAFT_REPLY = 20_000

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

const DraftNotes = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_DRAFT_NOTES))
const DraftReply = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_DRAFT_REPLY))

const DraftId = v.pipe(v.string(), v.regex(DRAFT_ID))

export const DraftWrite = v.variant("op", [
  v.object({ op: v.literal("add"), anchor: DraftAnchor, notes: DraftNotes }),
  v.object({ op: v.literal("edit"), id: DraftId, notes: DraftNotes }),
  v.object({ op: v.literal("reply"), id: DraftId, text: DraftReply }),
  v.object({ op: v.literal("use"), id: DraftId, from: v.picklist(["notes", "reply"]) }),
  v.object({ op: v.literal("delete"), id: DraftId }),
])
export type DraftWrite = v.InferOutput<typeof DraftWrite>

export const blockKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")

interface Block {
  start: number
  end: number
  draft: string | null
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const OPEN = /^\s*:{2,}[\w-]/
const CLOSE = /^\s*:{2,}\s*$/
const HEADING = /^ {0,3}#{1,6}(?:\s|$)/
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
    blocks.push({ start, end, draft: attrs === undefined ? null : draftIdOf(attrs) })
    start = -1
  }
  for (const line of body.split("\n")) {
    const lineEnd = at + line.length
    if (fence) {
      const marker = line.match(FENCE)?.[1]
      if (marker?.startsWith(fence) && line.trim() === marker) fence = ""
      end = lineEnd
      if (!fence && !depth) close()
    } else if (!line.trim() && depth === 0) {
      close()
    } else {
      const opens = line.match(FENCE)?.[1]
      if (!depth && (opens || OPEN.test(line) || HEADING.test(line))) close()
      if (start < 0) start = at
      end = lineEnd
      if (opens) fence = opens
      else if (CLOSE.test(line)) depth = Math.max(0, depth - 1)
      else if (OPEN.test(line)) depth += 1
      if (!depth && (CLOSE.test(line) || HEADING.test(line))) close()
    }
    at = lineEnd + 1
  }
  close()
  return blocks
}

function blockAt(body: string, anchor: DraftAnchor): Block | null {
  const blocks = blocksOf(body)
  if (anchor.kind === "draft") return blocks.find((block) => block.draft === anchor.id) ?? null
  if (!anchor.key) return null
  const match = blocks.filter(({ draft, start, end }) => !draft && plainKey(body.slice(start, end)) === anchor.key)[
    anchor.nth
  ]
  if (blocks.length === anchor.count && match !== blocks[anchor.index]) return null
  return match ?? null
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

const SLOT = /^\s*#[\w-]+\s*$/

function fenceMap(lines: string[]) {
  let fence = ""
  const inside = lines.map((line) => {
    const marker = line.match(FENCE)?.[1]
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = ""
      return true
    }
    if (marker) fence = marker
    return Boolean(marker)
  })
  return { inside, open: Boolean(fence) }
}

const marksBlock = (line: string) => OPEN.test(line) || CLOSE.test(line) || SLOT.test(line)

const notesMarkdown = (notes: string) => {
  const lines = notes.replace(/\r\n?/g, "\n").trim().split("\n")
  const { inside } = fenceMap(lines)
  return lines.map((line, at) => (!inside[at] && marksBlock(line) ? line.replace(/^(\s*)/, "$1\\") : line)).join("\n")
}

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
  const block = blockAt(body, anchor)
  if (!block)
    return { error: "Drop couldn't find that paragraph in the Markdown. Click the text to add the draft directly." }
  const id = nextDraftId(body)
  const name = authorAttr(author)
  const opener = `::draft{#${id}${name ? ` author="${name}"` : ""}}`
  return { body: `${body.slice(0, block.end)}\n\n${opener}\n${notesMarkdown(notes)}\n::${body.slice(block.end)}`, id }
}

const REPLY = /^\s*#reply\s*$/
const unsafe = (lines: string[]) => {
  const fences = fenceMap(lines)
  return fences.open || lines.some((line, at) => !fences.inside[at] && marksBlock(line))
}

interface Range {
  start: number
  end: number
  source: string
}

export function draftRanges(body: string) {
  const ranges = new Map<string, Range & { reply?: Range }>()
  const seen = new Set<string>()
  for (const block of blocksOf(body)) {
    const id = block.draft
    if (!id) continue
    if (seen.has(id)) {
      ranges.delete(id)
      continue
    }
    seen.add(id)
    const start = body.indexOf("\n", block.start) + 1
    const lines = body.slice(start, block.end).split("\n")
    if (!CLOSE.test(lines.pop() ?? "")) continue
    const { inside } = fenceMap(lines)
    const reply = lines.findIndex((line, at) => !inside[at] && REPLY.test(line))
    const notes = reply < 0 ? lines : lines.slice(0, reply)
    if (unsafe(notes)) continue
    const source = notes.join("\n").trimEnd()
    const range: Range & { reply?: Range } = { start, end: start + source.length, source }
    if (reply >= 0) {
      const after = lines.slice(reply + 1)
      const blank = after.findIndex((line) => line.trim())
      const text = blank < 0 ? [] : after.slice(blank)
      const replyStart =
        start + lines.slice(0, reply + 1 + Math.max(0, blank)).reduce((at, line) => at + line.length + 1, 0)
      const replySource = text.join("\n").trimEnd()
      if (replySource && !unsafe(text))
        range.reply = { start: replyStart, end: replyStart + replySource.length, source: replySource }
    }
    ranges.set(id, range)
  }
  return ranges
}

function draftBlock(body: string, id: string) {
  const found = blocksOf(body).filter((block) => block.draft === id)
  if (found.length !== 1) return null
  const { start, end } = found[0]!
  const lines = body.slice(start, end).split("\n")
  const opener = lines.shift() ?? ""
  if (!DRAFT_OPEN.test(opener) || !CLOSE.test(lines.pop() ?? "")) return null
  const { inside } = fenceMap(lines)
  return { start, end, opener, lines, reply: lines.findIndex((line, at) => !inside[at] && REPLY.test(line)) }
}

const ATTR_TOKEN = /[^\s=]+="[^"]*"|\S+/g

function withAttr(opener: string, name: string, value: string | true | null) {
  const attrs = (opener.match(DRAFT_OPEN)?.[1] ?? "").match(ATTR_TOKEN) ?? []
  const kept = attrs.filter((token) => token !== name && !token.startsWith(`${name}=`))
  if (value === true) kept.push(name)
  else if (value !== null) kept.push(`${name}="${authorAttr(value)}"`)
  return `::draft{${kept.join(" ")}}`
}

function editOpener(body: string, id: string, edit: (opener: string) => string) {
  const block = draftBlock(body, id)
  if (!block) return body
  return body.slice(0, block.start) + edit(block.opener) + body.slice(block.start + block.opener.length)
}

const replaceRange = (body: string, range: Range, text: string) => {
  const suffix = body.slice(range.end)
  const separator = /^\r?\n/.test(suffix) ? "" : "\n"
  return body.slice(0, range.start) + notesMarkdown(text) + separator + suffix
}

const locateError = (id: string) => ({
  error: `Draft #${id} couldn't be safely located. Click the text to edit it directly.`,
})

export function editDraftNotes(body: string, id: string, notes: string): { body: string } | { error: string } {
  const range = draftRanges(body).get(id)
  if (!range) return locateError(id)
  const next = replaceRange(body, range, notes)
  if (next === body || (draftBlock(next, id)?.reply ?? -1) < 0) return { body: next }
  return { body: editOpener(next, id, (opener) => withAttr(opener, "stale", true)) }
}

export function editDraftReply(
  body: string,
  id: string,
  text: string,
  editor: string,
): { body: string } | { error: string } {
  const reply = draftRanges(body).get(id)?.reply
  if (!reply) return locateError(id)
  const next = replaceRange(body, reply, text)
  if (next === body) return { body }
  return {
    body: editOpener(next, id, (opener) => {
      const named = authorAttr(editor)
      return withAttr(named ? withAttr(opener, "edited", named) : opener, "stale", null)
    }),
  }
}

export function useDraft(body: string, id: string, from: "notes" | "reply"): { body: string } | { error: string } {
  const block = draftBlock(body, id)
  if (!block) return locateError(id)
  const part =
    from === "notes"
      ? block.lines.slice(0, block.reply < 0 ? undefined : block.reply)
      : block.reply < 0
        ? []
        : block.lines.slice(block.reply + 1)
  const text = part.join("\n").trim()
  if (!text) return { error: from === "reply" ? `Draft #${id} has no reply to use yet.` : `Draft #${id} has no notes.` }
  return { body: body.slice(0, block.start) + text + body.slice(block.end) }
}

export function deleteDraft(body: string, id: string): { body: string } | { error: string } {
  const block = draftBlock(body, id)
  if (!block) return locateError(id)
  const before = body.slice(0, block.start).replace(/\n+$/, "")
  const after = body.slice(block.end).replace(/^\n+/, "")
  if (!before) return { body: after }
  if (!after) return { body: before + (body.endsWith("\n") ? "\n" : "") }
  return { body: `${before}\n\n${after}` }
}
