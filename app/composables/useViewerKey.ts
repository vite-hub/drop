import type { DropDetail } from "#shared/types"
import { currentFolderMove } from "./useFolderReview"

export function useViewerKey(drop: () => DropDetail | null | undefined) {
  const router = useRouter()
  let key = 0
  let last: { id: string; version: number; kind: DropDetail["kind"]; folder?: string } | undefined
  return computed(() => {
    const next = drop()
    if (!next) return key
    const folder = next.folderReview?.folder.id
    const same = last?.id === next.id && last.version === next.version
    const move = currentFolderMove(router)
    const reuse =
      last &&
      last.id !== next.id &&
      last.kind === next.kind &&
      last.folder === folder &&
      move?.id === next.id &&
      move.folder === folder
    if (!same && !reuse) key++
    last = { id: next.id, version: next.version, kind: next.kind, folder }
    return key
  })
}
