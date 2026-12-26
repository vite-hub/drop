import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { diffHunks, diffLines } from "../../shared/line-diff.ts"

test("comparing distant edits reads line text only a linear number of times", () => {
  let reads = 0
  const rows = Array.from({ length: 998 }, (_, i) => `| ${"field | ".repeat(64)}${i} |`)
  const revision = (label) => ({
    split() {
      const lines = [label, ...rows, label]
      const slice = lines.slice.bind(lines)
      lines.slice = (start, end) =>
        new Proxy(slice(start, end), {
          get(target, key) {
            if (typeof key === "string" && /^\d+$/.test(key)) reads++
            return Reflect.get(target, key)
          },
        })
      return lines
    },
  })
  const hunks = diffHunks(diffLines(revision("old"), revision("new")), 0)
  assert.deepEqual(hunks, [
    { type: "remove", text: "old" },
    { type: "add", text: "new" },
    { type: "gap", lines: rows.length },
    { type: "remove", text: "old" },
    { type: "add", text: "new" },
  ])
  assert.ok(reads < 20_000, `read line text ${reads} times`)
})

test("repeated lines stay distinct from the next new line", () => {
  assert.deepEqual(diffLines("b\na\na", "a\na\nb"), [
    { type: "remove", text: "b" },
    { type: "same", text: "a" },
    { type: "same", text: "a" },
    { type: "add", text: "b" },
  ])
})
