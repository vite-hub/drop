import { type FrameMessage, parseFrameMessage } from "#shared/frame-messages"

export type FrameBox = { left: number; top: number; scale: number }

export function useDropFrame(
  frame: Readonly<Ref<HTMLIFrameElement | null | undefined>>,
  origin: MaybeRefOrGetter<string | undefined>,
  spares: () => readonly HTMLIFrameElement[],
  onMessage: (message: FrameMessage, box: FrameBox) => void,
) {
  const ready = ref(false)
  const held = new WeakMap<Window, FrameMessage[]>()
  function receive(message: FrameMessage) {
    if (!frame.value) return
    if (message.type === "ready") {
      if (ready.value) {
        ready.value = false
        return void nextTick(() => receive(message))
      }
      ready.value = true
    }
    const target = frame.value
    let measured: FrameBox | undefined
    const measure = (): FrameBox => {
      if (!measured) {
        const rect = target.getBoundingClientRect()
        measured = { left: rect.left, top: rect.top, scale: rect.width / (target.offsetWidth || rect.width) }
      }
      return measured
    }
    onMessage(message, {
      get left() {
        return measure().left
      },
      get top() {
        return measure().top
      },
      get scale() {
        return measure().scale
      },
    })
  }
  useEventListener("message", (event: MessageEvent) => {
    if (!frame.value || (toValue(origin) && event.origin !== toValue(origin))) return
    const message = parseFrameMessage(event.data)
    if (!message) return
    if (event.source === frame.value.contentWindow) return receive(message)
    const spare = spares().find((element) => event.source === element.contentWindow)?.contentWindow
    if (spare) held.set(spare, [...(held.get(spare) ?? []), message])
  })
  watch(
    () => frame.value?.contentWindow,
    (shown) => {
      const waiting = shown && held.get(shown)
      if (!waiting) return
      held.delete(shown)
      for (const message of waiting) receive(message)
    },
    { flush: "post" },
  )
  const send = (message: Record<string, unknown>) =>
    frame.value?.contentWindow?.postMessage({ __drop: true, ...message }, toValue(origin) || "*")
  return { ready, send }
}
