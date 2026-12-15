import type { FetchContext } from "ofetch"

export function useInboxCopy(key: () => string) {
  const { account } = useInboxDelivery()
  const at = ref<number>()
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
      async <T>(next: () => Promise<T>, { signal }: { signal: AbortSignal }) => {
        const owner = account()
        const requested = key()
        const current = prefetchedSession()
        try {
          const value = await next()
          if (!signal.aborted && requested === key() && owner === account()) at.value = undefined
          return value
        } catch (error) {
          if (signal.aborted || !current()) throw error
          const saved = await savedInbox(owner, requested, error)
          if (!saved || !current() || signal.aborted || account() !== owner || requested !== key()) throw error
          at.value = saved.at
          // SAFETY: only the list and conversation readers use this projection with their own versioned cache keys.
          return saved.value as T
        }
      },
    ],
  }
  return { options: hooks, at }
}
