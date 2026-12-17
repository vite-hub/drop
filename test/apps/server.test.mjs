import assert from "node:assert/strict"
import { gzipSync } from "node:zlib"
import { packTar } from "modern-tar"
import { createTar } from "nanotar"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { migrate, objects, reset, sql, state, who } from "../cost/harness.mjs"
const { publishInput } = await import("../../server/utils/publish.ts")
const { default: put } = await import("../../server/api/uploads/[ticket].put.ts")
const { deleteDrop, findDrop } = await import("../../server/utils/drops.ts")
const { usageSQL } = await import("../../server/utils/quota-sql.ts")

migrate()
beforeEach(() => {
  reset()
  state.contentOrigin = "https://*-drop.example"
  state.authSecret = "test-secret"
})
afterEach(() => {
  state.contentOrigin = undefined
  state.authSecret = undefined
})

function event(url, init) {
  const e = new H3Event(new Request(url, init))
  e.context.log = { set() {}, error() {}, warn() {} }
  e.context.params = { ticket: new URL(url).pathname.split("/").pop() }
  return e
}
async function publish(archive, input) {
  const { result } = await publishInput(
    who,
    { archive: {}, note: "Build", lifetime: "temporary", ...input },
    event("https://drop.example/mcp"),
  )
  return put(event(result.uploadUrl, { method: "PUT", body: archive }))
}
const row = (id) => sql.prepare("SELECT blob_key, size, server, content_type FROM drops WHERE id = ?").get(id)
const files = (id) => sql.prepare("SELECT path, blob_key FROM drop_files WHERE drop_id = ? ORDER BY path").all(id)
const stored = async (key) => new Uint8Array(await objects.get(key).body.arrayBuffer())
const usedBytes = () => sql.prepare(usageSQL).get("owner", "2026-12", 0).bytes

test("a built server is kept as its archive, byte for byte with its symlinks, and counted at its stored size", async () => {
  const archive = gzipSync(
    await packTar([
      { header: { name: ".output/server/index.mjs", size: 8 }, body: "listen()" },
      { header: { name: ".output/server/node_modules/.bin/cli", type: "symlink", linkname: "../pkg/cli.js", size: 0 } },
      { header: { name: ".output/server/node_modules/pkg/cli.js", size: 1 }, body: "1" },
    ]),
  )
  const before = usedBytes()
  const app = await publish(archive, { archive: { server: { env: { MODE: "demo" } } } })
  assert.equal(app.kind, "app")
  assert.deepEqual(app.server, { command: ["node", ".output/server/index.mjs"], env: { MODE: "demo" } })
  const saved = row(app.id)
  assert.deepEqual(JSON.parse(saved.server), app.server)
  assert.equal(saved.size, archive.byteLength)
  assert.equal(saved.content_type, "application/gzip")
  assert.deepEqual(files(app.id), [])
  assert.deepEqual(await stored(saved.blob_key), new Uint8Array(archive))
  assert.equal(usedBytes() - before, archive.byteLength)
  const read = await findDrop(app.id)
  assert.deepEqual(read.server, app.server)

  await deleteDrop(read)
  assert.equal(objects.has(saved.blob_key), false, "deleting the app deletes its archive")
})

test("a new version turns a static app into a server and back, deleting what it replaced", async () => {
  const staticApp = createTar([
    { name: "index.html", data: "<p>hi</p>" },
    { name: "app.js", data: "1" },
  ])
  const app = await publish(staticApp)
  const first = files(app.id)
  assert.deepEqual(
    first.map((file) => file.path),
    ["app.js", "index.html"],
  )
  assert.equal(row(app.id).blob_key, null)

  const server = createTar([{ name: "server.js", data: "listen()" }])
  const v2 = await publish(server, { previous: app.id, archive: { server: { command: ["node", "server.js"] } } })
  assert.equal(v2.version, 2)
  assert.deepEqual(v2.server, { command: ["node", "server.js"] })
  assert.deepEqual(files(app.id), [])
  for (const file of first) assert.equal(objects.has(file.blob_key), false, "the static files are deleted")
  const archiveKey = row(app.id).blob_key
  assert.deepEqual(await stored(archiveKey), new Uint8Array(server))

  const v3 = await publish(createTar([{ name: "server/index.mjs", data: "listen()" }]), { previous: app.id })
  assert.deepEqual(v3.server, { command: ["node", "server/index.mjs"] })
  assert.equal(objects.has(archiveKey), false, "the replaced archive is deleted")
  const secondKey = row(app.id).blob_key

  const v4 = await publish(staticApp, { previous: app.id })
  assert.equal(v4.server, undefined)
  assert.deepEqual({ ...row(app.id) }, { blob_key: null, size: 10, server: null, content_type: null })
  assert.deepEqual(
    files(app.id).map((file) => file.path),
    ["app.js", "index.html"],
  )
  assert.equal(objects.has(secondKey), false, "the server's archive is deleted")
})

test("a new version drops the approval of the connections that the earlier one had", async () => {
  const server = createTar([{ name: "server.js", data: "listen()" }])
  const asks = { archive: { server: { command: ["node", "server.js"], connections: { API_URL: "crm" } } } }
  const app = await publish(server, asks)
  assert.deepEqual(app.server.connections, { API_URL: "crm" })
  const approval = () => sql.prepare("SELECT connection_approval FROM drops WHERE id = ?").get(app.id)
  sql
    .prepare("UPDATE drops SET connection_approval = ? WHERE id = ?")
    .run(JSON.stringify({ version: 1, names: ["crm"], by: "admin", byName: "Admin", at: 1 }), app.id)

  const v2 = await publish(server, { previous: app.id, ...asks })
  assert.equal(v2.version, 2)
  assert.equal(approval().connection_approval, null)
})
