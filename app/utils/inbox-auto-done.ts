import type { InboxItem } from "#shared/inbox"

const AUTO_DONE_MS = 3000

export type Leaving = { run: number; paused: boolean; duration: number }

type Entry = {
  item: InboxItem
  threads: Set<string>
  run: number
  left?: number
  since?: number
  timer?: ReturnType<typeof setTimeout>
}

export function inboxAutoDone(options: {
  ms?: number
  done: (item: InboxItem, threads: ReadonlySet<string>, closing: boolean) => void
  change: (leaving: ReadonlyMap<string, Leaving>) => void
}) {
  const ms = options.ms ?? AUTO_DONE_MS
  const entries = new Map<string, Entry>()
  let held: string | undefined
  let hidden = false
  let runs = 0

  const paused = (id: string) => hidden || held === id
  const publish = () =>
    options.change(
      new Map(
        [...entries].flatMap(([id, entry]) =>
          entry.left === undefined ? [] : [[id, { run: entry.run, paused: paused(id), duration: ms }] as const],
        ),
      ),
    )
  const stop = (entry: Entry) => {
    if (entry.timer === undefined) return
    clearTimeout(entry.timer)
    entry.timer = undefined
    entry.left = Math.max(0, entry.left! - (Date.now() - entry.since!))
  }
  const go = (id: string, entry: Entry) => {
    if (entry.left === undefined || entry.timer !== undefined || paused(id)) return
    entry.since = Date.now()
    // doctor-disable-next-line vueuse/prefer-use-timers -- a plain module so tests drive it with fake timers; the page clears every timer through flush when it unmounts
    entry.timer = setTimeout(() => finish(id, false), entry.left)
  }
  const sync = () => {
    for (const [id, entry] of entries) {
      if (paused(id)) stop(entry)
      else go(id, entry)
    }
    publish()
  }
  function finish(id: string, closing: boolean) {
    const entry = entries.get(id)
    if (!entry) return
    clearTimeout(entry.timer)
    entries.delete(id)
    publish()
    options.done(entry.item, entry.threads, closing)
  }

  return {
    act(item: InboxItem, threadId?: string) {
      const entry = entries.get(item.id) ?? { item, threads: new Set<string>(), run: 0 }
      if (threadId) entry.threads.add(threadId)
      entries.set(item.id, entry)
    },
    leave(id: string) {
      const entry = entries.get(id)
      if (!entry || entry.left !== undefined) return
      entry.left = ms
      entry.run = ++runs
      go(id, entry)
      publish()
    },
    back(id: string) {
      const entry = entries.get(id)
      if (!entry || entry.left === undefined) return
      stop(entry)
      entry.left = undefined
      publish()
    },
    hold(id?: string) {
      held = id
      sync()
    },
    hide(value: boolean) {
      hidden = value
      sync()
    },
    forget(ids: Iterable<string>) {
      for (const id of ids) {
        clearTimeout(entries.get(id)?.timer)
        entries.delete(id)
      }
      publish()
    },
    flush(closing: boolean) {
      for (const [id, entry] of entries) if (entry.left !== undefined) finish(id, closing)
    },
  }
}
