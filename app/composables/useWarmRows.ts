const idOf = (event: Event) =>
  event.target instanceof Element ? event.target.closest<HTMLElement>("[data-id]")?.dataset.id : undefined

export function useWarmRows(warm: (id: string) => void) {
  const rest = useTimeoutFn((id: string) => warm(id), 80, { immediate: false })
  const now = (event: Event) => {
    const id = idOf(event)
    rest.stop()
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
    focusin: now,
  }
}
