import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "vite-plus/test"
import { nextTick, ref, watch } from "vue"

const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const block = source.match(/onMounted\(async \(\) => \{\n {2}if \(route\.query\.share !== "1"\)[\s\S]*?\n\}\)\n/)[0]
const run = new Function("onMounted", "route", "setQuery", "site", "nextTick", "openShare", block)

async function visit(query, site = false) {
  const calls = []
  const preview = ref(undefined)
  const thread = ref(undefined)
  const stop = watch(thread, (comment) => (preview.value = comment?.url))
  let mounted
  run(
    (setup) => (mounted = setup),
    { query },
    (patch) => calls.push(["query", patch]),
    site,
    nextTick,
    () => {
      calls.push(site ? ["share", preview.value] : ["share"])
    },
  )
  if (site) thread.value = { url: "https://preview.test/plans?tab=monthly#details" }
  await mounted()
  stop()
  return calls
}

test("?share=1 opens the share dialog and takes the param out of the URL", async () => {
  assert.deepEqual(await visit({ share: "1" }), [["query", { share: undefined }], ["share"]])
})

test("a site share waits for the linked preview to be restored", async () => {
  assert.deepEqual(await visit({ share: "1", comment: "1" }, true), [
    ["query", { share: undefined }],
    ["share", "https://preview.test/plans?tab=monthly#details"],
  ])
})

test("a drop without ?share=1 opens nothing", async () => {
  assert.deepEqual(await visit({}), [])
  assert.deepEqual(await visit({ share: "0" }), [])
})
