import assert from "node:assert/strict"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { organization } from "better-auth/plugins"
import { test } from "vite-plus/test"
import { answerError } from "../../app/utils/client-errors.ts"
import { migrate, reset, sql, state } from "../cost/harness.mjs"

const { teamLimitAdapter } = await import("../../server/utils/team-limit-adapter.ts")
const { default: schema } = await import("../../server/databases/default/index.ts")

migrate()

test("a team's page lists every member of a team with more than 100", async () => {
  reset()
  const auth = betterAuth({
    baseURL: "https://drop.example",
    secret: "test-only-secret-at-least-thirty-two-characters",
    database: teamLimitAdapter(drizzleAdapter(state.db, { provider: "sqlite", schema: schema.schema })),
    emailAndPassword: { enabled: true },
    plugins: [organization({ creatorRole: "owner", membershipLimit: () => 1000 })],
  })
  const signedUp = await auth.api.signUpEmail({
    body: { email: "roster@example.com", password: "a-long-password", name: "Owner" },
    returnHeaders: true,
  })
  const headers = new Headers({ cookie: signedUp.headers.get("set-cookie").split(";")[0] })
  const team = await auth.api.createOrganization({ headers, body: { name: "Acme", slug: "acme" } })
  for (let index = 0; index < 150; index++) {
    sql.prepare("INSERT INTO user (id, name, email) VALUES (?, ?, ?)").run(`u${index}`, "Mate", `u${index}@example.com`)
    sql
      .prepare("INSERT INTO member (id, organization_id, user_id, role) VALUES (?, ?, ?, 'member')")
      .run(`m${index}`, team.id, `u${index}`)
  }
  Object.assign(globalThis, {
    answerError,
    useAuthClient: () => ({
      organization: {
        getFullOrganization: async ({ query }) => ({
          data: await auth.api.getFullOrganization({ headers, query }),
          error: null,
        }),
      },
    }),
  })
  const { useTeams } = await import("../../app/composables/useTeams.ts")
  const { members } = await useTeams().full(team.id)
  assert.equal(members.length, 151)
  assert.equal(members.find((member) => member.userId === "u149").user.email, "u149@example.com")
})
