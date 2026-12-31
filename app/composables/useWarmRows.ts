const idOf = (event: Event) =>
  event.target instanceof Element ? event.target.closest<HTMLElement>("[data-id]")?.dataset.id : undefined

export function useWarmRows(warm: (id: string) => void) {
  const rest = useTimeoutFn((id: string) => warm(id), 80, { immediate: false })
  const keyboard = useTimeoutFn(warm, 80, { immediate: false })
  let repeating = false
  const now = (event: Event) => {
    const id = idOf(event)
    rest.stop()
    keyboard.stop()
    if (id) warm(id)
  }
  return {
    pointerover(event: PointerEvent) {
      const id = idOf(event)
      if (event.pointerType === "mouse" && id) rest.start(id)
      else rest.stop()
    },
    pointerdown: now,
    pointerleave: rest.stop,
    focus(event: KeyboardEvent, row: HTMLElement | null | undefined) {
      repeating = event.repeat
      row?.focus()
      repeating = false
    },
    focusin(event: FocusEvent) {
      const id = repeating && idOf(event)
      if (!id) return now(event)
      rest.stop()
      keyboard.start(id)
    },
    keyup(event: KeyboardEvent) {
      if (keyboard.isPending.value && event.key.startsWith("Arrow")) now(event)
    },
  }
}
