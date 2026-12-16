import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { expect, test, vi } from "vite-plus/test"
import { H3Event, toResponse } from "vite-hub/server"
import { checkInterfaces, cliSurface, httpSurface, mcpSurface, uiSurface } from "whocalls/check"
import { migrate } from "./cost/harness.mjs"

vi.mock("../server/utils/inbox.ts", () => ({
  listInbox: vi.fn(),
  readInbox: vi.fn(),
  followInbox: vi.fn(),
  sendInbox: vi.fn(),
  inboxConversation: vi.fn(),
}))

migrate()
const root = new URL("..", import.meta.url).pathname
const operations = await import("../server/utils/inbox-operations.ts")
const { COMMANDS } = await import("../scripts/inbox.mjs")
const { inboxRegistry } = operations
const schema = (input) => input["~standard"].jsonSchema.input({ target: "draft-2020-12" })
const files = (dir, match) =>
  readdirSync(join(root, dir), { recursive: true })
    .filter((name) => match.test(name))
    .map((name) => join(dir, name))
const source = (file) => readFileSync(join(root, file), "utf8")

/** The operation each Inbox route calls, read from the route file. A route that calls none fails the test. */
const routes = files("server/api/inbox", /\.(get|put|post)\.ts$/).map((file) => {
  const [, name, method] = /([^/]+)\.(get|put|post)\.ts$/.exec(file)
  const called = /callInbox\(\s*[^,]+,\s*[^,]+,\s*"http",\s*(\w+)/.exec(source(file))
  const path = name === "index" ? "/api/inbox" : `/api/inbox/${name}`
  return { file, method: method.toUpperCase(), path, operation: called && operations[called[1]] }
})

test("every Inbox route, tool, command and UI call reaches an operation or says why not", async () => {
  for (const route of routes) assert.ok(route.operation, `${route.file} calls no inbox operation`)
  const registered = source("server/mcp/index.ts")
  // A tool is an Inbox tool when it reaches the Inbox code, whatever its name.
  const toolFiles = files("server/mcp/tools", /\.ts$/).filter((file) =>
    /utils\/(inbox|inbox-operations|drop-access)"/.test(source(file)),
  )
  const mcp = createMcpHandler({
    name: "drop-test",
    version: "1",
    origin: false,
    tools: await Promise.all(
      toolFiles.map(async (file) => {
        assert.match(
          registered,
          new RegExp(`from "\\./tools/${/(\w+)\.ts$/.exec(file)[1]}"`),
          `${file} is registered by hand`,
        )
        return (await import(pathToFileURL(join(root, file)).href)).default
      }),
    ),
  })
  const request = new H3Event(
    new Request("https://drop.example/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
        "mcp-method": "tools/list",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    }),
  )
  request.context.log = { set() {}, error() {}, warn() {} }
  const body = await (await toResponse(await mcp(request), request)).text()
  const { tools } = JSON.parse(body.startsWith("{") ? body : body.match(/^data: (.+)$/m)[1]).result
  assert.equal(tools.length, toolFiles.length)
  for (const tool of tools)
    for (const [property, definition] of Object.entries(tool.inputSchema.properties))
      assert.ok(definition.description, `${tool.name}.${property} has a description`)
  const scripted = [...source("scripts/inbox.mjs").matchAll(/^ {4}case "(\w+)":/gm)].map((match) => match[1])
  for (const command of scripted) assert.ok(Object.hasOwn(COMMANDS, command), `${command} is in COMMANDS`)

  const ui = {}
  for (const file of files("app", /\.(ts|vue)$/)) {
    const text = source(file)
    for (const found of text.matchAll(/"(\/api\/inbox(?:\/[\w-]+)?)"/g)) {
      const window = text.slice(found.index + 1, found.index + 160).split(/"\/api\//)[0]
      const method = /method:\s*"(\w+)"/.exec(window)?.[1] ?? "GET"
      const route = routes.find((candidate) => candidate.method === method && candidate.path === found[1])
      if (route) ui[`${file} ${method} ${found[1]}`] = [route.operation.name]
    }
  }

  const { problems } = checkInterfaces(inboxRegistry, {
    http: httpSurface({
      name: inboxRegistry.options.name,
      operations: routes.map(({ operation }) => ({
        name: operation.name,
        kind: operation.kind,
        summary: operation.summary,
        description: operation.description,
        inputSchema: schema(operation.input),
      })),
    }),
    mcp: mcpSurface(inboxRegistry, tools),
    cli: [
      ...cliSurface(
        Object.entries(COMMANDS).flatMap(([command, operation]) =>
          operation ? [{ command: [command], operation }] : [],
        ),
      ),
      ...Object.entries(COMMANDS)
        .filter(([, operation]) => !operation)
        .map(([command]) => ({
          id: command,
          only: "Not an Inbox operation: it uploads a file through the files route.",
        })),
    ],
    ui: uiSurface(ui),
  })
  expect(problems).toEqual([])
})
