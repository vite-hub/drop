import type { FetchContext } from "ofetch"
import type { InboxPage } from "#shared/inbox"

export function useInboxCopy(key: () => string, show: (saved: InboxPage) => void) {
  const { account } = useInboxDelivery()
  const at = ref<number>()
  let shownKey: string | undefined
  let shownOwner: string | undefined
  const slow = useTimeoutFn((tell: () => void) => tell(), 3000, { immediate: false })
  const requests = new WeakMap<object, { owner?: string; key: string }>()
  const hooks = {
    onRequest({ options }: FetchContext) {
      const timeout = AbortSignal.timeout(25_000)
      options.signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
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
        if (shownOwner !== owner || shownKey !== requested) {
          shownOwner = owner
          shownKey = undefined
          at.value = undefined
        }
        const showSaved = async () => {
          const saved = await savedInbox(owner, requested)
          if (!saved || !waiting || !current()) return
          if (shownKey !== requested) {
            shownKey = requested
            // SAFETY: only the list and conversation readers use this projection with their own versioned cache keys.
            show(saved.value as InboxPage)
          }
          slow.start(() => {
            if (waiting && current()) at.value = saved.at
          })
        }
        void showSaved()
        try {
          const value = await next().finally(() => {
            waiting = false
            if (current()) slow.stop()
          })
          if (current()) {
            at.value = undefined
            shownKey = requested
          }
          return value
        } catch (error) {
          const saved = current() ? await savedInbox(owner, requested, error) : undefined
          if (!current()) throw error
          shownKey = saved && requested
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
