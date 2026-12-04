import UIcon from "@nuxt/ui/components/Icon.vue"
import UTooltip from "@nuxt/ui/components/Tooltip.vue"

export default defineNuxtPlugin((nuxtApp) => {
  // Workaround: vite-hub/vitehub#6238
  nuxtApp.vueApp.component("UIcon", UIcon)
  nuxtApp.vueApp.component("UTooltip", UTooltip)
})
