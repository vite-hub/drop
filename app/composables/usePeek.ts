import type { DropPeek, DropPeeks, DropSummary } from "#shared/types"

type PreviewItem = Pick<DropSummary, "id" | "updatedAt" | "kind" | "items" | "thumbnail">

const BATCH = 90

const peeks = () => useState<Record<string, DropPeek | null>>("drop-peeks", () => ({}))
const keyOf = (drop: PreviewItem) => `${drop.id}@${drop.updatedAt}`
let waiting = new Map<string, string>()
const inFlight = new Set<string>()

function needsPeek({ kind, items, thumbnail }: PreviewItem) {
  if (kind === "image") return !thumbnail
  if (kind === "folder") return items !== 0
  return kind === "markdown" || kind === "html" || kind === "board"
}

async function flush() {
  const asked = waiting
  waiting = new Map()
  const store = peeks()
  for (const key of asked.values()) inFlight.add(key)
  const ids = [...asked.keys()]
  for (let offset = 0; offset < ids.length; offset += BATCH) {
    const batch = ids.slice(offset, offset + BATCH)
    const found = await $fetch<DropPeeks>("/api/drops/peeks", { query: { ids: batch.join(",") } }).catch(
      (error: unknown) => {
        reportClientError("peeks", error)
        return null
      },
    )
    for (const id of batch) {
      const key = asked.get(id)!
      inFlight.delete(key)
      if (found) store.value[key] = found[id] ?? null
    }
  }
}

export function usePeek(drop: () => PreviewItem) {
  const store = peeks()
  if (import.meta.client)
    watch(
      () => (needsPeek(drop()) ? keyOf(drop()) : null),
      (key) => {
        if (!key || key in store.value || inFlight.has(key)) return
        if (!waiting.size) void nextTick(flush)
        waiting.set(drop().id, key)
      },
      { immediate: true },
    )
  return computed(() => store.value[keyOf(drop())])
}
