// An admin owner, another admin, a teammate and a guest, calling Drop's routes and MCP tools.
import { createMcpHandler } from "nitro-mcp-toolkit"
import { H3Event, toResponse } from "vite-hub/server"
import { insertDrop, reset, sql, state } from "../cost/harness.mjs"

const ORIGIN = "https://drop.example"

const person = (userId, role, extra = {}) => ({
  userId,
  name: userId,
  email: `${userId}@example.com`,
  image: null,
  role,
  actorKind: "browser",
  actorName: userId,
  teams: {},
  ...extra,
})
export const ada = person("ada", "admin", { teams: { acme: "owner" } })
export const boss = person("boss", "admin")
export const mate = person("mate", "member", { teams: { acme: "member" } })
export const guest = null
export const agent = { ...ada, actorKind: "agent", actorName: "Claude Code", clientId: "claude" }

/** A fresh database with the people above and `doc`, an HTML drop of ada's that anyone with its link can edit. */
export function seed() {
  reset()
  state.teams = true
  state.identities = Object.fromEntries([ada, boss, mate].map((who) => [who.userId, who]))
  for (const { userId, email, role } of [ada, boss, mate])
    sql.prepare("INSERT INTO user (id, name, email, role) VALUES (?, ?, ?, ?)").run(userId, userId, email, role)
  sql.exec(`INSERT INTO organization (id, name, slug) VALUES ('acme', 'Acme', 'acme');
    INSERT INTO member (id, organization_id, user_id, role)
      VALUES ('m1', 'acme', 'ada', 'owner'), ('m2', 'acme', 'mate', 'member')`)
  sql.exec("INSERT OR IGNORE INTO oauth_client (id, client_id, redirect_uris) VALUES ('claude', 'claude', '[]')")
  for (const { userId } of [ada, mate])
    sql
      .prepare("INSERT INTO oauth_consent (id, client_id, user_id, scopes) VALUES (?, 'claude', ?, '[]')")
      .run(`consent-${userId}`, userId)
  insertDrop("doc", { owner_id: "ada", publisher_id: "ada", kind: "html", filename: "doc.html", share: "public_edit" })
}

const logged = (event) => {
  event.context.log = { set() {}, error() {}, warn() {}, getContext: () => ({}) }
  return event
}

export async function ask(who, handler, path, { method = "GET", body, ...params } = {}) {
  state.who = who
  const event = logged(
    new H3Event(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: body ? { "content-type": "application/json" } : {},
        body: body && JSON.stringify(body),
      }),
    ),
  )
  event.context.params = params
  const value = await Promise.resolve()
    .then(() => handler(event))
    .catch((error) => error)
  const response = await toResponse(value, event)
  const text = await response.text()
  return { status: response.status, text, body: /^[[{]/.test(text) ? JSON.parse(text) : null }
}

export function mcp(tools) {
  const server = createMcpHandler({ name: "drop-test", version: "1", origin: false, tools })
  return async (who, tool, input) => {
    state.who = who
    const event = logged(
      new H3Event(
        new Request(`${ORIGIN}/mcp`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "mcp-protocol-version": "2025-06-18",
            "mcp-method": "tools/call",
            "mcp-name": tool.name,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: tool.name, arguments: input },
          }),
        }),
      ),
    )
    const text = await (await toResponse(await server(event), event)).text()
    const { result, error } = JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1])
    return error ? { isError: true, content: [{ text: error.message }] } : result
  }
}
