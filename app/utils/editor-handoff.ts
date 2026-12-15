import { until } from "@vueuse/core"
import { nextTick, ref } from "vue"

export type BufferedCommand = { text: string; caret: number; key: string }

export function createEditorHandoff(input: () => HTMLTextAreaElement | null, start: () => void) {
  const commands: BufferedCommand[] = []
  let result = ref<boolean>()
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
    event.preventDefault()
    // Keep native text entry (including composition) between document commands.
    commands.push({ text: field.value, caret: field.selectionStart, key: event.key })
    field.value = ""
    start()
  }

  function finish(inserted: boolean) {
    const field = input()
    const text = prefix() + (field?.value ?? "")
    if (field) field.value = ""
    commands.length = 0
    result.value = inserted
    result = ref<boolean>()
    return text
  }

  async function wait() {
    if (!pending()) return true
    const current = result
    await until(current).not.toBeUndefined({ timeout: 5000 })
    await nextTick()
    return current.value === true
  }

  return { commands, keydown, prefix, pending, finish, wait }
}
