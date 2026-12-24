import assert from "node:assert/strict"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { test, vi } from "vite-plus/test"
import { migrate, reset, state } from "../cost/harness.mjs"

vi.mock("nitro/runtime-config", () => ({ useRuntimeConfig: () => ({ clientIpHeader: "x-forwarded-for" }) }))
const { default: definition } = await import("../../server/auth.ts")
const { default: database } = await import("../../server/databases/default/index.ts")

const secret = (value) => ({ unseal: () => value })

test("a GitHub form left open until its sign-in expired returns to Drop's sign-in page", async () => {
  migrate()
  reset()
  const auth = betterAuth({
    ...definition.options({
      requestOrigin: "https://drop.example",
      env: {
        auth: {
          github: { clientId: secret("id"), clientSecret: secret("secret") },
          secret: secret("a-test-secret-that-is-long-enough-to-use"),
        },
        drop: { quotas: {} },
      },
    }),
    database: drizzleAdapter(state.db, { provider: "sqlite", schema: database.schema }),
  })
  const response = await auth.handler(new Request("https://drop.example/api/auth/callback/github?code=x&state=expired"))
  assert.equal(response.headers.get("location"), "/signin?error=state_mismatch")
})
