import { type PendingAttachment, useAgentAttachments } from "vite-hub/ui"
import { imageRejection } from "#shared/review-image"
import { COMMENT_IMAGE_TYPES, MAX_COMMENT_IMAGES, MAX_FILE_BYTES } from "#shared/schemas"

export function useImagePicks() {
  const problem = ref<string>()
  const attachments = useAgentAttachments({
    accept: COMMENT_IMAGE_TYPES.join(","),
    maxSize: MAX_FILE_BYTES,
    maxFiles: MAX_COMMENT_IMAGES,
    onReject(file, reason) {
      problem.value = imageRejection(file, reason, MAX_COMMENT_IMAGES)
    },
  })
  const picks = attachments.files
  const remove = (pick: PendingAttachment) => attachments.remove(pick.id)

  function add(files: Iterable<File>) {
    problem.value = undefined
    attachments.add(files)
  }

  function clear() {
    attachments.clear()
    problem.value = undefined
  }

  const dialog = useFileDialog({ ...attachments.inputProps.value, reset: true })
  dialog.onChange((files) => files && add(files))

  function paste(event: ClipboardEvent) {
    const files = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith("image/"))
    if (!files.length) return
    event.preventDefault()
    add(files)
  }

  function drop(event: DragEvent) {
    const files = [...(event.dataTransfer?.files ?? [])]
    if (!files.length) return
    event.preventDefault()
    add(files)
  }

  return {
    picks,
    problem,
    files: computed({
      get: () => picks.value.map((pick) => pick.file),
      set: (next: File[]) => {
        for (const pick of picks.value) if (!next.includes(pick.file)) remove(pick)
        const added = next.filter((file) => !picks.value.some((pick) => pick.file === file))
        if (added.length) add(added)
      },
    }),
    add,
    remove,
    clear,
    open: () => dialog.open(),
    paste,
    drop,
  }
}
