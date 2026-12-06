import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "vite-plus/test"

const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const block = source.match(/onMounted\(\(\) => \{\n {2}if \(route\.query\.share !== "1"\)[\s\S]*?\n\}\)\n/)[0]
const run = new Function("onMounted", "route", "setQuery", "owner", "openShare", "copyLink", block)

function visit(query, isOwner) {
  const calls = []
  run(
    (setup) => setup(),
    { query },
    (patch) => calls.push(["query", patch]),
    { value: isOwner },
    () => calls.push(["share"]),
    (note) => calls.push(["copy", note]),
  )
  return calls
}

test("?share=1 opens the share dialog for the owner and takes the param out of the URL", () => {
  assert.deepEqual(visit({ share: "1" }, true), [["query", { share: undefined }], ["share"]])
})

test("?share=1 copies the link for anyone who is not the owner", () => {
  assert.deepEqual(visit({ share: "1" }, false), [
    ["query", { share: undefined }],
    ["copy", "Link copied"],
  ])
})

test("a drop without ?share=1 opens nothing", () => {
  assert.deepEqual(visit({}, true), [])
  assert.deepEqual(visit({ share: "0" }, true), [])
})
