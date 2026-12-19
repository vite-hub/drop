import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { migrate, reset, state } from "../cost/harness.mjs"

const { serveServerAppHost } = await import("../../server/utils/server-app.ts")

migrate()
reset()
state.serverAppRuntimeDir = "/unused"

const headers = { "/__drop/runner.js": { "content-type": "text/javascript; charset=utf-8" } }

test("a server app's runner files load once the assets binding answers again after a failed read or a server error", async () => {
  let assets = "down"
  const files = {
    "/__drop/headers.json": JSON.stringify(headers),
    "/__drop/runner.js": "start()",
  }
  const ASSETS = {
    async fetch(url) {
      if (assets === "down") throw new TypeError("network lost")
      if (assets === "erroring") return new Response("", { status: 503 })
      const body = files[new URL(url).pathname]
      return body === undefined ? new Response("", { status: 404 }) : new Response(body)
    },
  }
  const runnerFile = () => {
    const event = new H3Event(new Request("https://server-a.drop.example/__drop/runner.js"))
    event.req.runtime = { cloudflare: { env: { ASSETS } } }
    return serveServerAppHost(event)
  }
  await assert.rejects(runnerFile(), TypeError)
  assets = "erroring"
  await assert.rejects(runnerFile(), /failed with 503/)
  assets = "up"
  const response = await runnerFile()
  assert.equal(response.status, 200)
  assert.equal(await response.text(), "start()")
})
