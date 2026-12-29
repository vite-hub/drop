import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ModuleKind, ScriptTarget, transpileModule } from "typescript"
import { computed, effectScope, ref, watch } from "vue"
import { test, vi } from "vite-plus/test"

const source = readFileSync(new URL("../../app/composables/usePeek.ts", import.meta.url), "utf8")
const { outputText } = transpileModule(source.replaceAll("import.meta.client", "true"), {
  compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ESNext },
})
const build = new Function(
  "exports",
  "useState",
  "watch",
  "computed",
  "nextTick",
  "$fetch",
  "reportClientError",
  `${outputText}\nreturn exports.usePeek`,
)

function cards(fetch) {
  const store = ref({})
  const ticks = []
  const usePeek = build(
    {},
    () => store,
    watch,
    computed,
    (flush) => ticks.push(flush),
    fetch,
    vi.fn(),
  )
  return {
    show: (id, fields = {}) => usePeek(() => ({ id, kind: "markdown", updatedAt: 1, ...fields })),
    flush: () => ticks.shift()?.(),
  }
}

test("reopening a card retries a failed request but keeps a successful empty result", async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ plan: { text: "Hello" } })
  const { show, flush } = cards(fetch)
  const plan = show("plan")
  await flush()
  assert.equal(plan.value, undefined)
  show("plan")
  const missing = show("gone")
  await flush()
  assert.equal(plan.value.text, "Hello")
  assert.equal(missing.value, null)
  show("gone")
  await flush()
  assert.equal(fetch.mock.calls.length, 2)
})

test("remounting the same card shares an in-flight request without blocking a new version", async () => {
  const first = Promise.withResolvers()
  const fetch = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValue({ plan: { text: "Revised" } })
  const { show, flush } = cards(fetch)
  const plan = show("plan")
  const pending = flush()
  show("plan")
  await flush()
  const revised = show("plan", { updatedAt: 2 })
  await flush()
  first.resolve({ plan: { text: "Original" } })
  await pending
  assert.equal(fetch.mock.calls.length, 2)
  assert.equal(plan.value.text, "Original")
  assert.equal(revised.value.text, "Revised")
})

test("a batch only requests cards that need preview data", async () => {
  const fetch = vi.fn().mockResolvedValue({})
  const { show, flush } = cards(fetch)
  for (const kind of ["link", "file", "site", "app"]) show(kind, { kind })
  show("cover", { kind: "image", thumbnail: "/f/cover.png" })
  show("empty", { kind: "folder", items: 0 })
  for (const kind of ["markdown", "html", "board", "folder", "image"]) show(kind, { kind })
  await flush()
  assert.deepEqual(
    fetch.mock.calls.map(([, options]) => options.query.ids),
    ["markdown,html,board,folder,image"],
  )
})

test("closing the canvas skips queued previews except those another card still needs", async () => {
  const first = Promise.withResolvers()
  const fetch = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValue({ shared: { text: "Still visible" } })
  const { show, flush } = cards(fetch)
  const canvas = effectScope()
  canvas.run(() => {
    for (let i = 0; i < 180; i++) show(String(i))
    show("shared")
  })
  const pending = flush()
  const shared = show("shared")
  canvas.stop()
  first.resolve({})
  await pending
  assert.equal(fetch.mock.calls.length, 2)
  assert.equal(fetch.mock.calls[1][1].query.ids, "shared")
  assert.equal(shared.value.text, "Still visible")
  show("100")
  await flush()
  assert.equal(fetch.mock.calls[2][1].query.ids, "100")
})
