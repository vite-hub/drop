import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "vite-plus/test"
import { nextTick, ref, watch } from "vue"

const source = readFileSync(new URL("../../app/components/DropViewer.vue", import.meta.url), "utf8")
const block = source.match(/onMounted\(async \(\) => \{\n {2}if \(route\.query\.share !== "1"\)[\s\S]*?\n\}\)\n/)[0]
const run = new Function("onMounted", "route", "setQuery", "site", "nextTick", "openShare", block)

test("Copy and Share keep the selected reply only on its own thread", () => {
  const selection = source.match(/const currentLink = [\s\S]*?(?=\nfunction openShare)/)[0]
  const current = new Function(
    "computed",
    "site",
    "link",
    "activeComment",
    "route",
    "textValue",
    `${selection}\nreturn currentLink`,
  )
  const route = { query: { comment: "1", reply: "m+2" } }
  const site = { link: (base, comment) => `${base}?preview=pr42&comment=${comment.n}` }
  const url = (n) => new URL(current((read) => read(), site, ref("https://drop.test/"), ref({ n }), route, String))
  assert.equal(url(1).searchParams.get("reply"), "m+2")
  assert.equal(url(2).searchParams.has("reply"), false)
})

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

test("switching to Details preserves the Inbox selection but clears standalone thread links", async () => {
  const sync = source.match(/watch\(\n  \(\) => activeComment\.value\?\.n,[\s\S]*?\n\)/)[0]
  const setup = new Function("watch", "activeComment", "inInbox", "route", "textValue", "setQuery", "return " + sync)
  for (const inbox of [true, false]) {
    const active = ref({ n: 1 })
    const route = { query: { comment: "1", reply: "tickets" } }
    const stop = setup(
      watch,
      active,
      ref(inbox),
      route,
      (value) => value,
      (patch) => Object.assign(route.query, patch),
    )
    active.value = undefined
    await nextTick()
    assert.equal(route.query.comment, inbox ? "1" : undefined)
    assert.equal(route.query.reply, inbox ? "tickets" : undefined)
    active.value = { n: 2 }
    await nextTick()
    assert.deepEqual(route.query, { comment: 2, reply: undefined })
    stop()
  }
})

test("Done still targets the selected Inbox thread when Details hides it", () => {
  const block = source.match(/const completion = computed\(\(\) => \{[\s\S]*?\n\}\)/)[0]
  const select = new Function(
    "computed",
    "activeThread",
    "comments",
    "route",
    "inboxAction",
    block + "\nreturn completion",
  )
  const active = ref("first")
  const comments = ref([{ id: "second", n: 2 }])
  const route = { query: { comment: "2" } }
  const action = select(
    (read) => read,
    active,
    comments,
    route,
    (id) => id,
  )
  assert.equal(action(), "first")
  active.value = null
  assert.equal(action(), "second")
})
