import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { shapeFits, shapeText } from "../../shared/prose-shape.ts"

// Each line as the reader sees it: indented by its depth, cut at the breaks.
function lines(text, width = 60) {
  const { breaks } = shapeText(text, width)
  const cuts = [{ at: 0, depth: 0 }, ...breaks]
  return cuts.map(({ at, depth }, i) => "  ".repeat(depth) + text.slice(at, cuts[i + 1]?.at ?? text.length).trim())
}
const marked = (text, kind) =>
  shapeText(text, 60)
    .marks.filter((mark) => mark.kind === kind)
    .map(({ start, end }) => text.slice(start, end))

test("a long sentence breaks into clauses, indented under the one they hang from, with its aside on a line of its own", () => {
  assert.deepEqual(
    lines(
      "Code is shaped for scanning, because every statement gets its own line (and related ideas are indented together), but prose packs 120 words into a single gray block and never lets you rest.",
    ),
    [
      "Code is shaped for scanning,",
      "  because every statement gets its own line",
      "    (and related ideas are indented together),",
      "  but prose packs 120 words into a single gray block",
      "  and never lets you rest.",
    ],
  )
})

test("each sentence starts a line, a short one stays whole, and an abbreviation doesn't end one", () => {
  assert.deepEqual(lines("It works. See the docs, e.g. Getting started, for more. Then ship it."), [
    "It works.",
    "See the docs, e.g. Getting started, for more.",
    "Then ship it.",
  ])
})

test("qualifying asides get their own line even in a short sentence", () => {
  assert.deepEqual(lines("Ship it (after the final check) today."), [
    "Ship it",
    "  (after the final check)",
    "  today.",
  ])
  assert.deepEqual(lines("(after the final check) Ship it."), ["(after the final check)", "  Ship it."])
  assert.deepEqual(lines("Ship it (after lunch) today."), ["Ship it (after lunch) today."])
})

test("a clause too long for the line wraps one level deeper, before a word such as of", () => {
  const wrapped = lines(
    "The reviewer reads the whole document from the first heading to the last paragraph of the appendix without stopping.",
    40,
  )
  assert.ok(wrapped.length > 2)
  assert.ok(wrapped.slice(1).every((line) => line.startsWith("  ")))
  assert.ok(wrapped.every((line) => line.trim().length <= 40))
})

test("breaks only ever fall at a word's start, so the text itself is untouched", () => {
  const text =
    "Although the deploy finished, the worker didn't start, because its binding was missing; however, nobody noticed until 3.5% of requests failed (most of them from the EU region, which runs the old build)."
  for (const width of [30, 45, 60, 80]) {
    const { breaks } = shapeText(text, width)
    assert.deepEqual(
      breaks.map(({ at }) => at),
      breaks.map(({ at }) => at).sort((a, b) => a - b),
    )
    for (const { at } of breaks) assert.match(text.slice(at - 1, at + 1), /^\s\S$/)
  }
})

test("negations, joining words, numbers and names take their colors; a sentence's first word is no name", () => {
  const text = "Drop doesn't copy files, but Ana keeps 3.5% of them in the EU. Never again."
  assert.deepEqual(marked(text, "not"), ["doesn't", "Never"])
  assert.deepEqual(marked(text, "join"), ["but"])
  assert.deepEqual(marked(text, "num"), ["3.5%"])
  assert.deepEqual(marked(text, "name"), ["Ana", "EU"])
})

const long =
  "The deploy finished at 14:02, but the worker didn't start, because its binding was missing from the new config; however, nobody noticed until 3.5% of requests failed (most of them from the EU region, which still runs the old build)."
const fits = (texts) => shapeFits(texts, shapeText)

test("a doc fits when it's mostly English and one paragraph shapes into five lines or more", () => {
  assert.equal(fits([long, "A short line."]), true)
})

test("a doc of short English paragraphs doesn't fit", () => {
  assert.equal(fits(Array.from({ length: 12 }, () => "We check every binding before the worker goes live.")), false)
})

test("a doc in another language doesn't fit, however long its paragraphs", () => {
  const spanish =
    "El despliegue terminó a las 14:02, pero el worker no arrancó, porque le faltaba el binding en la nueva configuración; sin embargo, nadie se dio cuenta hasta que falló el 3,5% de las peticiones (casi todas desde la región de la UE, que todavía corre la versión vieja)."
  assert.equal(fits([spanish, spanish]), false)
})
