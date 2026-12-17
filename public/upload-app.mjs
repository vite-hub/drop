import { createHash } from "node:crypto"
import { openAsBlob } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import { join, relative, sep } from "node:path"

const partSize = 10 * 1024 * 1024

async function hashes(file) {
  const parts = []
  for (let offset = 0; offset < Math.max(file.size, 1); offset += partSize) {
    const bytes = await file.slice(offset, offset + partSize).bytes()
    parts.push(createHash("sha256").update(bytes).digest("hex"))
  }
  return parts
}

export async function uploadApp(folder, uploadUrl) {
  async function send(action, body, query = {}) {
    const url = new URL(uploadUrl)
    url.search = new URLSearchParams({ action, ...query })
    const response = await fetch(url, { method: "PUT", body, redirect: "error" })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error ?? `Upload failed (HTTP ${response.status})`)
    return result
  }

  if (folder === "--abort") return send("abort")
  let open, manifest
  if ((await stat(folder)).isFile()) {
    const archive = await openAsBlob(folder)
    open = async () => archive
    manifest = { archive: { size: archive.size, hashes: await hashes(archive) } }
  } else {
    const files = (await readdir(folder, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name !== ".DS_Store")
      .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join("/"))
      .sort()
    open = (index) => openAsBlob(join(folder, files[index]))
    manifest = []
    for (const [index, path] of files.entries()) {
      const file = await open(index)
      manifest.push({ path, size: file.size, hashes: await hashes(file) })
    }
  }
  let next = await send("manifest", JSON.stringify(manifest))
  while (!next.ready) {
    const { index, part } = next
    const file = await open(index)
    next = await send("part", file.slice(part * partSize, (part + 1) * partSize), { index, part })
  }
  return send("finish")
}

if (import.meta.main) {
  const [, , folder, uploadUrl] = process.argv
  if (!folder || !uploadUrl) throw new Error("Usage: node upload-app.mjs <folder|archive.tar.gz|--abort> <uploadUrl>")
  console.log(JSON.stringify(await uploadApp(folder, uploadUrl)))
}
