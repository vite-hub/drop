import type { InboxItem } from "#shared/inbox"

const AUTO_DONE_MS = 3000

export type Leaving = { run: number; paused: boolean; duration: number }

type Entry = {
  item: InboxItem
  conversation?: InboxItem[]
  answers?: Set<string>
  dropId?: string
  checking?: boolean
  finishing?: { closing: boolean }
  departed?: boolean
  openedOn: string
  run: number
  left?: number
  since?: number
  timer?: ReturnType<typeof setTimeout>
}

export function inboxAutoDone(options: {
  ms?: number
  pendingItems?: () => InboxItem[]
  confirmAnswers?: (dropId: string) => Promise<boolean>
  done: (item: InboxItem, closing: boolean, conversation?: InboxItem[]) => void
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
    entry.timer = setTimeout(() => void finish(id, false), entry.left)
  }
  const sync = () => {
    for (const [id, entry] of entries) {
      if (paused(id)) stop(entry)
      else go(id, entry)
    }
    publish()
  }
  async function finish(id: string, closing: boolean) {
    const entry = entries.get(id)
    if (!entry) return
    clearTimeout(entry.timer)
    if (entry.dropId && options.confirmAnswers) {
      const run = entry.run
      entry.finishing = { closing }
      entry.timer = undefined
      entry.left = undefined
      publish()
      const confirmed = await options.confirmAnswers(entry.dropId).catch(() => false)
      if (entries.get(id) !== entry || !entry.departed || entry.run !== run) return
      if (!confirmed) {
        entries.delete(id)
        return
      }
    }
    entries.delete(id)
    if (held === id) held = undefined
    publish()
    let thread = entry.conversation
    let representative = entry.item
    if (entry.answers && options.pendingItems) {
      const captured = new Set((thread ?? [entry.item]).map((item) => item.id))
      thread = options.pendingItems().filter((item) => captured.has(item.id))
      if (!thread.length) return
      representative = thread.find((item) => item.id === entry.item.id) ?? thread[0]!
    }
    options.done(representative, entry.finishing?.closing ?? closing, thread)
  }

  return {
    act(item: InboxItem, openedOn = item.id, conversation?: InboxItem[]) {
      const previous = entries.get(item.id)
      if (previous) clearTimeout(previous.timer)
      if (held === item.id) held = undefined
      entries.set(item.id, { item, openedOn, run: 0, conversation })
      if (previous?.left !== undefined) publish()
    },
    clearAnswers(dropId: string) {
      this.forget([...entries].filter(([, entry]) => entry.dropId === dropId).map(([id]) => id))
    },
    answer(item: InboxItem, keys: Set<string>, dropId: string, conversation?: InboxItem[]) {
      const previous = entries.get(item.id)
      if (previous && !previous.answers) return
      this.act(item, item.id, conversation)
      Object.assign(entries.get(item.id)!, { answers: keys, dropId })
    },
    queued(dropId: string, key: string) {
      for (const [id, entry] of entries) {
        if (entry.dropId !== dropId || !entry.answers || entry.answers.has(key)) continue
        entry.answers.add(key)
        clearTimeout(entry.timer)
        entries.set(id, {
          ...entry,
          timer: undefined,
          left: undefined,
          checking: false,
          finishing: undefined,
        })
        if (entry.left !== undefined) publish()
      }
    },
    async settled(key: string) {
      for (const [id, entry] of entries) {
        if (!entry.answers?.delete(key) || entry.answers.size || !entry.dropId) continue
        if (options.confirmAnswers) {
          entry.checking = true
          const confirmed = await options.confirmAnswers(entry.dropId).catch(() => false)
          if (entries.get(id) !== entry) continue
          entry.checking = false
          if (!confirmed) {
            this.forget([id])
            continue
          }
        }
        if (entry.departed) this.leave(entry.openedOn)
      }
    },
    leave(openedOn: string) {
      let changed = false
      for (const [id, entry] of entries) {
        if (entry.openedOn !== openedOn || entry.left !== undefined) continue
        entry.departed = true
        if (entry.checking || entry.answers?.size) continue
        entry.left = ms
        entry.run = ++runs
        go(id, entry)
        changed = true
      }
      if (changed) publish()
    },
    back(id: string) {
      const entry = entries.get(id)
      if (!entry) return
      entry.finishing = undefined
      entry.departed = false
      entry.openedOn = id
      if (entry.left === undefined) return
      stop(entry)
      entry.left = undefined
      if (held === id) held = undefined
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
        if (held === id) held = undefined
        clearTimeout(entries.get(id)?.timer)
        entries.delete(id)
      }
      publish()
    },
    flush(closing: boolean) {
      for (const [id, entry] of entries) {
        if (entry.left !== undefined) void finish(id, closing)
        else if (closing && entry.finishing) entry.finishing.closing = true
        else if (closing && entry.answers) entries.delete(id)
      }
    },
  }
}
