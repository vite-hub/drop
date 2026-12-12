import { commentPasteText } from "vite-hub/ui/headless"
import { HAS_LINK } from "#shared/links"

export type PastedDraft = { write: (text: string) => void }

export function usePasteSend() {
  let pending: (() => unknown) | undefined
  const { start } = useTimeoutFn(() => pending?.(), 0, { immediate: false })
  return (event: ClipboardEvent, draft: PastedDraft, send: () => unknown) => {
    const field = event.target
    if (!(field instanceof HTMLTextAreaElement) || field.closest("[data-suggestion]")) return
    const data = event.clipboardData
    const pasted = data?.getData("text/plain") ?? ""
    if (data?.files.length || !pasted.trim() || HAS_LINK.test(pasted)) return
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
