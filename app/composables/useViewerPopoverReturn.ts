export function useViewerPopoverReturn(restore: () => void) {
  let interactedOutside = false
  return {
    onInteractOutside() {
      interactedOutside = true
    },
    onCloseAutoFocus(event: Event) {
      event.preventDefault()
      const { activeElement, body } = document
      if (
        !interactedOutside &&
        (activeElement === body || (event.target instanceof Node && event.target.contains(activeElement)))
      ) {
        restore()
      }
      interactedOutside = false
    },
  }
}
