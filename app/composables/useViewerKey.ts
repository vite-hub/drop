import type { DropDetail } from "#shared/types"

/**
 * The key for DropViewer. It stays the same when J, K or the folder list moves to another item of the same kind in the
 * same folder, so the bar stays mounted and only the content changes; any other change of drop or version remounts.
 */
export function useViewerKey(drop: () => DropDetail | null | undefined) {
  let key = ""
  let last: DropDetail | undefined
  return computed(() => {
    const next = drop()
    if (!next) return key
    const folder = next.folderReview?.folder.id
    const move = last && next.id !== last.id && next.kind === last.kind && folder === last.folderReview?.folder.id
    if (!move || !folder) key = `${next.id}@${next.version}`
    last = next
    return key
  })
}
