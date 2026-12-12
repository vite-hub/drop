import { HTTPError } from "vite-hub/server"
import { blob } from "vite-hub/blob"
import { isRealtimeAvailable, useRealtime } from "vite-hub/realtime/server"
import { draftPath } from "#shared/draft-paths"
import { background } from "./logs"

export const LIVE_EDITING = isRealtimeAvailable()

async function read(key: string) {
  const [error, file] = await blob.get(key)
  if (error?.code === "BLOB_NOT_FOUND") return null
  if (error) throw error
  return file ? file.text() : null
}

type Version = { id: string; version: number }

export async function ensureDraft(drop: Version, initialBody: () => Promise<string>) {
  if (!LIVE_EDITING) throw new HTTPError({ status: 404, statusText: "Live editing isn't available on this host." })
  const path = draftPath(drop.id, drop.version)
  const [headError, existing] = await blob.head(path)
  if (headError && headError.code !== "BLOB_NOT_FOUND") throw headError
  if (existing) return path
  const [error] = await blob.put(path, await initialBody(), {
    contentType: "text/markdown; charset=utf-8",
    overwrite: !blob.capabilities.createOnly,
  })
  if (error && error.code !== "BLOB_CONFLICT") throw error
  return path
}

export const readDraft = async (drop: Version) => (LIVE_EDITING ? read(draftPath(drop.id, drop.version)) : null)

export async function unpublishedEdits(drop: Version, body: string) {
  const draft = await readDraft(drop)
  if (draft === null || draft.trim() === body.trim()) return false
  const { liveEditor } = await import("./live-editor")
  const { canonical } = await liveEditor.verify(body)
  return canonical === undefined || draft.trim() !== canonical.trim()
}

export async function deleteDrafts(drops: Version[]) {
  if (!drops.length) return
  const paths = drops.map((drop) => draftPath(drop.id, drop.version))
  const [error] = await blob.delete(paths)
  if (error) background.warn({ action: "draft-cleanup", drafts: paths.join(","), error: String(error) })
}

async function deliverLatest(id: string, notice?: { type: "draft"; rev: number }) {
  const action = notice ? "latest-notify" : "latest-refresh"
  try {
    const room = useRealtime("latest").room(id)
    const [error] = await (notice ? room.notify(notice) : room.refresh())
    if (error && error.code !== "REALTIME_UNAVAILABLE") background.warn({ action, drop: id, error: error.code })
  } catch (error) {
    background.warn({ action, drop: id, error: String(error) })
  }
}

export const refreshLatest = (id: string) => deliverLatest(id)
export const notifyLatestDraft = (id: string, rev: number) => deliverLatest(id, { type: "draft", rev })
