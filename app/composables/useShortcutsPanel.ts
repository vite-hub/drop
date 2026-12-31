export const useShortcutsHost = () => useState<string | null>("shortcuts-host", () => null)

export function useShortcutsPanel(panel: {
  available: () => boolean
  shown: () => boolean
  show: () => Promise<unknown>
  remember: () => () => unknown
}) {
  const open = useShortcutsOpen()
  const host = useShortcutsHost()
  const id = useId()
  let restore: (() => unknown) | undefined
  const leave = () => {
    if (host.value !== id) return
    host.value = null
    open.value = false
  }
  watch(
    panel.available,
    (now) => {
      if (now) {
        open.value = panel.shown()
        host.value = id
      } else if (host.value === id) {
        const wasOpen = open.value
        leave()
        if (wasOpen) restore?.()
      }
    },
    { immediate: true, flush: "sync" },
  )
  onBeforeUnmount(leave)
  watch(open, async (now) => {
    if (host.value !== id || now === panel.shown()) return
    if (!now) return restore?.()
    restore = panel.remember()
    await panel.show()
    if (!panel.shown()) open.value = false
  })
  watch(panel.shown, (now) => (open.value = now))
  function close() {
    if (!panel.shown()) return false
    open.value = false
    return true
  }
  useEventListener(
    "keydown",
    (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return
      if (event.target instanceof Element && event.target.closest('[role="dialog"], [role="menu"], [role="listbox"]'))
        return
      if (!close()) return
      event.preventDefault()
      event.stopPropagation()
    },
    { capture: true },
  )
  return { close }
}
