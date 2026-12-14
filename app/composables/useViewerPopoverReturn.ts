export function focusViewerPopover(event: Event, headingId: string, focusInput = false) {
  event.preventDefault()
  if (!(event.target instanceof HTMLElement)) return
  const panel = event.target.querySelector<HTMLElement>('[role="dialog"]') ?? event.target
  panel.setAttribute("aria-labelledby", headingId)
  const target = focusInput ? (panel.querySelector("input") ?? panel) : panel
  target.focus({ preventScroll: true })
}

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
