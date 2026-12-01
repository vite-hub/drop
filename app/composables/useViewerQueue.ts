import type { FrameMessage } from "#shared/frame-messages"
import { type QueueTask, readTyped, taskSelector } from "#shared/queue"
import type { DropComment, DropDetail, QuizAnswer } from "#shared/types"
import type { useViewerQuiz } from "~/composables/useViewerQuiz"

type QueueMessage = Extract<FrameMessage, { type: "queue" | "queue-key" | "queue-pick" }>
export type QueueKey = Extract<QueueMessage, { type: "queue-key" }>["key"]

export type TaskDecision =
  | { kind: "open" }
  | { kind: "done"; note?: string }
  | { kind: "option"; key: string; label: string; note?: string }

export const isTaskComment = (comment: DropComment) =>
  comment.kind === "text" && comment.selector.startsWith(".drop-task[data-quiz-id=")

export function useViewerQueue(options: {
  drop: Ref<DropDetail>
  comments: Ref<DropComment[]>
  quiz: ReturnType<typeof useViewerQuiz>
  send: (message: Record<string, unknown>) => void
  key: (key: QueueKey, extra: { n?: number; text?: string }) => void
}) {
  const { drop, quiz } = options
  const state = injectDrop()!
  const tasks = shallowRef<QueueTask[]>([])
  const at = ref(0)
  const typed = ref("")
  const history: { id: string; before: string[] }[] = []
  const summary = computed(() => tasks.value.length > 0 && at.value >= tasks.value.length)
  const task = computed(() => (summary.value ? undefined : tasks.value[at.value]))

  watch(
    () => drop.value.link,
    () => {
      tasks.value = []
      at.value = 0
      history.length = 0
    },
  )

  function decision(item: QueueTask): TaskDecision {
    const answer: QuizAnswer | undefined = quiz.decision(item.id)
    const note = answer?.note?.trim() || undefined
    const key = answer?.choice[0]
    if (!key) return { kind: "open" }
    if (key === "done") return { kind: "done", ...(note ? { note } : {}) }
    return { kind: "option", key, label: item.options[Number(key) - 1] ?? `Option ${key}`, ...(note ? { note } : {}) }
  }

  const selectors = computed(() => new Map(tasks.value.map((item) => [taskSelector(item.id), item.id])))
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

  const match = computed(() => (task.value ? readTyped(typed.value, task.value.options).option : null))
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

  function decide(item: QueueTask, choice: string[]) {
    const before = quiz.decision(item.id)?.choice ?? []
    if (before.join() === choice.join()) return
    history.push({ id: item.id, before: [...before] })
    quiz.answer({ id: item.id, kind: "task", choice, correct: null })
  }
  function pick(key: string, item = task.value) {
    if (!item || Number(key) > item.options.length) return
    const now = decision(item)
    decide(item, now.kind === "option" && now.key === key ? [] : [key])
  }
  function done(item = task.value) {
    if (!item) return
    decide(item, decision(item).kind === "done" ? [] : ["done"])
  }
  function clear(item = task.value) {
    if (item) decide(item, [])
  }
  function undo() {
    const last = history.pop()
    const item = last && tasks.value.find((other) => other.id === last.id)
    if (!last || !item) return false
    quiz.answer({ id: item.id, kind: "task", choice: last.before, correct: null })
    open(item.id)
    return true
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
    if (!item) return
    const read = readTyped(body, item.options)
    if (!read.comment && !files.length) {
      if (read.option) pick(read.option, item)
      else if (decision(item).kind === "open") done(item)
      return
    }
    if (read.option && decision(item).kind !== "option") decide(item, [read.option])
    const sent = await addTaskComment(item, read.option ? read.comment : body.trim(), files, mentions)
    if ("error" in sent) throw new Error(sent.error)
  }

  const note = (body: string, files: File[], mentions: string[]) =>
    state.addComment({ kind: "page", selector: "", ox: 0, oy: 0, ow: 0, oh: 0 }, body, files, mentions)

  function receive(message: QueueMessage) {
    if (message.type === "queue") {
      const first = tasks.value.length === 0
      tasks.value = message.tasks
      if (first) {
        const start = message.tasks.findIndex((item) => decision(item).kind === "open" && !threadsOf(item).length)
        at.value = start === -1 ? 0 : start
      } else go(at.value)
      return show()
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
    tasks,
    at,
    task,
    summary,
    typed,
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
    note,
    receive,
  }
}

export type ViewerQueue = ReturnType<typeof useViewerQueue>
