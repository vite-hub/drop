import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { test } from "vite-plus/test"
import { H3, H3Event, HTTPError } from "vite-hub/server"
import { loadNuxt } from "nuxt/kit"
import { migrate, state } from "../cost/harness.mjs"
const { default: uploadError, UNFINISHED_UPLOAD } = await import("../../server/handlers/upload-error.ts")
const { default: uploadPut } = await import("../../server/api/uploads/[ticket].put.ts")
const { invalidUpload } = await import("../../server/utils/uploads.ts")

migrate()
state.authSecret = "test-secret"

const app = new H3({ onError: uploadError })
  .put("/api/uploads/:ticket", (event) => {
    event.context.log = { set() {}, error() {}, warn() {} }
    return uploadPut(event)
  })
  .get("/api/drops", () => {
    throw new HTTPError({ status: 400, message: "Not an upload" })
  })

test("the configured Nitro chain handles uploads before evlog serializes API errors", { timeout: 30_000 }, async () => {
  const nuxt = await loadNuxt({ ready: false, overrides: { _prepare: true } })
  const uploadHandler = fileURLToPath(new URL("../../server/handlers/upload-error.ts", import.meta.url))
  let handlers = []
  try {
    nuxt.hook("nitro:init", (nitro) => {
      handlers = [nitro.options.errorHandler].flat()
    })
    await nuxt.ready()
    assert.equal(handlers[0], uploadHandler)
    assert.ok(handlers.some((handler) => handler.endsWith("/evlog/dist/nitro/v3/errorHandler")))
  } finally {
    await nuxt.close()
  }
})

test("a failed upload prints its reason as {error}, with its status and nothing else", async () => {
  const response = await app.request("https://drop.example/api/uploads/not-a-ticket", { method: "PUT", body: "x" })
  assert.equal(response.status, invalidUpload().status)
  assert.equal(response.headers.get("content-type"), "application/json")
  assert.equal(response.headers.get("cache-control"), "no-store")
  const text = await response.text()
  assert.ok(text.endsWith("}\n"))
  assert.deepEqual(JSON.parse(text), { error: invalidUpload().message })
})

test("an image upload's reason comes the same way, and a crash says to run the command again", async () => {
  const event = (path) => new H3Event(new Request(`https://drop.example${path}`, { method: "PUT" }))
  const refused = uploadError(
    new HTTPError({ status: 409, statusText: "This upload URL was already used." }),
    event("/api/uploads/images/abc"),
  )
  assert.equal(refused.status, 409)
  assert.deepEqual(await refused.json(), { error: "This upload URL was already used." })
  const crash = new HTTPError(new Error("D1_ERROR: secret table name"))
  crash.unhandled = true
  const failed = uploadError(crash, event("/api/uploads/abc"))
  assert.equal(failed.status, 500)
  assert.deepEqual(await failed.json(), { error: UNFINISHED_UPLOAD })
})

test("errors outside uploads keep their usual body", async () => {
  const response = await app.request("https://drop.example/api/drops")
  assert.equal(response.status, 400)
  assert.notDeepEqual(Object.keys(await response.json()), ["error"])
})
