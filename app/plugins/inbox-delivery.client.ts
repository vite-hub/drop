import type { InboxPage } from "#shared/inbox"
import { forgetInboxCopy } from "../lib/inbox-storage.client"
async function register() {
  const { default: reader } = await import("../lib/inbox-reader.client.ts?worker&url")
  const url = new URL("/inbox-sw.js", location.origin)
  url.searchParams.set("reader", reader)
  await navigator.serviceWorker.register(url, { scope: "/inbox" })
}

export default defineNuxtPlugin(() => {
  const { account, lists } = useInboxDelivery()
  const { status } = useMe()
  const route = useRoute()
  watch(
    account,
    (owner, _, cleanup) => {
      if (!owner || route.path === "/inbox" || [...lists.keys()].some((key) => key() === keys.inbox)) return
      const request = new AbortController()
      cleanup(() => request.abort())
      void $fetch<InboxPage>("/api/inbox", {
        query: { includeSent: "1", view: "pending" },
        signal: request.signal,
        retry: 0,
        timeout: 10_000,
        onResponse({ response }) {
          if (owner === account() && !request.signal.aborted && route.path !== "/inbox")
            rememberInbox(owner, keys.inbox, response, response._data)
        },
      }).catch(() => undefined)
    },
    { immediate: true },
  )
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
