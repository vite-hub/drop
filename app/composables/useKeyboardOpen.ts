export function useKeyboardOpen() {
  const open = ref(false)
  const touch = useMediaQuery("(pointer: coarse)")
  onMounted(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    let tallest = 0
    let width = 0
    const read = () => {
      if (viewport.scale > 1) return
      if (viewport.width !== width) [width, tallest] = [viewport.width, 0]
      tallest = Math.max(tallest, viewport.height)
      open.value = touch.value && viewport.height < tallest * 0.75
    }
    useEventListener(viewport, "resize", read)
    read()
  })
  return open
}
