import type { NuxtApp } from "#app"

const FRESH = 120_000
const LIMIT = 24
type Entry = { data?: unknown; expires: number; loading?: Promise<void>; renewing?: boolean }
const held = new Map<string, Entry>()
const KEPT = 200
const BLOB_BYTES = 64 * 2 ** 20
const kept = new Map<string, unknown>()
const keptImages = new Map<string, { data: unknown; size: number }>()
let imageBytes = 0
let freshness = new WeakMap<object, { key: string; expires: number }>()
let sessionChanges = 0

export function clearPrefetched() {
  held.clear()
  kept.clear()
  keptImages.clear()
  imageBytes = 0
  freshness = new WeakMap()
}

export function prefetchedSession() {
  const source = freshness
  const active = !sessionChanges
  return () => active && !sessionChanges && source === freshness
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

function keepOffline(key: string, data: unknown) {
  if (sessionChanges || data === undefined) return
  kept.delete(key)
  imageBytes -= keptImages.get(key)?.size ?? 0
  keptImages.delete(key)
  if (
    typeof data === "object" &&
    data !== null &&
    "size" in data &&
    typeof data.size === "number" &&
    "arrayBuffer" in data &&
    typeof data.arrayBuffer === "function"
  ) {
    if (data.size > BLOB_BYTES) return
    keptImages.set(key, { data, size: data.size })
    imageBytes += data.size
    for (const [oldest, image] of keptImages) {
      if (keptImages.size <= KEPT && imageBytes <= BLOB_BYTES) break
      imageBytes -= image.size
      keptImages.delete(oldest)
    }
  } else {
    kept.set(key, snapshot(data) ?? data)
    const oldest = kept.keys().next().value
    if (kept.size > KEPT && oldest !== undefined) kept.delete(oldest)
  }
}

function offlineCopy(key: string, error: unknown) {
  const answered = error instanceof Error && "status" in error && !!error.status
  return navigator.onLine && answered ? undefined : (keptImages.get(key)?.data ?? kept.get(key))
}

export async function readKept<T>(key: string, load: () => Promise<T>): Promise<T> {
  const current = prefetchedSession()
  try {
    const data = await load()
    if (current()) keepOffline(key, data)
    return data
  } catch (error) {
    const copy = current() ? offlineCopy(key, error) : undefined
    if (copy === undefined) throw error
    // SAFETY: the copy is what an earlier load of this key returned, so it is the type the caller reads.
    return copy as T
  }
}

function snapshot(data: unknown) {
  return data !== null && typeof data === "object" ? toRaw(data) : undefined
}

export function carryPrefetched<T extends object>(before: unknown, saved: T): T {
  const raw = snapshot(before)
  const origin = raw && freshness.get(raw)
  if (!sessionChanges && origin) freshness.set(toRaw(saved), origin)
  return saved
}

export function holdPrefetched(key: string, data: unknown) {
  const raw = snapshot(data)
  const origin = raw && freshness.get(raw)
  const now = Date.now()
  if (sessionChanges || !origin || origin.key !== key || origin.expires <= now) return
  const current = held.get(key)
  if (current && current.expires > now && (current.data === undefined || current.expires >= origin.expires)) return
  keep(key, { data: raw, expires: origin.expires })
}

export async function prefetch(key: string, load: () => Promise<unknown>, renew = false): Promise<unknown> {
  if (sessionChanges) return
  const now = Date.now()
  for (const [cachedKey, entry] of held) if (now >= entry.expires) held.delete(cachedKey)
  const holding = held.get(key)
  if (holding && renew && !holding.renewing && holding.data !== undefined && holding.expires - now < FRESH / 2) {
    holding.renewing = true
    await load().then(
      (data) => {
        if (sessionChanges || held.get(key) !== holding) return false
        Object.assign(holding, { data, expires: Date.now() + FRESH })
        keepOffline(key, data)
        return true
      },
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
      if (held.get(key) === entry) keepOffline(key, entry.data)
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
  if (!entry || Date.now() >= entry.expires) return undefined
  const raw = snapshot(entry.data)
  if (raw) freshness.set(raw, { key, expires: entry.expires })
  return entry.data
}

export async function takePrefetched<T>(key: string) {
  await held.get(key)?.loading
  // SAFETY: the entry holds what the request for this key returned, so it is the type the caller reads.
  return take(key) as T | undefined
}

export function prefetchedData(onHit?: (data: unknown) => void, cacheKey = (key: string) => key) {
  return (key: string, nuxtApp: NuxtApp, context: { cause: string }) => {
    if (nuxtApp.isHydrating) {
      const data = nuxtApp.payload.data[key]
      const raw = snapshot(data)
      keepOffline(cacheKey(key), data)
      if (!sessionChanges && raw && !freshness.has(raw)) {
        freshness.set(raw, { key: cacheKey(key), expires: Date.now() + FRESH })
      }
      return data
    }
    if (context.cause !== "initial") return undefined
    const data = take(cacheKey(key))
    if (data !== undefined) onHit?.(data)
    // SAFETY: the entry holds what the same request for this key returned, so it is the type the caller reads.
    return data as never
  }
}

export function prefetchedOptions(
  readKey: () => string,
  onHit?: (data: unknown) => void,
  cacheKey = (key: string) => key,
) {
  return {
    getCachedData: prefetchedData(onHit, cacheKey),
    middleware: [
      async <T>(next: () => Promise<T>, { signal }: { signal: AbortSignal }) => {
        const current = prefetchedSession()
        const requestKey = cacheKey(readKey())
        let result: T
        try {
          result = await next()
        } catch (error) {
          const copy = !signal.aborted && current() ? offlineCopy(requestKey, error) : undefined
          // SAFETY: the copy is what an earlier request for this key returned, so it is the type the caller reads.
          if (copy !== undefined) return copy as T
          throw error
        }
        if (!signal.aborted && current()) {
          keepOffline(requestKey, result)
          const raw = snapshot(result)
          if (raw) freshness.set(raw, { key: requestKey, expires: Date.now() + FRESH })
        }
        return result
      },
    ],
  }
}
