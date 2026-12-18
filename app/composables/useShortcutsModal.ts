export function useShortcutsModal(enabled: MaybeRefOrGetter<boolean> = true) {
  const open = useShortcutsOpen()
  const loaded = ref(open.value)
  watch(
    open,
    (now) => {
      if (now) loaded.value = true
    },
    { immediate: true },
  )
  onKeyStroke("?", (event) => {
    if (
      !toValue(enabled) ||
      event.defaultPrevented ||
      event.isComposing ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    )
      return
    const origin = event.composedPath()[0]
    if (origin instanceof HTMLElement && (origin.getRootNode() !== document || origin.isContentEditable)) return
    if (origin instanceof Element && origin.closest("input, textarea, select")) return
    event.preventDefault()
    open.value = !open.value
  })
  onKeyStroke("Escape", () => {
    if (open.value) open.value = false
  })
  return { open, loaded }
}
