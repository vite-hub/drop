import type { NuxtApp } from "#app"

const FRESH = 120_000
const LIMIT = 24
type Entry = { data?: unknown; expires: number; loading?: Promise<void>; renewing?: boolean }
const held = new Map<string, Entry>()
let sessionChanges = 0

export function clearPrefetched() {
  held.clear()
}

export async function duringSessionChange<T>(change: () => T | PromiseLike<T>) {
  sessionChanges++
  clearPrefetched()
  try {
    return await change()
  } finally {
    sessionChanges--
  }
}

export function prefetchedDropKey(key: string, folder?: string) {
  return JSON.stringify([key, folder ?? null])
}

function keep(key: string, entry: Entry) {
  held.delete(key)
  const oldest = held.keys().next().value
  if (held.size >= LIMIT && oldest !== undefined) held.delete(oldest)
  held.set(key, entry)
}

export function holdPrefetched(key: string, data: unknown) {
  if (!sessionChanges && data !== undefined) keep(key, { data, expires: Date.now() + FRESH })
}

export async function prefetch(key: string, load: () => Promise<unknown>, renew = false): Promise<unknown> {
  if (sessionChanges) return
  const now = Date.now()
  for (const [cachedKey, entry] of held) if (now >= entry.expires) held.delete(cachedKey)
  const holding = held.get(key)
  if (holding && renew && !holding.renewing && holding.data !== undefined && holding.expires - now < FRESH / 2) {
    holding.renewing = true
    await load().then(
      (data) => !sessionChanges && Object.assign(holding, { data, expires: Date.now() + FRESH }),
      () => {},
    )
    holding.renewing = false
    return holding.data
  }
  if (holding) {
    await holding.loading
    return holding.data
  }
  const entry: Entry = { expires: now + FRESH }
  keep(key, entry)
  entry.loading = (async () => {
    try {
      entry.data = await load()
    } catch {
      if (held.get(key) === entry) held.delete(key)
    }
  })()
  await entry.loading
  return entry.data
}

function take(key: string) {
  const entry = held.get(key)
  held.delete(key)
  return entry && Date.now() < entry.expires ? entry.data : undefined
}

export async function takePrefetched<T>(key: string) {
  await held.get(key)?.loading
  // SAFETY: the entry holds what the request for this key returned, so it is the type the caller reads.
  return take(key) as T | undefined
}

export function prefetchedData(onHit?: (data: unknown) => void, cacheKey = (key: string) => key) {
  return (key: string, nuxtApp: NuxtApp, context: { cause: string }) => {
    if (nuxtApp.isHydrating) return nuxtApp.payload.data[key]
    if (context.cause !== "initial") return undefined
    const data = take(cacheKey(key))
    if (data !== undefined) onHit?.(data)
    // SAFETY: the entry holds what the same request for this key returned, so it is the type the caller reads.
    return data as never
  }
}
