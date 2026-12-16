import type { FetchContext } from "ofetch"
import type { InboxPage } from "#shared/inbox"

const SLOW = 3000

export function useInboxCopy(key: () => string, show: (saved: InboxPage) => void) {
  const { account } = useInboxDelivery()
  const at = ref<number>()
  // Nuxt starts a new key with the rows of the last one, so rows on screen don't mean this key has loaded.
  let shown: string | undefined
  const requests = new WeakMap<object, { owner?: string; key: string }>()
  const hooks = {
    onRequest({ options }: FetchContext) {
      requests.set(options, { owner: account(), key: key() })
    },
    onResponse({ options, response }: FetchContext) {
      const request = requests.get(options)
      if (response?.ok && request && account() === request.owner)
        rememberInbox(request.owner, request.key, response, response._data)
    },
    middleware: [
      async <R>(next: () => Promise<R>, { signal }: { signal: AbortSignal }) => {
        const owner = account()
        const requested = key()
        const session = prefetchedSession()
        const current = () => session() && !signal.aborted && account() === owner && requested === key()
        let waiting = true
        let slow: ReturnType<typeof setTimeout> | undefined
        if (shown !== requested) at.value = undefined
        const showSaved = async () => {
          const saved = await savedInbox(owner, requested)
          if (!saved || !waiting || !current()) return
          if (shown !== requested) {
            shown = requested
            // SAFETY: only the list and conversation readers use this projection with their own versioned cache keys.
            show(saved.value as InboxPage)
          }
          slow = setTimeout(() => current() && (at.value = saved.at), SLOW)
        }
        void showSaved()
        try {
          const value = await next().finally(() => {
            waiting = false
            clearTimeout(slow)
          })
          if (current()) {
            at.value = undefined
            shown = requested
          }
          return value
        } catch (error) {
          const saved = current() ? await savedInbox(owner, requested, error) : undefined
          if (!current()) throw error
          shown = saved && requested
          at.value = saved?.at
          if (!saved) throw error
          // SAFETY: the same projection as above.
          return saved.value as R
        }
      },
    ],
  }
  return { options: hooks, at }
}
