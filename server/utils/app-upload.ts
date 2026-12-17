import { and, eq, lt, lte } from "drizzle-orm"
import * as v from "valibot"
import { assertBodySize, type H3Event, HTTPError } from "vite-hub/server"
import { blob } from "vite-hub/blob"
import { db } from "vite-hub/database"
import { hex, sha256 } from "#shared/utils/bytes"
import { contentTypeOf } from "#shared/project-bundle"
import { MIB } from "#shared/quotas"
import { appUploads, dropFiles, type UploadFile } from "../databases/default/index"
import { cleanPath, deleteBlobKeys, findDrop, permissions, requireBase, storageFailure } from "./drops"
import { perDropOrigins } from "./content-origin"
import { maxArchiveBytes } from "./app-archive"
import { background } from "./logs"
import { checkAppSize, quotaConfig } from "./quotas"
import type { readUpload } from "./uploads"

type Ticket = NonNullable<Awaited<ReturnType<typeof readUpload>>>
type Session = typeof appUploads.$inferSelect
export type StagedApp = Pick<Session, "id" | "files" | "busyUntil">
const PART = 10 * MIB
const ARCHIVE = ""
const Upload = v.object({
  size: v.pipe(v.number(), v.safeInteger(), v.minValue(0)),
  hashes: v.array(v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/))),
})
const Manifest = v.union([v.array(v.object({ path: v.string(), ...Upload.entries })), v.object({ archive: Upload })])

const conflict = (message: string) => new HTTPError({ status: 409, message })
const invalid = (message: string) => new HTTPError({ status: 400, message })

export function requireMultipart(event: H3Event) {
  const config = quotaConfig()
  if (!config.multipart || !perDropOrigins(event))
    throw new HTTPError({
      status: 403,
      message: "Multipart apps require DROP_APP_MULTIPART=true, quotas off and a wildcard content origin.",
    })
  if (!blob.capabilities.multipart)
    throw new HTTPError({ status: 400, message: "This blob store does not support multipart uploads." })
}

async function start(event: H3Event, ticket: Ticket) {
  assertBodySize(event, MIB)
  const input = v.safeParse(Manifest, await event.req.json().catch(() => null))
  if (!input.success)
    throw invalid("Send an array of app paths, sizes and SHA-256 part hashes, or { archive: { size, hashes } }.")
  const archive = !Array.isArray(input.output)
  const files = Array.isArray(input.output) ? input.output : [{ path: ARCHIVE, ...input.output.archive }]
  if (!archive && ticket.input.archive?.server)
    throw invalid("An app with a server goes up as one .tar.gz: pack its folder and run upload-app.mjs on that file.")
  if (archive && files[0]!.size > maxArchiveBytes())
    throw new HTTPError({ status: 413, message: "The archive is larger than any app." })
  if (!archive)
    checkAppSize(
      files.length,
      files.reduce((total, file) => total + file.size, 0),
    )
  const paths = new Set<string>()
  for (const { path, size, hashes } of files) {
    if (
      (!archive && path !== cleanPath(path)) ||
      paths.has(path) ||
      hashes.length !== Math.max(1, Math.ceil(size / PART))
    )
      throw invalid("Each file needs a unique relative path and one hash per part.")
    paths.add(path)
  }
  if (!archive && !paths.has("index.html")) throw invalid("An app needs an index.html.")
  const previous = ticket.input.previous
  const old = new Map<string, string>()
  if (previous) {
    const row = await findDrop(previous, event)
    if (!row || row.kind !== "app" || !permissions(row, ticket.who).edit)
      throw new HTTPError({ status: 403, message: "You cannot update this app." })
    requireBase(row, ticket.input.base)
    for (const file of await db.select().from(dropFiles).where(eq(dropFiles.dropId, row.id)))
      old.set(file.path, file.blobKey)
  }
  const encoder = new TextEncoder()
  const plan = await Promise.all(
    files.map(async (file, i) => {
      const fingerprint = hex(await sha256(encoder.encode(file.hashes.join(""))))
      const key = old.get(file.path)
      const reused =
        key !== undefined && /^apps\/[^/]+\/\d+\/[a-f0-9]{64}$/.test(key) && key.endsWith("/" + fingerprint)
      return { ...file, blobKey: reused ? key : `apps/${ticket.id}/${i}/${fingerprint}`, reused }
    }),
  )
  await db
    .insert(appUploads)
    .values({
      id: ticket.id,
      userId: ticket.who.userId,
      expiresAt: ticket.expiresAt,
      files: plan,
      parts: [],
    })
    .onConflictDoNothing()
  const [session] = await db.select().from(appUploads).where(eq(appUploads.id, ticket.id))
  if (!session?.userId)
    throw conflict("This ticket was used or another app upload is active. Finish or cancel it first.")
  if (JSON.stringify(session.files) !== JSON.stringify(plan))
    throw conflict("The build changed. Cancel and request another upload.")
  return nextPart(session) ?? { ready: true }
}

export const stagedArchive = (app: StagedApp) => app.files.find((file) => file.path === ARCHIVE)

function nextPart(session: Session) {
  const index = session.files.findIndex((file, i) => i >= session.cursor && !file.reused)
  return index < 0 ? null : { index, part: session.parts.length, partSize: PART }
}

async function discard(session: Session) {
  if (session.uploadId) {
    const [error, upload] = await blob.resumeMultipartUpload(session.files[session.cursor]!.blobKey, session.uploadId)
    const [failure] = upload ? await upload.abort() : [error]
    if (failure) background.error({ action: "app-upload-abort", error: failure.message })
  }
  await deleteBlobKeys(session.files.filter((file) => !file.reused).map((file) => file.blobKey))
}

export async function cleanupAppUploads(at: Date) {
  const now = at.getTime()
  const sessions = await db
    .select()
    .from(appUploads)
    .where(and(lt(appUploads.expiresAt, now), lt(appUploads.busyUntil, now)))
    .limit(25)
  for (const session of sessions) {
    await discard(session)
    await db.delete(appUploads).where(eq(appUploads.id, session.id))
  }
  return { removed: sessions.length }
}

export function uploadLock(session: StagedApp) {
  return and(eq(appUploads.id, session.id), eq(appUploads.busyUntil, session.busyUntil))
}

export function consumeUpload(session: StagedApp) {
  return db
    .update(appUploads)
    .set({ userId: null, files: [], parts: [], uploadId: null, busyUntil: 0 })
    .where(uploadLock(session))
}

async function storePart(session: Session, file: UploadFile, bytes: Uint8Array) {
  const options = { contentType: contentTypeOf(file.path) }
  if (file.size <= PART) {
    const [error] = await blob.put(file.blobKey, bytes, options)
    if (error) throw storageFailure(error)
    return
  }
  const [error, upload] = session.uploadId
    ? await blob.resumeMultipartUpload(file.blobKey, session.uploadId)
    : await blob.createMultipartUpload(file.blobKey, options)
  if (error) throw storageFailure(error)
  if (!session.uploadId) {
    session.uploadId = upload.uploadId
    await db.update(appUploads).set({ uploadId: upload.uploadId, cursor: session.cursor }).where(uploadLock(session))
  }
  const [failure, part] = await upload.uploadPart(session.parts.length + 1, bytes)
  if (failure) throw storageFailure(failure)
  session.parts.push(part)
  if (session.parts.length === file.hashes.length) {
    const [failed, object] = await upload.complete(session.parts)
    if (failed || object.size !== file.size) throw storageFailure(failed)
    session.parts = []
    session.uploadId = null
  }
}

export async function multipartRequest<T>(event: H3Event, ticket: Ticket, publish: (app: StagedApp) => Promise<T>) {
  requireMultipart(event)
  const params = event.url.searchParams
  const action = params.get("action")
  if (action === "manifest") return start(event, ticket)
  const now = Date.now()
  const [session] = await db
    .update(appUploads)
    .set({ busyUntil: now + 5 * 60_000 })
    .where(and(eq(appUploads.id, ticket.id), eq(appUploads.userId, ticket.who.userId), lte(appUploads.busyUntil, now)))
    .returning()
  if (!session) throw conflict("No active upload or another part is being saved.")
  try {
    if (action === "abort") {
      await discard(session)
      await consumeUpload(session)
      return { aborted: true }
    }
    const next = nextPart(session)
    if (action === "finish") {
      if (next) throw conflict("Upload every file before publishing.")
      return await publish(session)
    }
    if (
      action !== "part" ||
      !next ||
      params.get("index") !== String(next.index) ||
      params.get("part") !== String(next.part)
    )
      throw conflict("Send the manifest again to resume at the next part.")
    const file = session.files[next.index]!
    const expected = Math.min(PART, file.size - next.part * PART)
    assertBodySize(event, expected)
    const bytes = new Uint8Array(await event.req.arrayBuffer())
    if (bytes.length !== expected || hex(await sha256(bytes)) !== file.hashes[next.part])
      throw invalid("The part length or SHA-256 does not match the manifest.")
    session.cursor = next.index
    await storePart(session, file, bytes)
    if (!session.uploadId) session.cursor++
    await db
      .update(appUploads)
      .set({ cursor: session.cursor, parts: session.parts, uploadId: session.uploadId })
      .where(uploadLock(session))
    return nextPart(session) ?? { ready: true }
  } finally {
    await db.update(appUploads).set({ busyUntil: 0 }).where(uploadLock(session))
  }
}
