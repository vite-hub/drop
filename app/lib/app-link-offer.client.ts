import { appLink } from "#shared/app-link"

const FIND_MS = 1000
const OPEN_MS = 3000

export function offerAppLink(href: string) {
  const nuxtApp = useNuxtApp()
  const toast = useToast()
  const router = useRouter()
  let cancelled = false
  const current = () => !cancelled && location.href === href
  const openInApp = () => {
    if (current()) location.assign(appLink(href))
  }
  let found = false
  let timer: ReturnType<typeof setTimeout>
  function cancel() {
    cancelled = true
    clearTimeout(timer)
    window.removeEventListener("focus", offer)
    toast.remove("app-link")
    channel.close()
    stop()
  }
  function offer() {
    if (!current()) return
    toast.add({
      id: "app-link",
      title: "Drop is open as an app",
      duration: 0,
      actions: [{ label: "Open it there", onClick: openInApp }],
    })
  }
  const channel = appChannel((message) => {
    if (!current()) return cancel()
    if (message.type === "here" && !found) {
      found = true
      clearTimeout(timer)
      openInApp()
      timer = setTimeout(() => {
        if (document.hasFocus()) offer()
        else window.addEventListener("focus", offer, { once: true })
      }, OPEN_MS)
    }
    if (message.type === "opened" && message.href === href) {
      cancel()
      window.close()
      setTimeout(() => nuxtApp.runWithContext(() => useNotify().done("Opened in the Drop app")), 500)
    }
  })
  const stop = router.afterEach(() => {
    if (!current()) cancel()
  })
  channel.send({ type: "find" })
  timer = setTimeout(() => found || cancel(), FIND_MS)
}
