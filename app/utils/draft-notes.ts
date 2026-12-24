import type { DraftTarget } from "../composables/useViewerFrame"
import { digest } from "ohash/crypto"

export function draftNotesKey(dropId: string, write: DraftTarget) {
  const prefix = `drop-draft-notes:${dropId}:`
  if (write.op === "edit") return `${prefix}#${write.id}`
  if (write.op === "reply") return `${prefix}reply#${write.id}`
  const { anchor } = write
  if (anchor.kind === "draft") return `${prefix}after#${anchor.id}`
  const { key, nth } = anchor
  if (key.length < 120) return `${prefix}${key}:${nth}`
  const current = `${prefix}@${digest(key)}:${nth}`
  if (write.uniquePrefix) {
    const legacy = `${prefix}${key.slice(0, 120)}:${nth}`
    try {
      if (window.localStorage.getItem(current) === null && window.localStorage.getItem(legacy) !== null) return legacy
    } catch {}
  }
  return current
}
