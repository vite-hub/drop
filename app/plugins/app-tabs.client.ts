import { appLinkTarget } from "#shared/app-link"

declare global {
  interface Window {
    launchQueue?: { setConsumer: (consumer: (params: { targetURL?: string }) => void) => void }
  }
}

export default defineNuxtPlugin((nuxtApp) => {
  const appWindow = window.matchMedia(APP_WINDOW)
  let started = false
  let launched: (() => void) | undefined
  async function start() {
    if (started || !appWindow.matches) return
    started = true
    const { useAppTabs } = await import("~/composables/useAppTabs")
    void nuxtApp.runWithContext(() => {
      launched = useAppTabs().start()
    })
    const channel = appChannel((message) => {
      if (message.type === "find") channel.send({ type: "here" })
    })
    let first = true
    window.launchQueue?.setConsumer(({ targetURL }) => {
      if (first) launched?.()
      first = false
      const link = targetURL ? new URL(targetURL).searchParams.get("link") : null
      const target = appLinkTarget(link, location.host)
      if (target) channel.send({ type: "opened", href: target.href })
    })
  }
  nuxtApp.hook("app:mounted", start)
  appWindow.addEventListener("change", () => nuxtApp.isHydrating || start())
})
