import Tooltip from "@nuxt/ui/components/Tooltip.vue"
import { camelize, cloneVNode, Comment, defineComponent, getCurrentInstance, h, nextTick, ref, type VNode } from "vue"

const OWN = new Set(Object.keys((Tooltip as { props?: object }).props ?? {}))
const CONTROLLED = new Set(["open", "defaultOpen", "reference", "onUpdate:open"])
const FOCUSABLE = "a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])"

/**
 * UTooltip, made on the first hover or focus of its trigger: until then the trigger renders alone. The viewer's bar
 * holds dozens of tooltips, and making each one's Reka tooltip at mount cost a J or K press about 30 ms. Nuxt UI's
 * UTooltip points here (nuxt.config.ts); a controlled tooltip, or one around anything but a single element, is made at once.
 */
export default defineComponent({
  name: "UTooltip",
  inheritAttrs: false,
  setup(_, { attrs, slots }) {
    const used = ref(false)
    const instance = getCurrentInstance()!
    async function use(event: Event) {
      if (used.value) return
      const focused = event.type === "focusin"
      used.value = true
      if (!focused) return
      await nextTick()
      let node = instance.subTree.el as Node | null
      while (node && !(node instanceof HTMLElement)) node = node.nextSibling
      if (!(node instanceof HTMLElement)) return
      ;(node.matches(FOCUSABLE) ? node : node.querySelector<HTMLElement>(FOCUSABLE))?.focus()
    }
    return () => {
      const eager = used.value || !slots.default || Object.keys(attrs).some((key) => CONTROLLED.has(camelize(key)))
      const nodes = eager ? [] : slots.default!().filter((node) => node.type !== Comment)
      const [only] = nodes
      if (nodes.length !== 1 || !isElement(only)) return h(Tooltip, attrs, slots)
      // Like TooltipTrigger: the trigger takes the attributes UTooltip doesn't read, and its class.
      const trigger = Object.fromEntries(
        Object.entries(attrs).filter(([key]) => key === "class" || !OWN.has(camelize(key))),
      )
      return cloneVNode(only, { ...trigger, onPointerenter: use, onFocusin: use }, true)
    }
  },
}) as unknown as typeof Tooltip

const isElement = (node: VNode | undefined): node is VNode =>
  !!node && (typeof node.type === "string" || typeof node.type === "object" || typeof node.type === "function")
