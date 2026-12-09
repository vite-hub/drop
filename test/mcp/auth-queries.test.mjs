// Every Executor tool call opens a new MCP session: initialize, notifications/initialized and tools/call, each
// a request that checks the access token again (executor#2465). On Workers, Better Auth is built for each
// request, so what its checks read from D1 is paid three times per tool call.
import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { readdirSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { pathToFileURL } from "node:url"
import { betterAuth } from "better-auth"
import { getMigrations } from "better-auth/db/migration"
// The package itself: vitest swaps `vite-hub/auth/mcp` for a stub (test/stubs.ts).
import { mcpOAuth } from "@vite-hub/auth/mcp"
import { test } from "vite-plus/test"
import { dropOAuth } from "../../server/utils/oauth-resources.ts"

const origin = "https://drop.example.com"
const mcp = `${origin}/mcp`
const redirectUri = "http://127.0.0.1:8080/callback"

// `verifyAppAccessToken()` is internal to @vite-hub/auth, so it is read from its built chunk.
const dist = "node_modules/@vite-hub/auth/dist"
const chunk = readdirSync(dist).find((name) => /^mcp-token-[\w-]+\.js$/.test(name))
const { verifyAppAccessToken } = Object.values(await import(pathToFileURL(join(dist, chunk)).href)).find(
  (value) => typeof value?.verifyAppAccessToken === "function",
)

test("an MCP request after the first reads no OAuth resource rows", async () => {
  const database = new DatabaseSync(":memory:")
  const options = {
    database,
    baseURL: origin,
    secret: "test-secret-for-mcp-auth-queries-1234567890",
    emailAndPassword: { enabled: true },
    plugins: [...mcpOAuth(dropOAuth(origin))],
  }
  try {
    await (await getMigrations(options)).runMigrations()
    const auth = betterAuth(options)
    const call = (path, { body, form, cookie } = {}) =>
      auth.handler(
        new Request(`${origin}/api/auth${path}`, {
          method: body || form ? "POST" : "GET",
          headers: {
            origin,
            ...(cookie ? { cookie } : {}),
            ...(body ? { "content-type": "application/json" } : {}),
            ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
          },
          body: body ? JSON.stringify(body) : form ? new URLSearchParams(form) : undefined,
        }),
      )
    const signUp = await call("/sign-up/email", {
      body: { name: "Agent owner", email: "owner@example.test", password: "local-auth-queries-password" },
    })
    const cookie = signUp.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ")
    const registered = await call("/oauth2/register", {
      body: {
        client_name: "Executor",
        redirect_uris: [redirectUri],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      },
    })
    const { client_id } = await registered.json()
    const verifier = randomBytes(32).toString("base64url")
    const authorize = new URLSearchParams({
      response_type: "code",
      client_id,
      redirect_uri: redirectUri,
      scope: "openid profile email offline_access",
      state: "auth-queries",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: mcp,
    })
    const consentPage = new URL(
      (await call(`/oauth2/authorize?${authorize}`, { cookie })).headers.get("location"),
      origin,
    )
    const consent = await call("/oauth2/consent", {
      cookie,
      body: { accept: true, oauth_query: consentPage.search.slice(1) },
    })
    const code = new URL((await consent.json()).url).searchParams.get("code")
    const issued = await call("/oauth2/token", {
      form: {
        client_id,
        grant_type: "authorization_code",
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
        resource: mcp,
      },
    })
    const { access_token } = await issued.json()
    assert.ok(access_token)

    const prepare = database.prepare.bind(database)
    const read = []
    database.prepare = (query) => {
      read.push(query)
      return prepare(query)
    }
    // Drop's check on /mcp (server/utils/identity.ts → requireCaller), with Better Auth built for the request.
    const mcpRequest = async () => {
      read.length = 0
      const [error] = await verifyAppAccessToken(access_token, origin, new URL(mcp), betterAuth(options))
      assert.equal(error, undefined, error?.message)
      return read.filter((query) => /from "oauthResource"/.test(query)).length
    }
    await mcpRequest()
    assert.equal(await mcpRequest(), 0, "Drop's resources come from its config, so a warm isolate knows them")
  } finally {
    database.close()
  }
})
