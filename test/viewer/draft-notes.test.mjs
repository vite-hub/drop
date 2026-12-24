import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { draftNotesKey } from "../../app/utils/draft-notes.ts"

const prefix = "a".repeat(120)
const note = (key, nth = 0) => draftNotesKey("trip", { op: "add", anchor: { kind: "block", key, nth } })

afterEach(() => vi.unstubAllGlobals())

test("discarding a note leaves a paragraph with the same opening intact", () => {
  const saved = new Map()
  const madrid = prefix + "madrid"
  const valencia = prefix + "valencia"
  saved.set(note(madrid), "Meeting point")
  assert.equal(saved.get(note(valencia)), undefined)
  saved.delete(note(valencia))
  assert.equal(saved.get(note(madrid)), "Meeting point")
  assert.notEqual(note(madrid, 1), note(madrid))
  assert.notEqual(note(prefix), note(madrid))
  assert.equal(note("short"), "drop-draft-notes:trip:short:0")
})

test("only an unambiguous paragraph can recover a note stored under the old prefix", () => {
  const old = `drop-draft-notes:trip:${prefix}:0`
  const saved = new Map([[old, "Meeting point"]])
  vi.stubGlobal("window", { localStorage: { getItem: (key) => saved.get(key) ?? null } })
  const anchor = { kind: "block", key: prefix + "madrid", nth: 0 }
  const open = (uniquePrefix) => draftNotesKey("trip", { op: "add", anchor, uniquePrefix })
  assert.notEqual(open(false), old)
  assert.equal(open(true), old)
  saved.set(open(false), "New note")
  assert.equal(saved.get(open(true)), "New note")
  assert.equal(saved.get(old), "Meeting point")
})
