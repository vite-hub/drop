import { isDropLink } from "#shared/app-link"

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
  void import("~/lib/app-link-offer.client").then(({ offerAppLink }) => {
    if (location.href === href) nuxtApp.runWithContext(() => offerAppLink(href))
  })
})
