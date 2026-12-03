export type PastedDraft = { text: () => string; files: () => number }

// A paste sends the box within the task that pasted, before the browser paints: the pasted text never shows in the box,
// so the box doesn't grow to its height and drop back a frame later. `send` must empty the box synchronously.
export function usePasteSend() {
  return (event: ClipboardEvent, draft: PastedDraft, send: () => unknown) => {
    const field = event.target
    if (!(field instanceof HTMLTextAreaElement) || field.closest("[data-suggestion]")) return
    const data = event.clipboardData
    const files = data?.files.length ?? 0
    if (!files && !data?.getData("text/plain").trim()) return
    const text = draft.text()
    const count = draft.files()
    let late: ReturnType<typeof setTimeout> | undefined
    const settle = () => {
      field.removeEventListener("input", settle)
      removeEventListener("paste", settle)
      clearTimeout(late)
      // After the render the paste queued, so a box that keeps its own copy of the text takes the emptied draft too.
      if (files ? draft.files() > count : draft.text() !== text) void nextTick(send)
    }
    // Text: the browser inserts it and fires input in this task, after the box's own listener has stored it.
    field.addEventListener("input", settle)
    // Pictures: the box takes them in its own paste listener, and the paste ends at the window.
    if (files) addEventListener("paste", settle)
    // A paste that inserts nothing still settles.
    late = setTimeout(settle, 0)
  }
}
