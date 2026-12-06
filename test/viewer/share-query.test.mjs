import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "vite-plus/test"

const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const block = source.match(/onMounted\(\(\) => \{\n {2}if \(route\.query\.share !== "1"\)[\s\S]*?\n\}\)\n/)[0]
const run = new Function("onMounted", "route", "setQuery", "openShare", block)

function visit(query) {
  const calls = []
  run(
    (setup) => setup(),
    { query },
    (patch) => calls.push(["query", patch]),
    () => calls.push(["share"]),
  )
  return calls
}

test("?share=1 opens the share dialog and takes the param out of the URL", () => {
  assert.deepEqual(visit({ share: "1" }), [["query", { share: undefined }], ["share"]])
})

test("a drop without ?share=1 opens nothing", () => {
  assert.deepEqual(visit({}), [])
  assert.deepEqual(visit({ share: "0" }), [])
})
