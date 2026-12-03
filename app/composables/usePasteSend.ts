export type PastedDraft = { text: () => string; files: () => number }

export function usePasteSend() {
  let pending: (() => unknown) | undefined
  const { start } = useTimeoutFn(() => pending?.(), 0, { immediate: false })
  return (event: ClipboardEvent, draft: PastedDraft, send: () => unknown) => {
    const field = event.target
    if (!(field instanceof HTMLTextAreaElement) || field.closest("[data-suggestion]")) return
    const data = event.clipboardData
    const files = data?.files.length ?? 0
    if (!files && !data?.getData("text/plain").trim()) return
    const text = draft.text()
    const count = draft.files()
    pending = () => {
      if (files ? draft.files() > count : draft.text() !== text) return send()
    }
    start()
  }
}
