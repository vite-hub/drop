import assert from "node:assert/strict"
import { test } from "vite-plus/test"
const { awaitsPicker, injectRuntime, loadPicker } = await import("../../shared/plan-runtime.ts")
const { retryingLoad } = await import("../../app/lib/retry-load.ts")

const PROTOTYPE = `<!doctype html><html><head></head><body><section data-variant="One">one</section></body></html>`

test("a prototype frame waits for the picker until its chunk loads, then gets it", async () => {
  assert.equal(awaitsPicker(PROTOTYPE), true)
  assert.throws(() => injectRuntime(PROTOTYPE, false, 0, true), /await loadPicker\(\) first/)
  let loads = 0
  const start = retryingLoad(() => (loads++, loadPicker()), { ready: () => {}, failed: (error) => assert.fail(error) })
  const pending = start()
  assert.equal(start(), pending, "both callers wait on the same load")
  assert.equal(loads, 1, "a second start while loading doesn't load again")
  assert.equal(await pending, true)
  assert.equal(awaitsPicker(PROTOTYPE), false)
  assert.ok(injectRuntime(PROTOTYPE, false, 0, true).includes("<script data-drop-picker>"))
})

test("a failed picker chunk is reported and tried again, and a new start retries after the delays run out", async () => {
  const errors = []
  let ready = 0
  let fails = 2
  const flaky = retryingLoad(() => (fails-- > 0 ? Promise.reject(new Error("chunk")) : Promise.resolve()), {
    ready: () => ready++,
    failed: (error) => errors.push(error.message),
    delays: [0, 0],
  })
  assert.equal(await flaky(), true)
  assert.deepEqual(errors, ["chunk", "chunk"])
  assert.equal(ready, 1)

  let loads = 0
  const down = retryingLoad(() => (loads++, Promise.reject(new Error("offline"))), {
    ready: () => assert.fail("never loads"),
    failed: () => {},
    delays: [0],
  })
  assert.equal(await down(), false)
  assert.equal(loads, 2, "one try and one retry")
  assert.equal(await down(), false)
  assert.equal(loads, 4, "the next start tries again")
})
