import { ISOLATED_VIEWER_HEADERS, viewerIsolates } from "#shared/server-app"

const RELOADED = "drop-isolation-reload"

export function useServerAppIsolation(runs: () => boolean) {
  if (import.meta.server) {
    const event = useRequestEvent()
    if (!event || !runs()) return
    event.res.headers.append("Vary", "User-Agent")
    if (viewerIsolates(event.req.headers.get("user-agent") ?? ""))
      for (const [name, value] of Object.entries(ISOLATED_VIEWER_HEADERS)) event.res.headers.set(name, value)
    return
  }
  if (!viewerIsolates(navigator.userAgent)) return
  watch(
    runs,
    (needed) => {
      if (!needed || crossOriginIsolated) return sessionStorage.removeItem(RELOADED)
      if (sessionStorage.getItem(RELOADED) === location.href) return
      sessionStorage.setItem(RELOADED, location.href)
      location.reload()
    },
    { immediate: true },
  )
  onScopeDispose(
    useRouter().beforeEach((to, from) => {
      if (!crossOriginIsolated || to.path === from.path) return
      void navigateTo(to.fullPath, { external: true })
      return false
    }),
  )
}
