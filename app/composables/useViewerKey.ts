import type { DropDetail } from "#shared/types"

export function useViewerKey(drop: () => DropDetail | null | undefined, inbox?: () => boolean) {
  const router = useRouter()
  let key = 0
  let wasInbox = false
  let last: { id: string; version: number; kind: DropDetail["kind"]; folder?: string } | undefined
  return computed(() => {
    const next = drop()
    if (!next) return key
    const folder = next.folderReview?.folder.id
    const same = last?.id === next.id && last.kind === next.kind && last.version <= next.version
    const move = currentFolderMove(router)
    const reuse =
      last &&
      last.id !== next.id &&
      last.kind === next.kind &&
      last.folder === folder &&
      move?.id === next.id &&
      move.folder === folder
    const compatible = inbox?.() ?? false
    if (!same && !reuse && !(wasInbox && compatible)) key++
    wasInbox = compatible
    last = { id: next.id, version: next.version, kind: next.kind, folder }
    return key
  })
}
