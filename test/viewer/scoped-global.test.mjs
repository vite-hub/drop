import assert from "node:assert/strict"
import { readdir, readFile } from "node:fs/promises"
import { test } from "vite-plus/test"

const app = new URL("../../app/", import.meta.url)

// Vue compiles a scoped `:global(.dark) .chip` to `.dark`, dropping `.chip`, so the dark rule never reaches the element.
test("scoped styles never follow :global(…) with more selector", async () => {
  const offenders = []
  for (const file of await readdir(app, { recursive: true })) {
    if (!file.endsWith(".vue")) continue
    const source = await readFile(new URL(file, app), "utf8")
    for (const [, attrs, css] of source.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/g)) {
      if (!/\bscoped\b/.test(attrs)) continue
      for (const [rule] of css.matchAll(/:global\([^)]*\)\s*[^\s,{]/g)) offenders.push(`${file}: ${rule}`)
    }
  }
  assert.deepEqual(offenders, [], "write `.dark .chip` in a scoped style, not `:global(.dark) .chip`")
})
