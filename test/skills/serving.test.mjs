import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test, vi } from "vite-plus/test"
import { skills as bundledComarkSkills } from "comark-ui/skills"
import { H3Event, toResponse } from "vite-hub/server"
import { parseTarGzip } from "nanotar"
import { createMcpHandler } from "nitro-mcp-toolkit"
import { migrate } from "../cost/harness.mjs"
const { default: discovery } = await import("../../server/middleware/0.3.well-known.ts")
const { mcpSkills, skillResources } = await import("../../server/utils/mcp-skills.ts")

migrate()
const root = new URL("../../skills/", import.meta.url)
const sha256 = async (bytes) =>
  `sha256:${Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) => byte.toString(16).padStart(2, "0")).join("")}`

async function get(path) {
  const event = new H3Event(new Request(`https://drop.example${path}`))
  event.context.log = { set() {}, error() {} }
  return discovery(event)
}

test("OAuth discovery handles preflight requests alongside the skills index", async () => {
  const url = "https://drop.example/.well-known/oauth-protected-resource"
  const response = await discovery(new H3Event(new Request(url, { method: "OPTIONS" })))
  assert.equal(response.status, 204)
  assert.equal(response.headers.get("access-control-allow-origin"), "*")
})

// On the 2026-07-28 revision, where the Skills extension lives: every request carries its version and capabilities.
const server = createMcpHandler(
  { name: "drop-test", version: "1", origin: false, resources: skillResources },
  { extensionPlugins: [mcpSkills()] },
)
async function mcp(method, params = {}) {
  const meta = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": { extensions: { "io.modelcontextprotocol/skills": {} } },
  }
  const event = new H3Event(
    new Request("https://drop.example/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": method,
        ...(params.uri && method === "resources/read" ? { "mcp-name": params.uri } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: meta } }),
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  const text = await (await toResponse(await server(event), event)).text()
  return JSON.parse(text.startsWith("{") ? text : text.match(/^data: (.+)$/m)[1])
}

test("Discovery v0.2.0: a multi-file skill is a tar.gz of the skill directory, SKILL.md at its root, matching its digest", async () => {
  const index = await (await get("/.well-known/agent-skills/index.json")).json()
  assert.equal(index.$schema, "https://schemas.agentskills.io/discovery/0.2.0/schema.json")
  const entry = index.skills.find((skill) => skill.name === "prototype")
  assert.equal(entry.type, "archive")
  assert.equal(entry.url, "/.well-known/agent-skills/prototype.tar.gz")

  const response = await get(entry.url)
  assert.equal(response.headers.get("content-type"), "application/gzip")
  const bytes = new Uint8Array(await response.arrayBuffer())
  assert.equal(entry.digest, await sha256(bytes))
  const files = await parseTarGzip(bytes)
  assert.deepEqual(files.map((file) => file.name).sort(), ["SKILL.md", "assets/picker.js", "references/canvas.md"])
  assert.equal(
    files.find((file) => file.name === "assets/picker.js").text,
    await readFile(new URL("prototype/assets/picker.js", root), "utf8"),
  )
})

test("each skill file is served on its own as sandboxed text, Markdown as Markdown, and v0.1.0 lists the files", async () => {
  const picker = await get("/.well-known/agent-skills/prototype/assets/picker.js")
  assert.equal(picker.headers.get("content-type"), "text/plain; charset=utf-8")
  assert.equal(picker.headers.get("content-security-policy"), "default-src 'none'; sandbox")
  assert.equal(
    (await get("/.well-known/skills/prototype/SKILL.md")).headers.get("content-type"),
    "text/markdown; charset=utf-8",
  )
  const v1 = await (await get("/.well-known/skills/index.json")).json()
  const v2 = await (await get("/.well-known/agent-skills/index.json")).json()
  const prototype = v1.skills.find((skill) => skill.name === "prototype")
  assert.equal(prototype.version, v2.skills.find((skill) => skill.name === "prototype").digest.slice(7, 19))
  assert.deepEqual(prototype.files, ["SKILL.md", "assets/picker.js", "references/canvas.md"])
})

test("MCP Skills extension: skills/list names every file with its digest and size, and resources/read serves each", async () => {
  const listed = await mcp("skills/list")
  assert.equal(listed.error, undefined, listed.error?.message)
  const skill = listed.result.skills.find((item) => item.frontmatter.name === "prototype")
  assert.equal(skill.uri, "skill://prototype/SKILL.md")
  assert.deepEqual(
    skill.resources.map((item) => item.uri),
    ["skill://prototype/SKILL.md", "skill://prototype/assets/picker.js", "skill://prototype/references/canvas.md"],
  )

  for (const item of skill.resources) {
    const read = await mcp("resources/read", { uri: item.uri })
    assert.equal(read.error, undefined, read.error?.message)
    const [content] = read.result.contents
    const bytes = new TextEncoder().encode(content.text)
    assert.equal(bytes.byteLength, item.size)
    assert.equal(await sha256(bytes), item.digest)
    assert.equal(content.mimeType, item.uri.endsWith(".js") ? "text/javascript" : "text/markdown")
  }

  assert.deepEqual((await mcp("skills/get", { uri: skill.uri })).result.skill, skill)
  const missing = await mcp("resources/read", { uri: "skill://prototype/assets/nothing.js" })
  assert.equal(missing.error.code, -32602)
})

test("only before-after-evidence is listed and old links follow its switch", async () => {
  const { default: settings } = await import("../../server/skills.ts")
  const name = "before-after-evidence"
  const index = await (await get("/.well-known/skills/index.json")).json()
  const listed = await mcp("skills/list")
  for (const names of [
    index.skills.map((item) => item.name),
    listed.result.skills.map((item) => item.frontmatter.name),
  ]) {
    assert.deepEqual(
      names.filter((item) => item.endsWith("-evidence")),
      [name],
    )
  }
  const old = "skill://pr-evidence/SKILL.md"
  assert.equal((await mcp("skills/get", { uri: old })).result.skill.uri, `skill://${name}/SKILL.md`)
  assert.equal((await mcp("skills/get", { uri: "skill://pr-evidence" })).result.skill.uri, `skill://${name}/SKILL.md`)
  for (const [path, target] of [
    ["SKILL.md", `${name}/SKILL.md`],
    ["scripts/compress-screenshot.py", `${name}/scripts/compress-screenshot.py`],
    ["references/review.md", `${name}/references/blocks.md`],
    ["references/annotations.md", "comark-ui/SKILL.md"],
    ["references/comark-ui/references/annotate.md", "comark-ui/references/annotate.md"],
  ]) {
    const response = await get(`/.well-known/skills/pr-evidence/${path}`)
    assert.equal(response.status, 308)
    assert.equal(response.headers.get("location"), `https://drop.example/.well-known/skills/${target}`)
    const read = await mcp("resources/read", { uri: `skill://pr-evidence/${path}` })
    assert.equal(read.result.contents[0].text, await (await get(`/.well-known/skills/${target}`)).text())
  }
  const archive = await get("/.well-known/agent-skills/pr-evidence.tar.gz")
  assert.equal(archive.headers.get("location"), `https://drop.example/.well-known/agent-skills/${name}.tar.gz`)
  try {
    await settings.set(name, false)
    assert.equal((await mcp("skills/get", { uri: old })).error.code, -32602)
    assert.equal((await get("/.well-known/skills/pr-evidence/SKILL.md")).status, 404)
    const uri = "skill://pr-evidence/references/comark-ui/references/annotate.md"
    assert.equal((await mcp("resources/read", { uri })).error.code, -32602)
  } finally {
    await settings.set(name, true)
  }
})

test("bundled Comark UI skills serve every file and archive through discovery and MCP without upstream requests", async () => {
  const fetch = vi.fn(() => {
    throw new Error("Serving bundled skills must not fetch upstream")
  })
  vi.stubGlobal("fetch", fetch)
  try {
    const v1 = await (await get("/.well-known/skills/index.json")).json()
    const v2 = await (await get("/.well-known/agent-skills/index.json")).json()
    const listed = await mcp("skills/list")
    assert.equal(listed.error, undefined, listed.error?.message)
    for (const skill of bundledComarkSkills) {
      const entry = v1.skills.find((item) => item.name === skill.name)
      const paths = skill.files.map((file) => file.path)
      if (skill.name === "before-after-evidence") paths.push("references/drop.md", "scripts/compress-screenshot.py")
      assert.deepEqual(entry.files.toSorted(), paths.toSorted())
      const archiveEntry = v2.skills.find((item) => item.name === skill.name)
      const archive = new Uint8Array(await (await get(archiveEntry.url)).arrayBuffer())
      assert.equal(archiveEntry.digest, await sha256(archive))
      const files = await parseTarGzip(archive)
      for (const path of paths) {
        const text =
          skill.files.find((file) => file.path === path)?.text ??
          (await readFile(new URL(`${skill.name}/${path}`, root), "utf8"))
        assert.equal(await (await get(`/.well-known/skills/${skill.name}/${path}`)).text(), text)
        assert.equal(files.find((item) => item.name === path).text, text)
        const resource = await mcp("resources/read", { uri: `skill://${skill.name}/${path}` })
        assert.equal(resource.result.contents[0].text, text)
        if (path.endsWith(".yaml")) assert.equal(resource.result.contents[0].mimeType, "application/yaml")
      }
      assert.ok(listed.result.skills.some((item) => item.frontmatter.name === skill.name))
    }
    assert.equal(fetch.mock.calls.length, 0)
  } finally {
    vi.unstubAllGlobals()
  }
})

test("admins can toggle bundled skills while their source links point upstream", async () => {
  const { default: settings } = await import("../../server/skills.ts")
  const { default: catalog } = await import("../../server/api/skills/index.get.ts")
  const who = globalThis.dropTest.who
  globalThis.dropTest.who = { role: "admin" }
  const event = () => new H3Event(new Request("https://drop.example/api/skills"))
  try {
    for (const skill of bundledComarkSkills) {
      const entry = (await catalog(event())).find((item) => item.name === skill.name)
      assert.equal(entry.source, `https://comark-ui.onmax.me/.well-known/skills/${skill.name}/SKILL.md`)
      await settings.set(skill.name, false)
      assert.ok(
        !(await (await get("/.well-known/skills/index.json")).json()).skills.some((item) => item.name === skill.name),
      )
      assert.equal((await mcp("skills/get", { uri: `skill://${skill.name}/SKILL.md` })).error.code, -32602)
      assert.equal((await get(`/.well-known/skills/${skill.name}/SKILL.md`)).status, 404)
      assert.equal((await catalog(event())).find((item) => item.name === skill.name).enabled, false)
      await settings.set(skill.name, true)
    }
  } finally {
    globalThis.dropTest.who = who
  }
})
