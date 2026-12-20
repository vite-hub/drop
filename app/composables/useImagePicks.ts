import { type PendingAttachment, useAgentAttachments, type UseAgentAttachmentsOptions } from "vite-hub/ui"
import { imageRejection } from "#shared/review-image"
import { COMMENT_IMAGE_TYPES, MAX_COMMENT_IMAGES, MAX_FILE_BYTES } from "#shared/schemas"

export function useImagePicks() {
  const problem = ref<string>()
  const options: UseAgentAttachmentsOptions = {
    accept: COMMENT_IMAGE_TYPES.join(","),
    maxSize: MAX_FILE_BYTES,
    maxFiles: MAX_COMMENT_IMAGES,
    onReject(file, reason) {
      problem.value = imageRejection(file, reason, MAX_COMMENT_IMAGES)
    },
  }
  const attachments = useAgentAttachments(options)
  const edits = useAgentAttachments(options)
  const blockEditorSubmit = ref(false)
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
    blockEditorSubmit,
    files: computed({
      get: () => picks.value.map((pick) => pick.file),
      set: (next: File[]) => {
        // The editor replaces a file in place. Validate before releasing the old preview,
        // even when the draft already holds the maximum number of pictures.
        const current = picks.value
        if (next.length === current.length && next.some((file, i) => file !== current[i]?.file)) {
          problem.value = undefined
          edits.add(next.filter((file, i) => file !== current[i]?.file))
          if (problem.value) {
            edits.clear()
            // Send requests form submission after nextTick in this same event turn.
            blockEditorSubmit.value = true
            setTimeout(() => (blockEditorSubmit.value = false), 0)
            return
          }
          const replaced = current.filter((pick, i) => pick.file !== next[i])
          let index = 0
          picks.value = current.map((pick, i) => (pick.file === next[i] ? pick : edits.files.value[index++]!))
          edits.files.value = replaced
          edits.clear()
          return
        }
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
