import type { NuxtApp } from "#app"

const FRESH = 120_000
const held = new Map<string, { data: unknown; at: number }>()
const loading = new Set<string>()

export function prefetch(key: string, load: () => Promise<unknown>) {
  const entry = held.get(key)
  if (loading.has(key) || (entry && Date.now() - entry.at < FRESH)) return
  loading.add(key)
  void load()
    .then(
      (data) => held.set(key, { data, at: Date.now() }),
      () => held.delete(key),
    )
    .finally(() => loading.delete(key))
}

function take(key: string) {
  const entry = held.get(key)
  held.delete(key)
  return entry && Date.now() - entry.at < FRESH ? entry.data : undefined
}

export function prefetchedData(onHit?: () => void) {
  return (key: string, nuxtApp: NuxtApp, context: { cause: string }) => {
    if (nuxtApp.isHydrating) return nuxtApp.payload.data[key]
    if (context.cause.startsWith("refresh")) return undefined
    const data = take(key)
    if (data !== undefined) onHit?.()
    // SAFETY: the entry holds what the same request for this key returned, so it is the type the caller reads.
    return data as never
  }
}
