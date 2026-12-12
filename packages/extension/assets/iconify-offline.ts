import { Icon, addCollection } from "@iconify/vue/offline"
import { defineComponent, h } from "vue"

declare const __DROP_ICONS__: Parameters<typeof addCollection>[0]
addCollection(__DROP_ICONS__)
export const DropIcon = defineComponent({
  props: { name: { type: String, required: true } },
  setup(props) {
    return () => h(Icon, { icon: props.name.replace("i-mingcute-", "mingcute:") })
  },
})
