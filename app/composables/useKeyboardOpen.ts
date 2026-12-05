export function useKeyboardOpen() {
  const open = ref(false)
  const touch = useMediaQuery("(pointer: coarse)")
  onMounted(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    let tallest = 0
    let width = 0
    const read = () => {
      const unzoomedWidth = viewport.width * viewport.scale
      const unzoomedHeight = viewport.height * viewport.scale
      if (Math.abs(unzoomedWidth - width) > 1) [width, tallest] = [unzoomedWidth, 0]
      tallest = Math.max(tallest, unzoomedHeight)
      open.value = touch.value && unzoomedHeight < tallest * 0.75
    }
    useEventListener(viewport, "resize", read)
    read()
  })
  return open
}
