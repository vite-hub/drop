import assert from "node:assert/strict"
import { createAuthHandler } from "@vite-hub/auth/server"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { admin } from "better-auth/plugins"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { defineAuth } from "vite-hub/auth"
import { ac, roles } from "../../server/utils/access.ts"
import { migrate, openSignUps, reset, sql, state } from "../cost/harness.mjs"

const { default: schema } = await import("../../server/databases/default/index.ts")

const origin = "https://drop.example"

migrate()
beforeEach(() => {
  reset()
  // A fresh Auth database has no users and no first-user marker; reset() seeds one user.
  sql.exec("DELETE FROM user; DELETE FROM verification")
})
afterEach(() => vi.unstubAllEnvs())

// Drop's schema and roles with firstUserAdmin on, as server/auth.ts sets it. The CI e2e job checks the real build.
function auth() {
  return createAuthHandler(
    defineAuth(() => ({
      baseURL: origin,
      secret: "test-only-secret-at-least-thirty-two-characters",
      database: drizzleAdapter(state.db, { provider: "sqlite", schema: schema.schema }),
      emailAndPassword: { enabled: true },
      firstUserAdmin: true,
      plugins: [admin({ ac, roles, defaultRole: "member" })],
    })),
  )
}

async function signUp(handle, email) {
  const response = await handle(
    new Request(`${origin}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ email, name: email, password: "correct-horse-battery" }),
    }),
  )
  assert.equal(response.status, 200)
}

const roleOf = (email) => sql.prepare("SELECT role FROM user WHERE email = ?").get(email).role

test("the first sign-up is admin and the second is a member", async () => {
  const handle = auth()
  await signUp(handle, "first@example.com")
  openSignUps()
  await signUp(handle, "second@example.com")
  assert.equal(roleOf("first@example.com"), "admin")
  assert.equal(roleOf("second@example.com"), "member")
})

test("nobody is made admin when VITEHUB_ADMINS names the admins", async () => {
  vi.stubEnv("VITEHUB_ADMINS", "github:22072217")
  const handle = auth()
  await signUp(handle, "first@example.com")
  assert.equal(roleOf("first@example.com"), "member")
})

test("nobody new is made admin on an install that already has a user and no admin", async () => {
  sql.exec(
    "INSERT INTO user (id, name, email, email_verified, created_at, updated_at, role) VALUES ('old', 'Old', 'old@example.com', 1, 1, 1, 'member')",
  )
  openSignUps()
  const handle = auth()
  await signUp(handle, "new@example.com")
  assert.equal(roleOf("new@example.com"), "member")
  assert.equal(roleOf("old@example.com"), "member")
})

test("first sign-ups at the same moment never make two admins", async () => {
  openSignUps()
  // Two handlers, as two server instances on one database.
  await Promise.all([signUp(auth(), "first@example.com"), signUp(auth(), "second@example.com")])
  const { admins } = sql.prepare("SELECT count(*) AS admins FROM user WHERE role = 'admin'").get()
  assert.ok(admins <= 1)
})
