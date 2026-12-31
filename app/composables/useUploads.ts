import type { DropSummary } from "#shared/types"

export interface PendingUpload {
  key: number
  name: string
  type: string
  preview?: string
  progress: number | null
}

let lastKey = 0

export function useUploads(
  root: Readonly<Ref<HTMLElement | null>>,
  options: {
    folder?: () => Pick<DropSummary, "id" | "title">
    enabled?: () => boolean
    wide: Ref<boolean>
    selected: Ref<string | null>
  },
) {
  const scope = getCurrentScope()
  const { upload } = useDropActions()
  const pending = ref<PendingUpload[]>([])
  const uploading = computed(() => pending.value.length)
  async function uploadFiles(files: File[]) {
    if (options.enabled?.() === false || !files.length) return
    const folder = options.folder?.()
    const added = files.map((file) => ({
      file,
      row: {
        key: ++lastKey,
        name: file.name,
        type: file.type,
        preview: /^(image|video)\//.test(file.type) ? URL.createObjectURL(file) : undefined,
        progress: null,
      } satisfies PendingUpload,
    }))
    pending.value.push(...added.map(({ row }) => row))
    let last: { id: string } | undefined
    for (const [index, { file, row }] of added.entries()) {
      const at = () => pending.value.find((item) => item.key === row.key)
      const started = at()
      if (started) started.progress = 0
      last =
        (await upload(file, folder, {
          more: index < added.length - 1,
          onProgress: (fraction) => {
            const item = at()
            if (item) item.progress = fraction
          },
        })) ?? last
      pending.value = pending.value.filter((item) => item.key !== row.key)
      if (row.preview) URL.revokeObjectURL(row.preview)
    }
    if (!last || !scope?.active || folder?.id !== options.folder?.()?.id || options.enabled?.() === false) return
    if (options.wide.value) options.selected.value = last.id
    else if (files.length === 1) await navigateTo(`/drops/${last.id}`)
  }
  const picker = useFileDialog({ multiple: true, reset: true })
  picker.onChange((files) => void uploadFiles([...(files ?? [])]))
  const { isOverDropZone } = useDropZone(root, { multiple: true, onDrop: (files) => void uploadFiles(files ?? []) })
  onScopeDispose(() => pending.value.forEach((item) => item.preview && URL.revokeObjectURL(item.preview)))
  return { pending, uploading, uploadFiles, openPicker: picker.open, isOverDropZone }
}
