import assert from "node:assert/strict"
import { handleAuthRequest, setAuthRuntimeEnvResolver } from "@vite-hub/auth/internal/server"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { beforeAll, test, vi } from "vite-plus/test"
import { migrate, openSignUps, reset, state } from "../cost/harness.mjs"

const created = vi.hoisted(() => ({ count: 0 }))

vi.mock("nitro/runtime-config", () => ({ useRuntimeConfig: () => ({ clientIpHeader: "x-forwarded-for" }) }))
vi.mock("../../server/utils/device-consent.ts", async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    deviceConsent: () => {
      const plugin = actual.deviceConsent()
      return {
        ...plugin,
        init: (context) => {
          created.count++
          return plugin.init(context)
        },
      }
    },
  }
})

const { default: database } = await import("../../server/databases/default/index.ts")
const { default: shipped } = await import("../../server/auth.ts")
const { teamLimitAdapter } = await import("../../server/utils/team-limit-adapter.ts")
const { authRequest } = await import("../../server/utils/logs.ts")

const definition = {
  ...shipped,
  options: (input) => ({
    ...shipped.options(input),
    database: teamLimitAdapter(drizzleAdapter(state.db, { provider: "sqlite", schema: database.schema })),
    rateLimit: { enabled: false },
  }),
}

const secret = (value) => ({ unseal: () => value })
const env = {
  auth: {
    github: { clientId: secret("id"), clientSecret: secret("secret") },
    secret: secret("a-test-secret-that-is-long-enough-to-use"),
  },
  drop: { quotas: {}, testSignin: true },
}

const SECURE = "https://drop.example"
const PLAIN = "http://localhost:3000"

const cookiesOf = (response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ")

function call(origin, path, { cookie, body, headers = {} } = {}) {
  const request = new Request(`${origin}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      origin,
      ...(cookie ? { cookie } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  return handleAuthRequest(definition, request)
}

async function signUp(origin, name) {
  const response = await call(origin, "/api/auth/sign-up/email", {
    body: { name, email: `${name}@example.com`, password: "a-long-enough-password" },
  })
  assert.equal(response.status, 200, await response.clone().text())
  return cookiesOf(response)
}

const whoami = async (origin, cookie) =>
  (await (await call(origin, "/api/auth/get-session", { cookie })).json())?.user?.name ?? null

beforeAll(() => {
  migrate()
  reset()
  openSignUps()
  setAuthRuntimeEnvResolver(() => env)
})

test("requests with the same inputs share one Better Auth instance", async () => {
  const cookie = await signUp(SECURE, "ada")
  assert.equal(await whoami(SECURE, cookie), "ada")
  const before = created.count
  for (let attempt = 0; attempt < 5; attempt++) assert.equal(await whoami(SECURE, cookie), "ada")
  assert.equal(created.count, before, "a request that finds a ready instance builds none")
})

test("concurrent requests from two people and a guest each see only their own identity", async () => {
  const [ada, grace] = [await signUp(SECURE, "ada-two"), await signUp(SECURE, "grace")]
  const people = [
    ["ada-two", ada],
    ["grace", grace],
    [null, undefined],
  ]
  const asked = Array.from({ length: 36 }, (_, index) => people[index % people.length])
  const seen = await Promise.all(asked.map(([, cookie]) => whoami(SECURE, cookie)))
  assert.deepEqual(
    seen,
    asked.map(([name]) => name),
  )
})

test("the hooks of a shared instance log to the request that runs them", async () => {
  await whoami(SECURE)
  const endpoints = ["/oauth2/token", "/oauth2/revoke"]
  const seen = []
  const events = Array.from({ length: 12 }, (_, index) => ({
    endpoint: endpoints[index % endpoints.length],
    context: {},
    req: { context: { log: { set: (fields) => seen.push([index, fields.oauth?.endpoint]) } } },
    url: new URL(`${SECURE}/api/auth${endpoints[index % endpoints.length]}`),
  }))
  await Promise.all(
    events.map((event) =>
      authRequest.run(event, () =>
        call(SECURE, `/api/auth${event.endpoint}`, { body: { token: "x", client_id: "client" } }),
      ),
    ),
  )
  events.forEach(({ endpoint, context }, index) => {
    assert.equal(context.oauthEndpoint, endpoint)
    assert.deepEqual(
      seen.filter(([event, logged]) => event === index && logged),
      [[index, endpoint]],
    )
  })
})

test("two origins on one server keep their own base URL, cookies and origin check, in either order", async () => {
  let people = 0
  for (const order of [
    [SECURE, PLAIN],
    [PLAIN, SECURE],
    [SECURE, PLAIN],
  ]) {
    for (const origin of order) {
      const name = `person-${people++}`
      const cookie = await signUp(origin, name)
      assert.equal(cookie.includes("__Host-drop") || cookie.startsWith("__Secure-"), origin === SECURE, cookie)
      assert.equal(await whoami(origin, cookie), name)
      const crossed = await call(origin, "/api/auth/sign-out", {
        cookie,
        body: {},
        headers: { origin: origin === SECURE ? PLAIN : SECURE },
      })
      assert.equal(crossed.status, 403)
    }
  }
})
