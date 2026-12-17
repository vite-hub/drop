import { HTTPError } from "vite-hub/server"
import { createTarDecoder } from "modern-tar"
import { MIB, SERVER_APP_UNPACKED } from "#shared/quotas"
import type { AppServer } from "#shared/types"
import { checkAppSize, quotaConfig } from "./quotas"

/** The largest tar of an app: its files, their headers and padding, and the end blocks. */
const tarBytes = (files: number, bytes: number) => bytes + files * 4096 + MIB

/** The most one upload may carry. A server app's .tar.gz stays under it too, whatever it unpacks to. */
export function maxArchiveBytes() {
  const { app } = quotaConfig()
  return tarBytes(app.files, app.bytes)
}

const tooLarge = (limit: number) =>
  new HTTPError({
    status: 413,
    statusText: `The archive unpacks to more than ${Math.round(limit / MIB)} MiB, larger than any app.`,
  })

const outside = (entry: string) =>
  new HTTPError({
    status: 400,
    statusText: `The archive holds ${entry}, which points outside its folder. Pack it with relative paths: tar -czf - -C <folder> .`,
  })

const JUNK = /(^|\/)(\._[^/]*|\.DS_Store)$/

const climbs = (path: string) => path.startsWith("/") || path.split("/").includes("..")

function linkStaysInside(path: string, target: string) {
  if (target.startsWith("/")) return false
  let depth = path.split("/").length - 1
  let down = false
  for (const segment of target.split("/")) {
    if (segment === "..") {
      if (down || --depth < 0) return false
    } else if (segment !== "." && segment !== "") down = true
  }
  return true
}

async function scan(upload: Uint8Array, server: boolean) {
  const gzip = upload[0] === 0x1f && upload[1] === 0x8b
  const { app } = quotaConfig()
  const limit = tarBytes(app.files, app.bytes * (server ? SERVER_APP_UNPACKED : 1))
  if (!gzip && upload.byteLength > limit) throw tooLarge(limit)
  let read = 0
  // SAFETY: Drop's bytes come from request bodies and blob reads, which are ArrayBuffer-backed, never shared memory.
  const raw = new Blob([upload as Uint8Array<ArrayBuffer>]).stream()
  const reader = (gzip ? raw.pipeThrough(new DecompressionStream("gzip")) : raw)
    .pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          read += chunk.byteLength
          if (read > limit) throw tooLarge(limit)
          controller.enqueue(chunk)
        },
      }),
    )
    .pipeThrough(createTarDecoder({ strict: true }))
    .getReader()
  const files = new Map<string, Uint8Array>()
  const paths = new Set<string>()
  const folders = new Set<string>()
  const links = new Set<string>()
  let bytes = 0
  try {
    for (;;) {
      const { done, value: entry } = await reader.read()
      if (done) break
      const { name, type, size, linkname = "" } = entry.header
      if (climbs(name)) throw outside(name)
      const path = name
        .split("/")
        .filter((part) => part && part !== ".")
        .join("/")
      if (!path || JUNK.test(path) || (type !== "file" && type !== "symlink" && type !== "link")) {
        await entry.body.cancel()
        continue
      }
      if (type === "symlink" ? !linkStaysInside(path, linkname) : type === "link" && climbs(linkname))
        throw outside(`${path} -> ${linkname}`)
      const above = path
        .split("/")
        .slice(0, -1)
        .map((_, depth, parts) => parts.slice(0, depth + 1).join("/"))
      if (above.some((folder) => links.has(folder)) || (type === "symlink" && folders.has(path))) throw outside(path)
      for (const folder of above) folders.add(folder)
      if (type === "symlink") links.add(path)
      paths.add(path)
      bytes += size
      checkAppSize(paths.size, bytes, server)
      if (!server && type === "file") files.set(path, new Uint8Array(await new Response(entry.body).arrayBuffer()))
      else await entry.body.cancel()
    }
  } catch (error) {
    await reader.cancel().catch(() => {})
    if (HTTPError.isError(error)) throw error
    throw new HTTPError({
      status: 400,
      statusText: gzip
        ? "The archive isn't a valid .tar.gz. Make it with tar -czf."
        : "The archive isn't a valid tar file.",
    })
  }
  if (!paths.size)
    throw new HTTPError({
      status: 400,
      statusText: "The archive holds no files. Pack the built folder's contents: tar -czf - -C dist .",
    })
  return { files, paths, bytes, contentType: gzip ? "application/gzip" : "application/x-tar" }
}

export interface ServerArchive {
  server: AppServer
  files: number
  bytes: number
  contentType: string
}

type Scan = Awaited<ReturnType<typeof scan>>

function topFolder(paths: Set<string>) {
  const first = paths.values().next().value!.split("/")[0]!
  return [...paths].every((path) => path.startsWith(`${first}/`)) ? `${first}/` : ""
}

function staticRoot(paths: Set<string>) {
  const top = topFolder(paths)
  return paths.has("index.html") ? "" : top && paths.has(`${top}index.html`) ? top : undefined
}

function serverArchive({ paths, bytes, contentType }: Scan, server?: Partial<AppServer>): ServerArchive {
  const entry = ["server/index.mjs", `${topFolder(paths)}server/index.mjs`].find((path) => paths.has(path))
  const command = server?.command ?? (entry ? ["node", entry] : undefined)
  if (!command)
    throw new HTTPError({
      status: 400,
      statusText: server
        ? 'The archive has no server/index.mjs, so pass archive.server.command, the command that starts your server, such as ["node", "server.js"].'
        : 'The archive has neither an index.html nor a server/index.mjs at its top, so pack a static build with its index.html at the top, or pass archive.server.command, the command that starts your server, such as ["node", "server.js"].',
    })
  const env = server?.env && Object.keys(server.env).length ? { env: server.env } : {}
  const connections =
    server?.connections && Object.keys(server.connections).length ? { connections: server.connections } : {}
  return { server: { command, ...env, ...connections }, files: paths.size, bytes, contentType }
}

export async function readAppArchive(
  upload: Uint8Array,
  server?: Partial<AppServer>,
): Promise<{ files: Record<string, Uint8Array> } | ServerArchive> {
  const scanned = await scan(upload, Boolean(server))
  const root = server ? undefined : staticRoot(scanned.paths)
  if (root === undefined) return serverArchive(scanned, server)
  return { files: Object.fromEntries([...scanned.files].map(([path, data]) => [path.slice(root.length), data])) }
}

export async function readServerArchive(upload: Uint8Array, server?: Partial<AppServer>): Promise<ServerArchive> {
  const scanned = await scan(upload, true)
  if (!server && staticRoot(scanned.paths) !== undefined)
    throw new HTTPError({
      status: 400,
      statusText: "This archive is a static app: run upload-app.mjs on its folder instead.",
    })
  return serverArchive(scanned, server)
}
