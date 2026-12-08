export type PastedDraft = { write: (text: string) => void }

function afterPaste(field: HTMLTextAreaElement, pasted: string) {
  const prefix = field.value.slice(0, field.selectionStart)
  const suffix = field.value.slice(field.selectionEnd)
  let inserted = pasted.replace(/\r\n?/g, "\n")
  if (field.maxLength >= 0) {
    let room = Math.max(0, field.maxLength - prefix.length - suffix.length)
    if (room > 0 && (inserted.codePointAt(room - 1) ?? 0) > 0xffff) room--
    inserted = inserted.slice(0, room)
  }
  return inserted ? prefix + inserted + suffix : field.value
}

/** Pasted text sends in the paste. A pasted image only joins the draft, so the reader can still write what it shows. */
export function usePasteSend() {
  let pending: (() => unknown) | undefined
  const { start } = useTimeoutFn(() => pending?.(), 0, { immediate: false })
  return (event: ClipboardEvent, draft: PastedDraft, send: () => unknown) => {
    const field = event.target
    if (!(field instanceof HTMLTextAreaElement) || field.closest("[data-suggestion]")) return
    const data = event.clipboardData
    const pasted = data?.getData("text/plain") ?? ""
    if (data?.files.length || !pasted.trim()) return
    const text = afterPaste(field, pasted)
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
