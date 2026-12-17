import assert from "node:assert/strict"
import { FetchError } from "ofetch"
import { test } from "vite-plus/test"

globalThis.createUseFetch = () => () => {}
const { errorText } = await import("../../app/composables/useApi.ts")
delete globalThis.createUseFetch

test("a request that got no answer reads as the fallback, not as the request", () => {
  const error = new FetchError('[POST] "/api/drops/a/agent/messages": <no response> Failed to fetch')
  assert.equal(errorText(error, "Couldn’t send. Try again."), "Couldn’t send. Try again.")
})

test("what the server or the app says still comes through", () => {
  const refused = Object.assign(new FetchError("[POST] 409"), { data: { statusText: "This drop is in the Trash." } })
  assert.equal(errorText(refused, "Couldn’t send."), "This drop is in the Trash.")
  assert.equal(errorText(new Error("Too many images."), "Couldn’t send."), "Too many images.")
})
