import assert from "node:assert/strict"
import { gzipSync } from "node:zlib"
import { packTar } from "modern-tar"
import { createTar, createTarGzip } from "nanotar"
import { test } from "vite-plus/test"
import { state } from "../cost/harness.mjs"
const { maxArchiveBytes, readAppArchive, readServerArchive } = await import("../../server/utils/app-archive.ts")

const text = (bytes) => new TextDecoder().decode(bytes)
const unpackApp = async (archive) => (await readAppArchive(archive)).files
const file = (name, body = "x") => ({ header: { name, size: new TextEncoder().encode(body).byteLength }, body })
const symlink = (name, linkname) => ({ header: { name, type: "symlink", linkname, size: 0 } })

test("an archive unpacks to its regular files, from gzip or plain tar", async () => {
  const entries = [
    { name: "./index.html", data: "<p>hi</p>" },
    { name: "./assets/" },
    { name: "./assets/logo.png", data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) },
    { name: "./.DS_Store", data: "junk" },
    { name: "./assets/._logo.png", data: "junk" },
    { name: "./empty.txt", data: new Uint8Array(0) },
  ]
  for (const archive of [await createTarGzip(entries), createTar(entries)]) {
    const files = await unpackApp(archive)
    assert.deepEqual(Object.keys(files).sort(), ["assets/logo.png", "empty.txt", "index.html"])
    assert.equal(text(files["index.html"]), "<p>hi</p>")
    assert.deepEqual([...files["assets/logo.png"]], [0x89, 0x50, 0x4e, 0x47])
    assert.equal(files["empty.txt"].byteLength, 0)
  }
})

test("a lone top folder with the index.html comes off; without an index.html or a server it says what to send", async () => {
  const wrapped = await unpackApp(
    createTar([
      { name: "dist/index.html", data: "a" },
      { name: "dist/app.js", data: "b" },
    ]),
  )
  assert.deepEqual(Object.keys(wrapped).sort(), ["app.js", "index.html"])
  await assert.rejects(
    readAppArchive(createTar([{ name: "docs/guide.html", data: "a" }])),
    (error) =>
      error.status === 400 &&
      /neither an index\.html nor a server\/index\.mjs.*archive\.server\.command/.test(error.message),
  )
})

test("a Nitro build runs its server/index.mjs, at the top or under one folder such as .output", async () => {
  const nitro = [
    { name: "server/index.mjs", data: "listen()" },
    { name: "server/chunks/app.mjs", data: "1" },
    { name: "public/index.html", data: "<p>hi</p>" },
    { name: "nitro.json", data: "{}" },
  ]
  const top = await readAppArchive(await createTarGzip(nitro))
  assert.deepEqual(top, {
    server: { command: ["node", "server/index.mjs"] },
    files: 4,
    bytes: 20,
    contentType: "application/gzip",
  })
  const output = await readAppArchive(createTar(nitro.map((entry) => ({ ...entry, name: `.output/${entry.name}` }))))
  assert.deepEqual(output.server, { command: ["node", ".output/server/index.mjs"] })
  assert.equal(output.contentType, "application/x-tar")
})

test("any other server passes its command and public env; a server without one says what to send", async () => {
  const archive = createTar([
    { name: "server.js", data: "listen(process.env.PORT)" },
    { name: "package.json", data: "{}" },
  ])
  const read = await readAppArchive(archive, { command: ["node", "server.js"], env: { MODE: "demo" } })
  assert.deepEqual(read.server, { command: ["node", "server.js"], env: { MODE: "demo" } })
  assert.deepEqual((await readAppArchive(archive, { command: ["node", "server.js"], env: {} })).server, {
    command: ["node", "server.js"],
  })
  await assert.rejects(readAppArchive(archive, {}), /has no server\/index\.mjs, so pass archive\.server\.command/)
  const withIndex = createTar([
    { name: "index.html", data: "a" },
    { name: "server/index.mjs", data: "b" },
  ])
  assert.deepEqual((await readAppArchive(withIndex, {})).server, { command: ["node", "server/index.mjs"] })
  assert.ok("files" in (await readAppArchive(withIndex)), "a root index.html with no server stays a static app")
  await assert.rejects(readServerArchive(withIndex), /static app: run upload-app\.mjs on its folder/)
})

test("symlinks inside the archive are kept; names and links that leave it are refused", async () => {
  const kept = await packTar([
    file("server/index.mjs"),
    symlink("node_modules/.bin/x", "../x/cli.js"),
    file("node_modules/x/cli.js"),
  ])
  assert.equal((await readAppArchive(kept)).files, 3, "the link counts as an entry")
  for (const entries of [
    [file("index.html"), file("../../etc/passwd")],
    [file("index.html"), file("/abs.html")],
    [file("server/index.mjs"), symlink("server/up", "../../etc")],
    [file("server/index.mjs"), symlink("server/root", "/etc/passwd")],
    [file("server/index.mjs"), { header: { name: "server/hard", type: "link", linkname: "../outside", size: 0 } }],
    [file("server/index.mjs"), symlink("d/a", ".."), symlink("d/a/b", ".."), file("d/a/b/evil")],
    [file("server/index.mjs"), file("d/a/b"), symlink("d/a", "..")],
    [file("server/index.mjs"), symlink("d/a", ".."), symlink("up", "d/a/..")],
  ])
    await assert.rejects(
      readAppArchive(await packTar(entries)),
      (error) => error.status === 400 && /points outside its folder/.test(error.message),
    )
})

test("limits count the unpacked files and bytes, and unpacking stops past the largest app", async () => {
  state.appFiles = 2
  try {
    await assert.rejects(
      readAppArchive(createTar(["server/index.mjs", "a", "b"].map((name) => ({ name, data: "x" })))),
      (error) => error.status === 413 && /at most 2 files/.test(error.message),
    )
  } finally {
    state.appFiles = undefined
  }
  state.appBytes = 1024 * 1024
  try {
    const big = gzipSync(createTar([{ name: "server/index.mjs", data: new Uint8Array(1024 * 1024 + 1) }]))
    assert.ok(big.byteLength < 10_000, "the archive itself is small")
    await assert.rejects(readAppArchive(big), (error) => error.status === 413 && /at most 1 MiB/.test(error.message))
  } finally {
    state.appBytes = undefined
  }
  state.appBytes = 1024 * 1024
  try {
    const entry = (size) => [{ name: "server/index.mjs", data: new Uint8Array(size) }]
    // Drop keeps a server app as its archive, so the build may unpack to four times an app's size.
    const build = await readAppArchive(gzipSync(createTar(entry(4 * 1024 * 1024))), {})
    assert.equal(build.bytes, 4 * 1024 * 1024)
    await assert.rejects(
      readServerArchive(gzipSync(createTar(entry(4 * 1024 * 1024 + 1))), {}),
      (error) => error.status === 413 && /with a server can unpack to at most 4 MiB/.test(error.message),
    )
    const padded = gzipSync(new Uint8Array(4 * 1024 * 1024 + maxArchiveBytes()))
    await assert.rejects(
      readAppArchive(padded, {}),
      (error) => error.status === 413 && /unpacks to more/.test(error.message),
    )
  } finally {
    state.appBytes = undefined
  }
  const bomb = gzipSync(new Uint8Array(maxArchiveBytes() + 1))
  assert.ok(bomb.byteLength < 100_000, "the bomb itself is small")
  await assert.rejects(unpackApp(bomb), (error) => error.status === 413 && /larger than any app/.test(error.message))
  await assert.rejects(unpackApp(new Uint8Array([0x1f, 0x8b, 1, 2, 3])), /isn't a valid \.tar\.gz/)
  await assert.rejects(unpackApp(createTar([{ name: "dir/" }])), /holds no files/)
})

test("a bundle's minified code doesn't read as bare imports; a real one still warns", async () => {
  const { appLinkIssues } = await import("../../shared/project-bundle.ts")
  const files = {
    "index.html": '<script type="module" src="/assets/index.js"></script>',
    "assets/index.js":
      'import{a as b}from"./vue.js";const c={"v-popper__popper--show-from":n.showFrom,"x":1};import("preact");import x from "node:fs";const e={fix:"Serve the page from `localhost`, and import `plugins` only when needed."};import(`lit`)',
    "assets/vue.js": "export const a = 1",
  }
  assert.deepEqual(appLinkIssues(files, Object.keys(files)), [
    'assets/index.js imports "preact", a bare module name that browsers can\'t load. Import it from a CDN URL (https://esm.sh/preact) or add an import map.',
    'assets/index.js imports "lit", a bare module name that browsers can\'t load. Import it from a CDN URL (https://esm.sh/lit) or add an import map.',
  ])
})

test("a script of a data type, such as a lesson in Markdown, isn't checked for links", async () => {
  const { appLinkIssues } = await import("../../shared/project-bundle.ts")
  const files = {
    "index.html": [
      '<script id="lesson" TYPE \n = "text/markdown">',
      '```html [index.html]\n<script type="module" src="./src/main.js"><\\/script>\n```',
      'import { format } from "./messages.js"',
      "</script>",
      '<script type="module">import "./missing.js"</script>',
      '<script data-type="text/markdown" src="attribute.js"></script>',
      '<script title="type=application/json" type="text/jscript" src = legacy.js></script>',
      '<script type="text&#47;javascript1.5" src="entity.js"></script>',
      '<script type="" src="empty.js"></script>',
    ].join("\n"),
  }
  assert.deepEqual(appLinkIssues(files, Object.keys(files)), [
    'index.html loads a module "./missing.js", but missing.js isn\'t in the app.',
    'index.html loads script "attribute.js", but attribute.js isn\'t in the app.',
    'index.html loads script "legacy.js", but legacy.js isn\'t in the app.',
    'index.html loads script "entity.js", but entity.js isn\'t in the app.',
    'index.html loads script "empty.js", but empty.js isn\'t in the app.',
  ])
})

test("upload link checks resolve short page URLs against the file index", async () => {
  const { appLinkIssues, pageAt } = await import("../../shared/project-bundle.ts")
  const pages = new Set(["index.html", "guide/index.html", "guide.html", "next.html"])
  assert.equal(pageAt(pages, "/"), "index.html")
  assert.equal(pageAt(pages, "/guide"), "guide/index.html")
  assert.equal(pageAt(pages, "/next"), "next.html")
  assert.equal(pageAt(pages, "/missing"), null)

  const home = '<a href="/"></a><a href="/guide/"></a><a href="/next"></a><a href="/missing"></a>'
  assert.deepEqual(appLinkIssues({ "index.html": home }, [...pages]), [
    'index.html links to "/missing", but missing isn\'t in the app.',
  ])
})
