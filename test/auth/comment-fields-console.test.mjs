// The Console page that edits a team's comment fields: who gets the section, and whose schema its operations touch.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { H3Event } from "vite-hub/server"
import { beforeEach, test, vi } from "vite-plus/test"
import { migrate, reset, sql, state, who } from "../cost/harness.mjs"

const { default: authorize } = await import("../../server/console-authorize.ts")
const { default: read } = await import("../../server/operations/comment-fields/read.ts")
const { default: write } = await import("../../server/operations/comment-fields/write.ts")
const { default: me } = await import("../../server/api/me.get.ts")
const { teamsOf } = await import("../../server/utils/teams.ts")

// The harness stubs `identityOf` with a lookup. This one answers from the tables, with the real team roles.
async function identity(id) {
  const person = sql.prepare("SELECT role FROM user WHERE id = ? AND coalesce(banned, 0) = 0").get(id)
  return person ? { userId: id, role: person.role, teams: await teamsOf(id) } : null
}

const schema = {
  type: "object",
  required: ["importance"],
  properties: { importance: { type: "integer", title: "Importance", minimum: 1, maximum: 5 } },
}
const people = {
  root: { role: "admin", teams: {} },
  boss: { role: "member", teams: { acme: "owner" } },
  lead: { role: "member", teams: { acme: "admin", globex: "member" } },
  member: { role: "member", teams: { acme: "member" } },
  outsider: { role: "member", teams: {} },
}
const context = (name) => ({
  app: { user: { id: "console-user", email: `${name}@fields.example`, emailVerified: true } },
})
const signed = (name) => ({
  via: "console",
  key: "CONSOLE_TEST",
  request: new Request("https://drop.example/_vitehub/rpc/comment-fields.read", { method: "POST" }),
  ...context(name).app,
})
const editable = async (name) => (await read.run({}, context(name))).teams.map((team) => team.id)
const save = (name, team, input = schema) => write.run({ team, schema: input }, context(name))

migrate()
beforeEach(() => {
  reset()
  sql.exec("DELETE FROM comment_field_schemas; DELETE FROM member; DELETE FROM organization")
  const identities = new Proxy({}, { get: (_, id) => identity(id) })
  Object.assign(state, { teams: true, members: "", contentOrigin: "", identities })
  const team = sql.prepare("INSERT INTO organization (id, name, slug) VALUES (?, ?, ?)")
  team.run("acme", "Acme", "acme")
  team.run("globex", "Globex", "globex")
  for (const [name, { role, teams }] of Object.entries(people)) {
    sql
      .prepare("INSERT INTO user (id, name, email, email_verified, role) VALUES (?, ?, ?, 1, ?)")
      .run(name, name, `${name}@fields.example`, role)
    for (const [id, teamRole] of Object.entries(teams))
      sql
        .prepare("INSERT INTO member (id, organization_id, user_id, role) VALUES (?, ?, ?, ?)")
        .run(`${name}-${id}`, id, name, teamRole)
  }
})

test("only owners and admins of a team get the section, and nothing else with it", async () => {
  assert.equal(await authorize(signed("root")), true)
  for (const name of ["boss", "lead"])
    assert.deepEqual(await authorize(signed(name)), { sections: ["site", "comments:read", "comment-fields"] })
  for (const name of ["member", "outsider", "nobody"])
    assert.deepEqual(await authorize(signed(name)), { sections: ["site", "comments:read"] })
  state.teams = false
  for (const name of ["boss", "lead"])
    assert.deepEqual(await authorize(signed(name)), { sections: ["site", "comments:read"] })
})

test("an unverified or banned account gets no section and no teams", async () => {
  const unverified = { ...signed("boss"), user: { id: "console-user", email: "boss@fields.example" } }
  assert.deepEqual(await authorize(unverified), { sections: ["site", "comments:read"] })
  sql.prepare("UPDATE user SET banned = 1 WHERE id = 'boss'").run()
  assert.deepEqual(await authorize(signed("boss")), { sections: ["site", "comments:read"] })
  assert.deepEqual(await editable("boss"), [])
})

test("an agent reads the fields and gets no other operation", async () => {
  const request = new Request("http://vitehub.local/_vitehub/rpc", { method: "POST" })
  for (const user of [context("boss").app.user, context("member").app.user, undefined])
    assert.deepEqual(await authorize({ via: "agent", request, user }), { sections: ["comment-fields:read"] })
  // A ":read" grant runs an operation only when its kind is "read".
  assert.equal(read.kind, "read")
  assert.equal(write.kind, "write")
  await save("boss", "acme")
  assert.deepEqual((await read.run({}, context("boss"))).teams, [{ id: "acme", name: "Acme", schema }])
  assert.deepEqual(await editable("member"), [])
})

test("read answers with the teams the person runs, and every team for an instance admin", async () => {
  assert.deepEqual(await editable("root"), ["acme", "globex"])
  assert.deepEqual(await editable("boss"), ["acme"])
  assert.deepEqual(await editable("lead"), ["acme"])
  assert.deepEqual(await editable("member"), [])
  assert.deepEqual(await editable("outsider"), [])
  assert.deepEqual((await read.run({}, { app: { user: null } })).teams, [])
})

test("with teams off nobody reads or writes, an instance admin included", async () => {
  state.teams = false
  for (const name of Object.keys(people)) {
    assert.deepEqual(await editable(name), [])
    await assert.rejects(save(name, "acme"), { status: 403 })
  }
})

test("on a team Drop its admins edit one form, and nobody else gets the page", async () => {
  Object.assign(state, { mode: "team", teams: false })
  assert.equal(await authorize(signed("root")), true)
  assert.deepEqual((await read.run({}, context("root"))).teams, [{ id: "drop", name: null, schema: null }])
  assert.deepEqual(await save("root", "drop"), { schema })
  assert.deepEqual((await read.run({}, context("root"))).teams, [{ id: "drop", name: null, schema }])
  await assert.rejects(save("root", "acme"), { status: 403 })
  for (const name of ["boss", "lead", "member", "outsider"]) {
    assert.deepEqual(await authorize(signed(name)), { sections: ["site", "comments:read"] })
    assert.deepEqual(await editable(name), [])
    await assert.rejects(save(name, "drop"), { status: 403 })
  }
})

test("write is checked per team on every call", async () => {
  for (const [name, team] of [
    ["member", "acme"],
    ["outsider", "acme"],
    ["lead", "globex"],
    ["boss", "globex"],
    ["root", "missing"],
  ]) {
    await assert.rejects(save(name, team), { status: 403, code: "COMMENT_FIELDS_FORBIDDEN" })
    await assert.rejects(save(name, team, null), { status: 403, code: "COMMENT_FIELDS_FORBIDDEN" })
  }
  assert.deepEqual(await save("root", "globex"), { schema })
  sql.prepare("UPDATE member SET role = 'member' WHERE user_id = 'boss'").run()
  await assert.rejects(save("boss", "acme"), { status: 403 })
})

test("a saved schema reads back, and null removes it", async () => {
  assert.deepEqual(await save("lead", "acme"), { schema })
  assert.deepEqual((await read.run({}, context("boss"))).teams, [{ id: "acme", name: "Acme", schema }])
  assert.equal(sql.prepare("SELECT updated_by FROM comment_field_schemas").get().updated_by, "lead")
  assert.deepEqual(await save("boss", "acme", null), { schema: null })
  assert.deepEqual((await read.run({}, context("lead"))).teams, [{ id: "acme", name: "Acme", schema: null }])
})

test("an invalid schema says which field is wrong, and leaves the saved one alone", async () => {
  await save("boss", "acme")
  const invalid = (properties) => save("boss", "acme", { type: "object", properties })
  await assert.rejects(invalid({ area: { type: "string", title: "Area", enum: [] } }), {
    status: 400,
    code: "COMMENT_FIELDS_INVALID",
    details: { message: "List at least one option in enum.", field: "area" },
  })
  await assert.rejects(invalid({ score: { type: "number", title: "Score", minimum: 5, maximum: 1 } }), {
    details: { message: "A field's minimum can't be greater than its maximum.", field: "score" },
  })
  await assert.rejects(invalid({ "1st": { type: "boolean", title: "First" } }), {
    details: { message: "A field's name starts with a letter and takes letters, digits, _ and -.", field: "1st" },
  })
  await assert.rejects(invalid({}), { details: { message: "Add at least one field to properties." } })
  assert.deepEqual((await read.run({}, context("boss"))).teams[0].schema, schema)
})

test("the viewer links to the Console page only for the teams they run", async () => {
  vi.stubEnv("VITEHUB_CONSOLE_URL", "https://console.example.com")
  vi.stubEnv("VITEHUB_PUBLIC_URL", "https://drop.example.com")
  try {
    state.who = { ...who, userId: "lead", teams: people.lead.teams }
    const viewer = await me(new H3Event(new Request("https://drop.example.com/api/me")))
    const links = Object.fromEntries(viewer.teams.map((team) => [team.id, team.fieldsUrl]))
    assert.equal(new URL(links.acme).searchParams.get("path"), "/comment-fields?team=acme")
    assert.equal(links.globex, undefined)
  } finally {
    vi.unstubAllEnvs()
  }
})

test("the team page links to the Console and sends no schema itself", () => {
  const source = readFileSync(new URL("../../app/components/TeamCommentFields.vue", import.meta.url), "utf8")
  assert.match(source, /Edit in Console/)
  assert.doesNotMatch(source, /PUT|JSON|[Tt]extarea/)
})
