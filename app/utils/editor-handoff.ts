export type BufferedCommand = { text: string; caret: number; key: string }

export function createEditorHandoff(
  input: () => HTMLTextAreaElement | null,
  start: (erase?: "Backspace" | "Delete") => void,
) {
  const commands: BufferedCommand[] = []
  let atMarker = true
  let result = Promise.withResolvers<boolean>()
  const pending = () => Boolean(commands.length || input()?.value)
  const prefix = () => commands.map(({ text }) => text).join("")

  function keydown(event: KeyboardEvent) {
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
    const erase = key === "Backspace" || key === "Delete" ? key : undefined
    if (!erase) atMarker = false
    start(atMarker ? erase : undefined)
  }

  function finish(inserted: boolean) {
    const field = input()
    const text = prefix() + (field?.value ?? "")
    if (field) field.value = ""
    commands.length = 0
    atMarker = true
    result.resolve(inserted)
    result = Promise.withResolvers<boolean>()
    return text
  }

  function wait() {
    return pending() ? result.promise : Promise.resolve(true)
  }

  return { commands, keydown, prefix, pending, finish, wait }
}
