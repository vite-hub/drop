import type { DropRow } from "./types"

// The first save of a version is unambiguous for version-only clients. Once
// replaced, keep that fact with the room until the next version starts.
const GROUPED = "grouped:"

export function liveToken(documentId: string, grouped: boolean) {
  return grouped ? GROUPED + documentId : documentId
}

export function liveRoom(token: string) {
  return token.startsWith(GROUPED) ? token.slice(GROUPED.length) : token
}

export function liveRevision(drop: DropRow) {
  return drop.kind === "markdown" && drop.publishToken && !drop.head ? (drop.blobKey ?? undefined) : undefined
}

export function matchesRevision(drop: DropRow, revision?: string) {
  if (revision !== undefined) return revision === liveRevision(drop)
  return !drop.publishToken?.startsWith(GROUPED)
}
