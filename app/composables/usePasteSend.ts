import { find } from "linkifyjs"
import { commentPasteText } from "vite-hub/ui/headless"
import { readCommentPaste } from "#shared/comment-paste"

export type PastedDraft = { write: (text: string) => void }

export function usePasteSend() {
  let pending: (() => unknown) | undefined
  const { start } = useTimeoutFn(() => pending?.(), 0, { immediate: false })
  return (event: ClipboardEvent, draft: PastedDraft, send: () => unknown) => {
    const field = event.target
    if (event.defaultPrevented || !(field instanceof HTMLTextAreaElement) || field.closest("[data-suggestion]")) return
    const data = event.clipboardData
    if (!data || data.files.length) return
    const pasted = readCommentPaste(data, find)
    if (!pasted) return event.stopPropagation()
    const text = commentPasteText(field, pasted)
    if (text !== field.value) {
      event.preventDefault()
      draft.write(text)
      return send()
    }
    pending = () => {
      if (text === field.value) return
      return send()
    }
    start()
  }
}
