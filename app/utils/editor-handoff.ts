export type BufferedCommand = { text: string; caret: number; key: string; clipboard?: DataTransfer }

export function createEditorHandoff(input: () => HTMLTextAreaElement | null, start: (key: string) => void) {
  const commands: BufferedCommand[] = []
  let result = Promise.withResolvers<boolean>()
  const pending = () => Boolean(commands.length || input()?.value)
  const prefix = () =>
    commands
      .map(({ text, caret, clipboard }) =>
        clipboard ? text.slice(0, caret) + clipboard.getData("text/plain") + text.slice(caret) : text,
      )
      .join("")

  let plainPaste = false
  function keyup() {
    plainPaste = false
  }

  function paste(event: ClipboardEvent) {
    const field = input()
    const data = event.clipboardData
    if (!field || plainPaste || !data?.getData("text/plain") || data.files.length) return
    // Browser clipboard access expires when the paste listener returns.
    const clipboard = new DataTransfer()
    for (const type of ["text/plain", "text/html", "vscode-editor-data"]) {
      const value = data.getData(type)
      if (value) clipboard.setData(type, value)
    }
    event.preventDefault()
    const { value, selectionStart: from, selectionEnd: to } = field
    commands.push({ text: value.slice(0, from) + value.slice(to), caret: from, key: "Paste", clipboard })
    field.value = ""
    start("Paste")
  }

  function keydown(event: KeyboardEvent) {
    plainPaste = event.shiftKey && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v"
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const field = input()
    if (
      !field ||
      !["Backspace", "Delete", "Enter", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(
        event.key,
      )
    )
      return
    const { key } = event
    const { value, selectionStart: from, selectionEnd: to } = field
    if (key !== "Enter" && from !== to) return
    if (from && (key === "Backspace" || key === "ArrowLeft")) return
    if (to < value.length && (key === "Delete" || key === "ArrowRight")) return
    event.preventDefault()
    commands.push({ text: value.slice(0, from) + value.slice(to), caret: from, key })
    field.value = ""
    start(key)
  }

  function finish(inserted: boolean) {
    const field = input()
    const text = prefix() + (field?.value ?? "")
    if (field) field.value = ""
    plainPaste = false
    commands.length = 0
    result.resolve(inserted)
    result = Promise.withResolvers<boolean>()
    return text
  }

  function wait() {
    return pending() ? result.promise : Promise.resolve(true)
  }

  return { commands, keydown, keyup, paste, prefix, pending, finish, wait }
}
