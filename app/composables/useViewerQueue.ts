import type { CommentUser } from "vite-hub/comments/client"
import type { FrameMessage } from "#shared/frame-messages"
import { type HandledTask, type QueueHistoryPage, type QueueTask, readTyped, taskSelector } from "#shared/queue"
import type { DropComment, DropDetail } from "#shared/types"
import type { useViewerQuiz } from "~/composables/useViewerQuiz"

type QueueMessage = Extract<FrameMessage, { type: "queue" | "queue-key" | "queue-pick" | "queue-at" }>
export type QueueKey = Extract<QueueMessage, { type: "queue-key" }>["key"]

export type TaskDecision =
  | { kind: "open" }
  | { kind: "done"; note?: string }
  | { kind: "option"; key: string; label: string; note?: string }

export const isTaskComment = (comment: DropComment) =>
  comment.kind === "text" && comment.selector.startsWith(".drop-task[data-quiz-id=")

type TaskDraft = {
  body: string
  commentOnly: boolean
  files: File[]
  mentions: string[]
  people: Map<string, CommentUser>
  sending: boolean
  error?: string
}

function emptyDraft() {
  return reactive<TaskDraft>({
    body: "",
    commentOnly: false,
    files: [],
    mentions: [],
    people: new Map(),
    sending: false,
  })
}

export function useViewerQueue(options: {
  drop: Ref<DropDetail>
  comments: Ref<DropComment[]>
  quiz: ReturnType<typeof useViewerQuiz>
  canDecide: () => boolean
  latest: () => boolean
  start?: () => unknown
  send: (message: Record<string, unknown>) => void
  key: (key: QueueKey, extra: { n?: number; text?: string }) => void
}) {
  const { drop, quiz } = options
  const state = injectDrop()!
  const ready = ref(false)
  const tasks = shallowRef<QueueTask[]>([])
  const handled = shallowRef<HandledTask[]>([])
  const nextOffset = ref<number | null>(0)
  const historyLoading = ref(false)
  const historyError = ref<"stale" | "retry" | null>(null)
  let historyRequest: AbortController | undefined
  const at = ref(0)
  const drafts = new Map<string, ReturnType<typeof emptyDraft>>()
  const history: { id: string; before: string[] }[] = []
  const pending = new Map<string, Promise<boolean>>()
  const summary = computed(() => ready.value && at.value >= tasks.value.length)
  const task = computed(() => (summary.value ? undefined : tasks.value[at.value]))
  const draft = computed(() => {
    const id = task.value?.id
    if (!id) return undefined
    let value = drafts.get(id)
    if (!value) drafts.set(id, (value = emptyDraft()))
    return value
  })
  const notesUnsent = ref(false)
  const unsent = () =>
    notesUnsent.value || [...drafts.values()].some((value) => value.sending || value.body.trim() || value.files.length)

  async function searchPeople(query: string, search: (query: string) => Promise<CommentUser[]>) {
    const current = draft.value
    const people = await search(query)
    for (const person of people) current?.people.set(person.id, person)
    return people
  }

  watch([() => drop.value.link, () => drop.value.version], ([link], [previousLink]) => {
    ready.value = false
    tasks.value = []
    handled.value = []
    nextOffset.value = 0
    historyError.value = null
    at.value = 0
    if (link === previousLink) return
    history.length = 0
    pending.clear()
    drafts.clear()
  })

  function decision(item: QueueTask | HandledTask): TaskDecision {
    const historical = "answer" in item
    const answer = historical ? item.answer : quiz.decision(item.id)
    const note = answer?.note?.trim() || undefined
    const key = answer?.choice[0]
    if (!key) return { kind: "open" }
    if (key === "done") return { kind: "done", ...(note ? { note } : {}) }
    const label = historical
      ? (item.answer?.pickedLabel ?? "Option label unavailable")
      : (item.options[Number(key) - 1] ?? `Option ${key}`)
    return { kind: "option", key, label, ...(note ? { note } : {}) }
  }

  async function loadHandled() {
    if (
      !summary.value ||
      !options.latest() ||
      historyRequest ||
      nextOffset.value === null ||
      historyError.value === "stale"
    )
      return
    const { id, version } = drop.value
    const offset = nextOffset.value
    const request = new AbortController()
    historyRequest = request
    historyLoading.value = true
    historyError.value = null
    try {
      while (!request.signal.aborted) {
        const found = await $fetch<QueueHistoryPage>(`/api/drops/${id}/queue-history`, {
          query: { version, offset },
          signal: request.signal,
        })
        if (request.signal.aborted) return
        if (found.scanning) continue
        handled.value = [...handled.value, ...found.tasks]
        nextOffset.value = found.nextOffset
        return
      }
    } catch (error) {
      if (!request.signal.aborted) {
        historyError.value = error instanceof Error && "status" in error && error.status === 409 ? "stale" : "retry"
      }
    } finally {
      if (historyRequest === request) {
        historyRequest = undefined
        historyLoading.value = false
      }
    }
  }
  watch([summary, options.latest, () => drop.value.link, () => drop.value.version], ([on, latest], _, cleanup) => {
    if (!on || !latest) return
    if (nextOffset.value === 0) void loadHandled()
    cleanup(() => {
      historyRequest?.abort()
      historyRequest = undefined
      historyLoading.value = false
    })
  })

  const selectors = computed(
    () => new Map([...tasks.value, ...handled.value].map((item) => [taskSelector(item.id), item.id])),
  )
  const threads = computed(() => {
    const byTask = new Map<string, DropComment[]>()
    for (const entry of options.comments.value) {
      const id = isTaskComment(entry) ? selectors.value.get(entry.selector) : undefined
      if (id) byTask.set(id, [...(byTask.get(id) ?? []), entry])
    }
    for (const list of byTask.values()) list.sort((a, b) => a.createdAt - b.createdAt)
    return byTask
  })
  const threadsOf = (item: QueueTask) => threads.value.get(item.id) ?? []
  const notes = computed(() =>
    options.comments.value
      .filter((entry) => entry.kind === "page" && !entry.page && !entry.resolved)
      .sort((a, b) => a.createdAt - b.createdAt),
  )

  const match = computed(() =>
    options.canDecide() && task.value && !draft.value?.commentOnly
      ? readTyped(draft.value?.body ?? "", task.value.options).option
      : null,
  )
  function show() {
    const current = task.value
    const picked = current ? decision(current) : undefined
    options.send({
      type: "queue-show",
      id: current?.id ?? null,
      picked: picked?.kind === "option" ? picked.key : null,
      match: match.value,
    })
  }
  watch([task, match, () => task.value && decision(task.value)], show, { deep: true })

  function go(index: number) {
    at.value = Math.max(0, Math.min(index, tasks.value.length))
  }
  const next = () => go(at.value + 1)
  const prev = () => go(at.value - 1)
  const open = (id: string) => go(tasks.value.findIndex((item) => item.id === id))

  function removeHistory(entry: (typeof history)[number]) {
    const index = history.indexOf(entry)
    if (index >= 0) history.splice(index, 1)
  }
  function save(item: QueueTask, change: (time: number) => Promise<boolean>) {
    const previous = pending.get(item.id)
    const link = drop.value.link
    const time = quiz.actionTime()
    const saving = (async () => {
      if (previous) await previous
      return link === drop.value.link && options.canDecide() && (await change(time))
    })()
    pending.set(item.id, saving)
    return saving.finally(() => {
      if (pending.get(item.id) === saving) pending.delete(item.id)
    })
  }
  function decide(item: QueueTask, choice: string[] | ((before: string[]) => string[])) {
    if (!options.canDecide()) return Promise.resolve(false)
    const entry: (typeof history)[number] = { id: item.id, before: [] }
    history.push(entry)
    return save(item, async (time) => {
      const before = quiz.decision(item.id)?.choice ?? []
      const desired = typeof choice === "function" ? choice(before) : choice
      entry.before = [...before]
      if (before.join() === desired.join()) {
        removeHistory(entry)
        return true
      }
      const outcome = await quiz.answer({ id: item.id, kind: "task", choice: desired, correct: null }, time)
      if (outcome === "superseded") removeHistory(entry)
      return outcome === "applied" || outcome === "superseded"
    }).then((saved) => {
      if (!saved) removeHistory(entry)
      return saved
    })
  }
  function pick(key: string, item = task.value) {
    if (!item || !/^[1-9]\d*$/.test(key) || Number(key) > item.options.length) return
    void decide(item, (before) => (before[0] === key ? [] : [key]))
  }
  function done(item = task.value) {
    if (!item) return
    void decide(item, (before) => (before[0] === "done" ? [] : ["done"]))
  }
  function clear(item = task.value) {
    if (item) void decide(item, [])
  }
  async function undo() {
    if (!options.canDecide() || pending.size) return false
    const last = history.at(-1)
    const item = last && tasks.value.find((other) => other.id === last.id)
    if (!last || !item) return false
    open(item.id)
    const saved = await save(item, async (time) => {
      const outcome = await quiz.answer({ id: item.id, kind: "task", choice: last.before, correct: null }, time)
      if (outcome === "superseded") removeHistory(last)
      return outcome === "applied"
    })
    if (saved) removeHistory(last)
    return saved
  }

  async function addTaskComment(item: QueueTask, body: string, files: File[], mentions: string[]) {
    const latest = threadsOf(item).findLast((thread) => !thread.resolved && !thread.delivery)
    if (latest) return state.addReply(latest.id, body, files, mentions)
    return state.addComment(
      {
        kind: "text",
        selector: taskSelector(item.id),
        quote: item.title,
        label: `task ${item.id}`,
        ox: 0,
        oy: 0,
        ow: 0,
        oh: 0,
      },
      body,
      files,
      mentions,
    )
  }

  async function submit(body: string, files: File[], mentions: string[]) {
    const item = task.value
    const sentDraft = draft.value
    if (!item || !sentDraft || sentDraft.sending) return
    sentDraft.sending = true
    sentDraft.error = undefined
    try {
      const allowed = options.canDecide() && !sentDraft.commentOnly
      const read = allowed ? readTyped(body, item.options) : { option: null, comment: body.trim() }
      const hasComment = Boolean(read.comment || files.length)
      const choice = read.option
        ? [read.option]
        : allowed && !hasComment && decision(item).kind === "open"
          ? ["done"]
          : undefined
      const [saved, posted] = await Promise.allSettled([
        choice ? decide(item, choice) : true,
        hasComment ? addTaskComment(item, read.comment, files, mentions) : undefined,
      ])
      if (posted.status === "rejected") throw posted.reason
      if (posted.value && "error" in posted.value) throw new Error(posted.value.error)
      const decisionFailed = saved.status === "rejected" || !saved.value
      if (hasComment || !decisionFailed) {
        Object.assign(sentDraft, {
          body: decisionFailed ? (read.option ?? "") : "",
          commentOnly: false,
          files: [],
          mentions: [],
        })
        sentDraft.people.clear()
      }
      if (decisionFailed) throw new Error("Couldn't save your decision. Try again.")
    } catch (problem) {
      sentDraft.error = problem instanceof Error ? problem.message : "Couldn't send. Try again."
    } finally {
      sentDraft.sending = false
    }
  }

  const note = (body: string, files: File[], mentions: string[]) =>
    state.addComment({ kind: "page", selector: "", ox: 0, oy: 0, ow: 0, oh: 0 }, body, files, mentions)

  function receive(message: QueueMessage) {
    if (message.type === "queue") {
      const first = !ready.value
      tasks.value = message.tasks
      ready.value = true
      if (first) {
        const wanted = message.tasks.findIndex((item) => item.id === options.start?.())
        const start =
          wanted === -1
            ? message.tasks.findIndex((item) => decision(item).kind === "open" && !threadsOf(item).length)
            : wanted
        at.value = start === -1 ? 0 : start
      } else go(at.value)
      return show()
    }
    if (message.type === "queue-at") {
      if (message.id === null) return go(tasks.value.length)
      if (tasks.value.some((item) => item.id === message.id)) open(message.id)
      return
    }
    if (message.type === "queue-pick") {
      const item = tasks.value.find((other) => other.id === message.id)
      if (item) pick(message.key, item)
      return
    }
    options.key(message.key, { n: message.n, text: message.text })
  }

  const counts = computed(() => {
    const all = tasks.value.map((item) => ({ item, decision: decision(item), comments: threadsOf(item) }))
    return {
      decided: all.filter((entry) => entry.decision.kind !== "open").length,
      commented: all.filter((entry) => entry.decision.kind === "open" && entry.comments.length).length,
      skipped: all.filter((entry) => entry.decision.kind === "open" && !entry.comments.length).length,
      all,
    }
  })

  return {
    ready,
    tasks,
    handled,
    historyLoading,
    historyError,
    nextOffset,
    loadHandled,
    at,
    task,
    summary,
    draft,
    match,
    notes,
    counts,
    decision,
    threadsOf,
    go,
    next,
    prev,
    open,
    pick,
    done,
    clear,
    undo,
    submit,
    searchPeople,
    note,
    receive,
    unsent,
    notesUnsent,
  }
}

export type ViewerQueue = ReturnType<typeof useViewerQueue>
