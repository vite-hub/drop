import Tooltip from "~/tooltip/Content.vue"
import { camelize, cloneVNode, Comment, mergeProps } from "vue"

// SAFETY: a compiled SFC keeps its runtime props on `props`, and Tooltip.vue declares them as an object.
const OWN = new Set(Object.keys((Tooltip as { props?: object }).props ?? {}))
const CONTROLLED = new Set(["open", "defaultOpen", "reference", "onUpdate:open"])
const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])"

// SAFETY: it renders Tooltip with the props it was given, or Tooltip's trigger alone until first use.
export default defineComponent({
  name: "UiTooltip",
  inheritAttrs: false,
  setup(_, { attrs, slots }) {
    const used = ref(false)
    const instance = getCurrentInstance()!
    let pointerActivation = false
    const endPointerActivation = () => (pointerActivation = false)
    function focus(event: FocusEvent) {
      const fromPointer = pointerActivation
      endPointerActivation()
      if (fromPointer || !(event.target instanceof HTMLElement) || !event.target.matches(":focus-visible")) return
      void use(event)
    }
    async function use(event: Event) {
      if (used.value || (event instanceof PointerEvent && (event.pointerType === "touch" || event.buttons))) return
      used.value = true
      await nextTick()
      const el: unknown = instance.subTree.el
      let node = el instanceof Node ? el : null
      while (node && !(node instanceof HTMLElement)) node = node.nextSibling
      if (!(node instanceof HTMLElement)) return
      if (event instanceof PointerEvent) {
        if (node.contains(document.elementFromPoint(event.clientX, event.clientY)))
          node.dispatchEvent(new PointerEvent("pointermove", event))
      } else {
        ;(node.matches(FOCUSABLE) ? node : node.querySelector<HTMLElement>(FOCUSABLE))?.focus()
      }
    }
    return () => {
      const eager = used.value || !slots.default || Object.keys(attrs).some((key) => CONTROLLED.has(camelize(key)))
      const nodes = eager ? [] : slots.default!().filter((node) => node.type !== Comment)
      const [only] = nodes
      if (nodes.length !== 1 || !isElement(only)) return h(Tooltip, attrs, slots)
      const trigger = Object.fromEntries(
        Object.entries(attrs).filter(([key]) => key === "class" || !OWN.has(camelize(key))),
      )
      return cloneVNode(
        only,
        mergeProps(trigger, {
          onPointerenter: use,
          onPointerdown: () => (pointerActivation = true),
          onPointercancel: endPointerActivation,
          onClick: endPointerActivation,
          onFocusin: focus,
        }),
        true,
      )
    }
  },
}) as unknown as typeof Tooltip

const isElement = (node: VNode | undefined): node is VNode =>
  !!node && (typeof node.type === "string" || typeof node.type === "object" || typeof node.type === "function")
