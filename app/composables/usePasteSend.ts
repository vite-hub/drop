export type PastedDraft = { text: () => string; files: () => number }

export function usePasteSend() {
  let waiting: { field: EventTarget; files: number; done: () => void } | undefined
  const finish = () => {
    const done = waiting?.done
    waiting = undefined
    late.stop()
    done?.()
  }
  const late = useTimeoutFn(finish, 0, { immediate: false })
  useEventListener("input", (event) => event.target === waiting?.field && finish())
  useEventListener("paste", () => waiting?.files && finish())

  return (event: ClipboardEvent, draft: PastedDraft, send: () => unknown) => {
    const field = event.target
    if (!(field instanceof HTMLTextAreaElement) || field.closest("[data-suggestion]")) return
    const data = event.clipboardData
    const files = data?.files.length ?? 0
    if (!files && !data?.getData("text/plain").trim()) return
    const text = draft.text()
    const count = draft.files()
    waiting = {
      field,
      files,
      done: () => {
        if (files ? draft.files() > count : draft.text() !== text) void nextTick(send)
      },
    }
    late.start()
  }
}
