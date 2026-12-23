import assert from "node:assert/strict"
import { betterAuth } from "better-auth"
import { memoryAdapter } from "better-auth/adapters/memory"
import { test } from "vite-plus/test"
import { signInErrors } from "../../server/utils/sign-in-errors.ts"

const auth = betterAuth({
  baseURL: "https://drop.example",
  secret: "a-test-secret-that-is-long-enough-to-use",
  database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
  logger: { disabled: true },
  socialProviders: { github: { clientId: "id", clientSecret: "secret" } },
  plugins: [signInErrors()],
})

const landing = async (path) =>
  (await auth.handler(new Request(`https://drop.example/api/auth${path}`))).headers.get("location")

test("a GitHub form left open until its sign-in expired returns to Drop's sign-in page", async () => {
  assert.equal(await landing("/callback/github?code=x&state=expired"), "/signin?error=state_mismatch")
})
