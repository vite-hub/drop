import { createApp } from "vue"
import CaptureProgress from "../components/CaptureProgress.vue"
import theme from "../../../shared/theme.css?inline"
import styles from "../assets/capture.css?inline"

declare const __DROP_E2E__: boolean
declare global {
  var __dropProgressPanel: HTMLElement | undefined
  var __closeDropProgress: (() => void) | undefined
}

export default defineContentScript({
  registration: "runtime",
  matches: [],
  main() {
    globalThis.__closeDropProgress?.()
    const host = document.createElement("drop-capture")
    const root = host.attachShadow({ mode: __DROP_E2E__ ? "open" : "closed" })
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(theme.replaceAll(":root", "aside") + styles)
    root.adoptedStyleSheets = [sheet]
    const panel = document.createElement("aside")
    panel.classList.toggle("dark", matchMedia("(prefers-color-scheme: dark)").matches)
    panel.ariaLabel = "Drop capture"
    panel.popover = "manual"
    root.append(panel)
    document.documentElement.append(host)
    const app = createApp(CaptureProgress, { onClose: close })
    function close() {
      app.unmount()
      host.remove()
      globalThis.__dropProgressPanel = undefined
      globalThis.__closeDropProgress = undefined
    }
    globalThis.__closeDropProgress = close
    app.mount(panel)
    globalThis.__dropProgressPanel = panel
    panel.showPopover()
  },
})
