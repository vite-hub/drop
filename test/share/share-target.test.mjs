import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { H3Event } from "vite-hub/server"
import { beforeEach, test } from "vite-plus/test"
import { migrate, reset, sql, state, who } from "../cost/harness.mjs"

const { default: shareHandler } = await import("../../server/routes/share.post.ts")
const { MAX_FILE_BYTES, MAX_LARGE_FILE_BYTES } = await import("../../shared/quotas.ts")
const documentLimit = 5 * 1024 * 1024

migrate()
beforeEach(() => {
  reset()
  state.who = { ...who }
})

const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),
  (char) => char.charCodeAt(0),
)

async function share(fields, headers = {}) {
  const form = new FormData()
  for (const [name, value] of fields) form.append(name, value)
  // A Blob body, as Node's FormData stream throws once the route cancels it.
  const encoded = new Response(form)
  const event = new H3Event(
    new Request("https://drop.example/share", {
      method: "POST",
      body: await encoded.blob(),
      headers: { "content-type": encoded.headers.get("content-type"), ...headers },
    }),
  )
  event.context.log = { set() {}, error() {}, warn() {} }
  try {
    const response = await shareHandler(event)
    return { status: response.status, location: response.headers.get("location") }
  } catch (error) {
    return { status: error.status, message: error.message }
  }
}

const rows = () => sql.prepare("SELECT * FROM drops ORDER BY created_at, kind").all()
const folderRow = () => rows().find((row) => row.kind === "folder")

test("shared files become private drops of their kind in the Shared from phone folder", async () => {
  const shared = await share([
    ["files", new File([PNG], "photo.png", { type: "image/png" })],
    ["files", new File(["%PDF-1.4\n"], "ticket.pdf", { type: "application/pdf" })],
    ["files", new File(["# Notes"], "notes.md", { type: "text/markdown" })],
  ])
  assert.equal(shared.status, 303, shared.message)
  const folder = folderRow()
  assert.equal(folder.title, "Shared from phone")
  assert.equal(folder.share, "private")
  assert.equal(folder.owner_id, who.userId)
  assert.equal(shared.location, `https://drop.example/d/${folder.id}/${folder.slug}`)
  const items = rows().filter((row) => row.kind !== "folder")
  assert.deepEqual(items.map((row) => row.kind).sort(), ["file", "image", "markdown"])
  for (const item of items) {
    assert.equal(item.parent_id, folder.id)
    assert.equal(item.owner_id, who.userId)
    assert.equal(item.share, "private")
  }
})

test("team defaults do not expose phone shares", async () => {
  state.mode = "team"
  await share([
    ["files", new File([PNG], "photo.png", { type: "image/png" })],
    ["text", "private notes"],
  ])
  await share([["url", "https://example.com/"]])
  assert.deepEqual(
    rows()
      .map((row) => row.kind)
      .sort(),
    ["folder", "image", "link", "markdown"],
  )
  for (const row of rows()) assert.equal(row.share, "private")
})

test("new shares do not inherit access from a previously shared folder", async () => {
  await share([["text", "first"]])
  const original = folderRow()
  sql.prepare("UPDATE drops SET share = 'public' WHERE id = ?").run(original.id)
  const shared = await share([["text", "second"]])
  assert.equal(shared.status, 303, shared.message)
  const replacement = rows().find((row) => row.kind === "folder" && row.id !== original.id)
  assert.equal(replacement?.share, "private")
  assert.equal(rows().filter((row) => row.parent_id === replacement.id).length, 1)
})

test("one shared file opens its own page, and the next share reuses the folder", async () => {
  const first = await share([["files", new File([PNG], "photo.png", { type: "image/png" })]])
  const image = rows().find((row) => row.kind === "image")
  assert.equal(first.location, `https://drop.example/d/${image.id}/${image.slug}`)
  await share([["files", new File([PNG], "second.png", { type: "image/png" })]])
  assert.equal(rows().filter((row) => row.kind === "folder").length, 1)
  assert.equal(rows().filter((row) => row.parent_id === folderRow().id).length, 2)
})

test("shared text becomes a Markdown doc", async () => {
  const shared = await share([
    ["title", "Shopping list"],
    ["text", "Milk and https://example.com/eggs"],
  ])
  const doc = rows().find((row) => row.kind === "markdown")
  assert.equal(doc.title, "Shopping list")
  assert.equal(doc.parent_id, folderRow().id)
  assert.equal(shared.location, `https://drop.example/d/${doc.id}/${doc.slug}`)
})

test("a single shared URL becomes a link drop, whichever field Android puts it in", async () => {
  await share([
    ["title", "Example"],
    ["text", "https://example.com/a"],
  ])
  await share([["url", "https://example.com/b"]])
  const links = rows().filter((row) => row.kind === "link")
  assert.deepEqual(links.map((row) => row.site_url).sort(), ["https://example.com/a", "https://example.com/b"])
  assert.equal(links.find((row) => row.site_url.endsWith("/a")).title, "Example")
})

test("a signed-out share saves nothing and goes to sign-in, which says so", async () => {
  state.who = null
  const shared = await share([["files", new File([PNG], "photo.png", { type: "image/png" })]])
  assert.equal(shared.status, 303)
  assert.equal(shared.location, "/signin?redirect=%2Fdrops&share=unsaved")
  assert.equal(rows().length, 0)
})

test("a named empty file rejects the entire share before saving", async () => {
  const shared = await share([
    ["files", new File([PNG], "photo.png", { type: "image/png" })],
    ["files", new File([], "empty.txt")],
  ])
  assert.equal(shared.status, 400)
  assert.equal(rows().length, 0)
})

test("a URL over the link limit after normalization is saved as Markdown alongside files", async () => {
  const url = `https://example.com/${"é".repeat(400)}`
  const shared = await share([
    ["files", new File([PNG], "photo.png", { type: "image/png" })],
    ["url", url],
  ])
  assert.equal(shared.status, 303, shared.message)
  const doc = rows().find((row) => row.kind === "markdown")
  assert.equal(await state.objects.get(doc.blob_key).body.text(), url)
  assert.ok(rows().some((row) => row.kind === "image"))
})

test("a file over the size limit is refused and nothing from that share is saved", async () => {
  const shared = await share([
    ["files", new File([PNG], "photo.png", { type: "image/png" })],
    ["files", new File([new Uint8Array(MAX_LARGE_FILE_BYTES + 1)], "video.mp4", { type: "video/mp4" })],
  ])
  assert.equal(shared.status, 413)
  assert.match(shared.message, /25 MiB/)
  assert.equal(rows().length, 0)
})

const MAX_SHARED_BYTES = 40 * 1024 * 1024
const video = (size) => ["files", new File([new Uint8Array(size)], "video.mp4", { type: "video/mp4" })]

test("Pro accounts and admins share files up to 25 MiB, and Free accounts up to 4 MiB", async () => {
  state.quotasEnabled = true
  sql.prepare("UPDATE user SET plan = 'free' WHERE id = ?").run(who.userId)
  const free = await share([video(MAX_FILE_BYTES + 1)])
  assert.equal(free.status, 413)
  assert.match(free.message, /4 MiB/)
  assert.equal(rows().length, 0)

  state.who = { ...who, role: "admin" }
  assert.equal((await share([video(MAX_FILE_BYTES + 1)])).status, 303)

  state.who = { ...who }
  sql.prepare("UPDATE user SET plan = 'pro' WHERE id = ?").run(who.userId)
  assert.equal((await share([video(MAX_LARGE_FILE_BYTES)])).status, 303)
  assert.deepEqual(
    rows()
      .filter((row) => row.kind === "file")
      .map((row) => row.size)
      .sort((a, b) => a - b),
    [MAX_FILE_BYTES + 1, MAX_LARGE_FILE_BYTES],
  )
})

test("Free accounts can share a 5 MiB document", async () => {
  sql.prepare("UPDATE user SET plan = 'free' WHERE id = ?").run(who.userId)
  const html = "<!doctype html><!--".padEnd(documentLimit - 3) + "-->"
  const shared = await share([["files", new File([html], "review.html")]])
  assert.equal(shared.status, 303, shared.message)
  assert.equal(rows().find((row) => row.kind === "html")?.size, documentLimit)
})

test("documents are limited to 5 MiB, boards to 4 MiB and shares to 40 MiB", async () => {
  const text = await share([["files", new File([new Uint8Array(documentLimit + 1)], "notes.md")]])
  assert.equal(text.status, 413)
  assert.match(text.message, /5 MiB/)
  const board = await share([["files", new File([new Uint8Array(MAX_FILE_BYTES + 1)], "board.excalidraw")]])
  assert.equal(board.status, 413)
  assert.match(board.message, /4 MiB/)
  const cut = await share([["files", new File([new Uint8Array(documentLimit + 1)], `${"a".repeat(197)}.md.bak`)]])
  assert.equal(cut.status, 413, "a name cut to .md is a document")
  const both = await share([video(MAX_LARGE_FILE_BYTES), video(MAX_LARGE_FILE_BYTES)])
  assert.equal(both.status, 413)
  assert.match(both.message, /Share 40 MiB at most/)
  const byOne = await share([video(MAX_SHARED_BYTES / 2), video(MAX_SHARED_BYTES / 2 + 1)])
  assert.equal(byOne.status, 413, "form overhead isn't room for more file")
  assert.equal(rows().length, 0)
})

test("another site can't post a share with the visitor's session", async () => {
  const shared = await share([["text", "hello"]], { "sec-fetch-site": "cross-site" })
  assert.equal(shared.status, 403)
  assert.equal(rows().length, 0)
})

test("the web app manifest makes Drop installable and declares the share target", () => {
  const manifest = JSON.parse(readFileSync(new URL("../../public/manifest.webmanifest", import.meta.url), "utf8"))
  assert.equal(manifest.display, "standalone")
  assert.ok(manifest.name && manifest.short_name && manifest.start_url)
  for (const icon of manifest.icons) readFileSync(new URL(`../../public${icon.src}`, import.meta.url))
  assert.ok(manifest.icons.some((icon) => icon.sizes === "192x192"))
  assert.ok(manifest.icons.some((icon) => icon.sizes === "512x512" && !icon.purpose))
  assert.ok(manifest.icons.some((icon) => icon.purpose === "maskable"))
  assert.deepEqual(manifest.share_target, {
    action: "/share",
    method: "POST",
    enctype: "multipart/form-data",
    params: { title: "title", text: "text", url: "url", files: [{ name: "files", accept: ["*/*"] }] },
  })
  const config = readFileSync(new URL("../../nuxt.config.ts", import.meta.url), "utf8")
  assert.match(config, /rel: "manifest", href: "\/manifest\.webmanifest"/)
})
