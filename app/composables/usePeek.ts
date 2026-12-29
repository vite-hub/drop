import type { DropPeek, DropPeeks, DropSummary } from "#shared/types"

type PreviewItem = Pick<DropSummary, "id" | "updatedAt" | "kind" | "items" | "thumbnail">

const BATCH = 90

const peeks = () => useState<Record<string, DropPeek | null>>("drop-peeks", () => ({}))
const keyOf = (drop: PreviewItem) => `${drop.id}@${drop.updatedAt}`
interface PreviewRequest {
  id: string
  key: string
  readers: number
}

let waiting: PreviewRequest[] = []
const pending = new Map<string, PreviewRequest>()

function needsPeek({ kind, items, thumbnail }: PreviewItem) {
  if (kind === "image") return !thumbnail
  if (kind === "folder") return items !== 0
  return kind === "markdown" || kind === "html" || kind === "board"
}

async function flush() {
  const asked = waiting
  waiting = []
  const store = peeks()
  for (let offset = 0; offset < asked.length; offset += BATCH) {
    const batch = asked.slice(offset, offset + BATCH).filter(({ key, readers }) => {
      if (readers) return true
      pending.delete(key)
      return false
    })
    if (!batch.length) continue
    const ids = batch.map(({ id }) => id)
    const found = await $fetch<DropPeeks>("/api/drops/peeks", { query: { ids: ids.join(",") } }).catch(
      (error: unknown) => {
        reportClientError("peeks", error)
        return null
      },
    )
    for (const { id, key } of batch) {
      pending.delete(key)
      if (found) store.value[key] = found[id] ?? null
    }
  }
}

export function usePeek(drop: () => PreviewItem) {
  const store = peeks()
  if (import.meta.client)
    watch(
      () => (needsPeek(drop()) ? keyOf(drop()) : null),
      (key, _, onCleanup) => {
        if (!key || key in store.value) return
        let request = pending.get(key)
        if (!request) {
          request = { id: drop().id, key, readers: 0 }
          pending.set(key, request)
          if (!waiting.length) void nextTick(flush)
          waiting.push(request)
        }
        request.readers++
        onCleanup(() => {
          request.readers--
        })
      },
      { immediate: true },
    )
  return computed(() => store.value[keyOf(drop())])
}
