export type PastedDraft = { files: () => number; write: (text: string) => void }

function afterPaste(field: HTMLTextAreaElement, pasted: string) {
  const text =
    field.value.slice(0, field.selectionStart) + pasted.replace(/\r\n?/g, "\n") + field.value.slice(field.selectionEnd)
  return field.maxLength < 0 ? text : text.slice(0, field.maxLength)
}

export function usePasteSend() {
  let pending: (() => unknown) | undefined
  const { start } = useTimeoutFn(() => pending?.(), 0, { immediate: false })
  return (event: ClipboardEvent, draft: PastedDraft, send: () => unknown) => {
    const field = event.target
    if (!(field instanceof HTMLTextAreaElement) || field.closest("[data-suggestion]")) return
    const data = event.clipboardData
    const files = data?.files.length ?? 0
    const pasted = data?.getData("text/plain") ?? ""
    if (!files && !pasted.trim()) return
    if (!files) {
      const text = afterPaste(field, pasted)
      if (text === field.value) return
      event.preventDefault()
      draft.write(text)
      return send()
    }
    const count = draft.files()
    pending = () => {
      if (draft.files() > count) return send()
    }
    start()
  }
}
