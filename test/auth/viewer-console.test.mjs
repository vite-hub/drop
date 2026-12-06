import assert from "node:assert/strict"
import { H3Event } from "vite-hub/server"
import { beforeEach, test, vi } from "vite-plus/test"
import { migrate, reset, state, who } from "../cost/harness.mjs"

const { default: me } = await import("../../server/api/me.get.ts")
const viewerAt = (origin) => me(new H3Event(new Request(`${origin}/api/me`)))

migrate()
beforeEach(reset)

test("an admin can load their viewer on an HTTP origin the Console does not accept", async () => {
  state.who = { ...who, role: "admin" }
  vi.stubEnv("VITEHUB_PUBLIC_URL", undefined)
  try {
    const viewer = await viewerAt("http://drop.localhost:3415")
    assert.equal(viewer.id, who.userId)
    assert.equal(viewer.role, "admin")
    assert.equal(Object.hasOwn(viewer, "consoleUsers"), false)
  } finally {
    vi.unstubAllEnvs()
  }
})

test("only admins receive a valid link to the configured Console", async () => {
  vi.stubEnv("VITEHUB_CONSOLE_URL", "https://console.example.com")
  vi.stubEnv("VITEHUB_PUBLIC_URL", "https://drop.example.com")
  try {
    state.who = { ...who, role: "admin" }
    const viewer = await viewerAt("http://proxy-internal:3000")
    const url = new URL(viewer.consoleUsers)
    assert.equal(url.origin, "https://console.example.com")
    assert.equal(url.pathname, "/open")
    assert.equal(url.searchParams.get("project"), "https://drop.example.com")
    assert.equal(url.searchParams.get("path"), "/auth")

    state.who = who
    assert.equal(Object.hasOwn(await viewerAt("https://drop.example.com"), "consoleUsers"), false)
  } finally {
    vi.unstubAllEnvs()
  }
})
