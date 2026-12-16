import { forgetInboxCopy } from "../lib/inbox-storage.client"
async function register() {
  const { default: reader } = await import("../lib/inbox-reader.client.ts?worker&url")
  const url = new URL("/inbox-sw.js", location.origin)
  url.searchParams.set("reader", reader)
  await navigator.serviceWorker.register(url, { scope: "/inbox" })
}

export default defineNuxtPlugin(() => {
  const { account } = useInboxDelivery()
  const { status } = useMe()
  watch(
    [account, status],
    ([current, state]) => {
      if (state === "success") void forgetInboxCopy(current)
    },
    { immediate: true },
  )
  if (!import.meta.dev && "serviceWorker" in navigator)
    onNuxtReady(() => void register().catch((error) => reportClientError("inbox-worker", error)))
})
