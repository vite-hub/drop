import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { createTar } from "nanotar"
import { afterEach, beforeEach, test, vi } from "vite-plus/test"
import { blob } from "@vite-hub/blob"
import { setBlobRuntimeConfig, setBlobRuntimeStorage } from "@vite-hub/blob/runtime/state"
import { H3Event } from "vite-hub/server"
import { migrate, reset, sql, state, who } from "../cost/harness.mjs"
import { uploadApp } from "../../public/upload-app.mjs"

// The harness stores objects in memory; multipart needs a real driver, so the fs one takes the calls.
for (const method of ["get", "put", "head", "delete", "createMultipartUpload", "resumeMultipartUpload"])
  state.blob[method] = (...args) => blob[method](...args)
state.blob.capabilities = { createOnly: true, multipart: true }
const { publishInput } = await import("../../server/utils/publish.ts")
const { default: put } = await import("../../server/api/uploads/[ticket].put.ts")
const { cleanupAppUploads } = await import("../../server/utils/app-upload.ts")
const { readBytes } = await import("../../server/utils/drops.ts")
migrate()
const part = 10 * 1024 * 1024
let dir
beforeEach(async () => {
  reset()
  sql.exec("DELETE FROM app_uploads")
  state.contentOrigin = "https://*-drop.example"
  state.multipart = true
  state.appBytes = 512 * 1024 * 1024
  dir = await mkdtemp(resolve(".multipart-"))
  setBlobRuntimeConfig({ store: { driver: "fs", base: resolve(dir, "store") } })
})
afterEach(async () => {
  vi.unstubAllGlobals()
  setBlobRuntimeConfig(undefined)
  setBlobRuntimeStorage(undefined)
  await rm(dir, { force: true, recursive: true })
})
function event(url, init) {
  const e = new H3Event(new Request(url, init))
  e.context.log = { set() {}, error() {}, warn() {} }
  e.context.params = { ticket: new URL(url).pathname.split("/").pop() }
  return e
}
async function ticket(previous) {
  const { result } = await publishInput(
    who,
    { archive: { multipart: true }, ...(previous && { previous }), note: "Build", lifetime: "temporary" },
    event("https://drop.example/mcp"),
  )
  return result.uploadUrl
}
const send = (url, action, body) => put(event(url + "?action=" + action, { method: "PUT", body }))
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const home = { path: "index.html", size: 2, hashes: [hash("hi")] }
const keys = () =>
  Object.fromEntries(
    sql
      .prepare("SELECT path,blob_key FROM drop_files")
      .all()
      .map((row) => [row.path, row.blob_key]),
  )

test("multipart requires operator opt-in and stays off with account quotas", async () => {
  state.multipart = false
  await assert.rejects(ticket(), { status: 403 })
  state.multipart = true
  const url = await ticket()
  state.quotasEnabled = true
  sql.prepare("UPDATE user SET plan='pro' WHERE id='owner'").run()
  await assert.rejects(ticket(), { status: 403 })
  await assert.rejects(send(url, "manifest", JSON.stringify([home])), { status: 403 })
})

test("a build over the archive cap resumes on disk and only changed files cross the wire on revision", async () => {
  const folder = resolve(dir, "dist")
  await mkdir(folder)
  await writeFile(resolve(folder, "index.html"), "hi")
  await writeFile(resolve(folder, "disk.bin"), Buffer.alloc(3 * part, 9))
  await writeFile(resolve(folder, "old.txt"), "gone")
  const sent = []
  let interrupt = true
  vi.stubGlobal("fetch", async (url, init) => {
    if (url.searchParams.get("action") === "part") {
      if (interrupt && sent.length === 1) throw new Error("offline")
      sent.push(init.body.size)
    }
    return Response.json(await put(event(url, init)))
  })
  const url = await ticket()
  await assert.rejects(uploadApp(folder, url), /offline/)
  assert.deepEqual(keys(), {})
  interrupt = false
  const app = await uploadApp(folder, url)
  assert.deepEqual(sent, [part, part, part, 2, 4])
  const first = keys()
  const [error, disk] = await blob.head(first["disk.bin"])
  assert.ifError(error)
  assert.equal(disk.size, 3 * part)
  await assert.rejects(send(url, "finish"), { status: 409 })
  await writeFile(resolve(folder, "index.html"), "new")
  await rm(resolve(folder, "old.txt"))
  sent.length = 0
  await uploadApp(folder, await ticket(app.id))
  assert.deepEqual(sent, [3])
  assert.equal(keys()["disk.bin"], first["disk.bin"])
  assert.equal(keys()["old.txt"], undefined)
  assert.equal((await blob.head(first["old.txt"]))[1], null)
  await cleanupAppUploads(new Date(Date.now() + 7200000))
  assert.equal((await blob.head(first["disk.bin"]))[1].size, 3 * part)
})

test("bad parts and competing sessions cannot publish or replace the live build", async () => {
  const url = await ticket()
  const manifest = JSON.stringify([home])
  await assert.rejects(send(url, "manifest", JSON.stringify([home, home])), { status: 400 })
  await assert.rejects(send(url, "manifest", JSON.stringify([home, { ...home, path: "../file" }])), { status: 400 })
  state.appBytes = 1
  await assert.rejects(send(url, "manifest", manifest), { status: 413 })
  state.appBytes = 2
  await send(url, "manifest", manifest)
  await assert.rejects(send(await ticket(), "manifest", manifest), { status: 409 })
  await assert.rejects(send(url, "part&index=0&part=0", "no"), { status: 400 })
  await assert.rejects(send(url, "finish"), { status: 409 })
  await send(url, "part&index=0&part=0", "hi")
  const app = await send(url, "finish")
  const original = keys()
  const next = await ticket(app.id)
  await send(next, "manifest", JSON.stringify([{ ...home, hashes: [hash("v2")] }]))
  await send(next, "part&index=0&part=0", "v2")
  sql.prepare("UPDATE drops SET version=version+1 WHERE id=?").run(app.id)
  await assert.rejects(send(next, "finish"), { status: 409 })
  assert.deepEqual(keys(), original)
  await send(next, "abort")
  assert.equal((await blob.head(original["index.html"]))[1].size, 2)
})

test("cleanup aborts an unfinished multipart object and releases the reservation", async () => {
  const url = await ticket()
  const bytes = Buffer.alloc(part)
  await send(
    url,
    "manifest",
    JSON.stringify([home, { path: "disk", size: part + 1, hashes: [hash(bytes), hash("x")] }]),
  )
  await send(url, "part&index=0&part=0", "hi")
  await send(url, "part&index=1&part=0", bytes)
  const row = sql.prepare("SELECT * FROM app_uploads").get()
  const files = JSON.parse(row.files)
  await cleanupAppUploads(new Date(row.expires_at + 1))
  assert.equal((await blob.head(files[0].blobKey))[1], null)
  assert.ok((await blob.resumeMultipartUpload(files[1].blobKey, row.upload_id))[0])
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM app_uploads").get().n, 0)
})

test("a built server goes up in parts as one archive and is kept as it was sent", async () => {
  const archive = createTar([
    { name: "server/index.mjs", data: "listen()" },
    { name: "server/data.bin", data: Buffer.alloc(part, 7) },
  ])
  const file = resolve(dir, "server.tar")
  await writeFile(file, archive)
  vi.stubGlobal("fetch", async (url, init) => Response.json(await put(event(url, init))))
  const { result } = await publishInput(
    who,
    { archive: { multipart: true, server: {} }, note: "Build", lifetime: "temporary" },
    event("https://drop.example/mcp"),
  )
  const folder = resolve(dir, "folder")
  await mkdir(folder)
  await writeFile(resolve(folder, "index.html"), "hi")
  await assert.rejects(uploadApp(folder, result.uploadUrl), /goes up as one \.tar\.gz/, "never a static app instead")
  const app = await uploadApp(file, result.uploadUrl)
  assert.deepEqual(app.server, { command: ["node", "server/index.mjs"] })
  const row = sql.prepare("SELECT blob_key, size FROM drops WHERE id = ?").get(app.id)
  assert.equal(row.size, archive.byteLength)
  assert.deepEqual(keys(), {})
  assert.deepEqual(await readBytes(row.blob_key), new Uint8Array(archive))

  await writeFile(file, createTar([{ name: "index.html", data: "hi" }]))
  await assert.rejects(uploadApp(file, await ticket(app.id)), /static app: run upload-app\.mjs on its folder/)
  assert.deepEqual(await readBytes(row.blob_key), new Uint8Array(archive), "the live archive stays")
})
