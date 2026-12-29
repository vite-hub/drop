import type { PickerCommand } from "~/composables/useViewerFrame"

export function pickerKey(
  event: KeyboardEvent,
  count: number,
  emit: (event: "command", command: PickerCommand, index?: number) => void,
) {
  if (event.defaultPrevented || event.isComposing || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey)
    return
  const n = Number(event.key)
  if (/^[1-9]$/.test(event.key) && n <= count) emit("command", "show", n - 1)
  else if (event.key === "ArrowLeft") emit("command", "prev")
  else if (event.key === "ArrowRight") emit("command", "next")
  else if (event.key === "Escape") emit("command", "canvas")
  else return
  event.preventDefault()
  event.stopPropagation()
}
