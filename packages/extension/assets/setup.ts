import { DropIcon } from "./iconify-offline"
import { createApp, type Component } from "vue"
import "./main.css"

export function mount(App: Component) {
  createApp(App).component("Icon", DropIcon).mount("#app")
}
