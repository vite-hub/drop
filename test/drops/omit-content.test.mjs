import assert from "node:assert/strict"
import { H3Event } from "vite-hub/server"
import { beforeEach, test } from "vite-plus/test"
import { migrate, reset, state, who } from "../cost/harness.mjs"

const { default: getDrop } = await import("../../server/api/drops/[id].get.ts")
const { createDocDrop } = await import("../../server/utils/drops.ts")

migrate()
beforeEach(() => {
  reset()
  state.who = { ...who, actorKind: "browser" }
})

function read(id, query = "") {
  const event = new H3Event(new Request(`https://drop.example/api/drops/${id}${query}`))
  event.context.log = { set() {}, error() {}, warn() {} }
  event.context.params = { id }
  return getDrop(event)
}

test("omit=content leaves a markdown drop's source out and keeps the link to fetch it", async () => {
  const made = await createDocDrop(state.who, { filename: "trip.md", bytes: new TextEncoder().encode("# Trip\n") })
  const full = await read(made.id)
  assert.equal(full.content, "# Trip\n")
  const light = await read(made.id, "?omit=content")
  assert.equal(light.content, undefined)
  assert.equal(light.url, full.url)
  assert.equal(light.html, full.html)
})
