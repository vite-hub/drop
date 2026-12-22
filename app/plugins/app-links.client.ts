import { appLink, isDropLink } from "#shared/app-link"

const FIND_MS = 1000
const OPEN_MS = 3000

export default defineNuxtPlugin((nuxtApp) => {
  const [load] = performance.getEntriesByType("navigation")
  const fromOutside =
    history.length === 1 &&
    !document.referrer &&
    !window.opener &&
    window.top === window &&
    load instanceof PerformanceNavigationTiming &&
    load.type === "navigate"
  if (!fromOutside || !isDropLink(location.pathname) || !opensAppLinks() || window.matchMedia(APP_WINDOW).matches)
    return
  if (!useOpenLinksInApp().value) return

  const { href } = location
  const openInApp = () => location.assign(appLink(href))
  let found = false
  let opened = false
  function offer() {
    if (opened) return
    void nuxtApp.runWithContext(() =>
      useToast().add({
        id: "app-link",
        title: "Drop is open as an app",
        duration: 0,
        actions: [{ label: "Open it there", onClick: openInApp }],
      }),
    )
  }
  const channel = appChannel((message) => {
    if (message.type === "here" && !found) {
      found = true
      openInApp()
      setTimeout(() => {
        if (document.hasFocus()) offer()
        else window.addEventListener("focus", offer, { once: true })
      }, OPEN_MS)
    }
    if (message.type === "opened" && message.href === href) {
      opened = true
      channel.close()
      window.close()
      setTimeout(() => nuxtApp.runWithContext(() => useNotify().done("Opened in the Drop app")), 500)
    }
  })
  channel.send({ type: "find" })
  setTimeout(() => found || channel.close(), FIND_MS)
})
