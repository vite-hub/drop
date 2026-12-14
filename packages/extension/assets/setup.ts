import { DropIcon } from "./iconify-offline"
import { createApp, type Component } from "vue"
import "./main.css"

export function mount(App: Component) {
  const scheme = matchMedia("(prefers-color-scheme: dark)")
  const applyTheme = () => document.documentElement.classList.toggle("dark", scheme.matches)
  applyTheme()
  scheme.addEventListener("change", applyTheme)
  createApp(App).component("Icon", DropIcon).mount("#app")
}
