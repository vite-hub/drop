import type { FrameMessage } from "#shared/frame-messages"
import type { DropDetail, QuizAnswer, QuizResult, QuizSaved } from "#shared/types"

type QuizMessage = Extract<FrameMessage, { type: "comark-quiz:ready" | "comark-quiz:answer" }>
type SaveOutcome = "applied" | "superseded" | "failed"

export function useViewerQuiz(
  drop: Ref<DropDetail>,
  send: (message: Record<string, unknown>) => void,
  readOnly = () => false,
) {
  const notify = useNotify()
  const answers = new Map<string, QuizAnswer>()
  const results = new Map<string, QuizResult>()
  const sequences = new Map<string, number>()
  const confirmed = new Map<string, { sequence: number; saved: QuizSaved }>()
  const pendingNotes = new Map<string, Promise<SaveOutcome>>()
  const failedPolls = new Set<string>()
  let issuedAt = 0
  let session = crypto.randomUUID()
  let shown: string[] = []
  const revision = shallowRef(0)
  watch(
    () => drop.value.link,
    () => {
      answers.clear()
      results.clear()
      sequences.clear()
      confirmed.clear()
      pendingNotes.clear()
      failedPolls.clear()
      session = crypto.randomUUID()
      revision.value++
    },
  )

  function push() {
    revision.value++
    if (readOnly()) {
      send({
        type: "comark-quiz:state",
        detail: { answers: {}, results: {}, voting: { open: false, notice: "Voting opens on the published version" } },
      })
      return
    }
    const saved = drop.value.quiz
    const answer = (id: string) => answers.get(id) ?? saved?.answers[id]
    const result = (id: string) => results.get(id) ?? saved?.results[id]
    send({
      type: "comark-quiz:state",
      detail: {
        answers: Object.fromEntries(
          shown.flatMap((id) => {
            const value = answer(id)
            if (!value) return []
            const { choice, correct, note } = value
            return [[id, { choice: [...choice], correct, ...(note === undefined ? {} : { note }) }]]
          }),
        ),
        results: Object.fromEntries(
          shown.flatMap((id) => {
            const value = result(id)
            if (!value) return []
            const { counts, total, voters } = value
            const faces =
              voters && Object.entries(voters).map(([key, list]) => [key, list.map((voter) => ({ ...voter }))])
            return [[id, { counts: { ...counts }, total, ...(faces ? { voters: Object.fromEntries(faces) } : {}) }]]
          }),
        ),
        voting: saved
          ? { open: true }
          : {
              open: false,
              notice: drop.value.trashedAt === null ? "Sign in to vote" : "Voting is closed in the Trash",
            },
      },
    })
  }
  watch(readOnly, push)

  function actionTime() {
    issuedAt = Math.max(issuedAt + 1, Math.round((performance.timeOrigin + performance.now()) * 1000))
    return issuedAt
  }

  async function save(
    answer: Extract<QuizMessage, { type: "comark-quiz:answer" }>["detail"],
    time: number,
  ): Promise<SaveOutcome> {
    const { id: dropId, version } = drop.value
    const before = drop.value.quiz?.answers[answer.id]
    const sequence = (sequences.get(answer.id) ?? 0) + 1
    sequences.set(answer.id, sequence)
    const order = { session, sequence, issuedAt: time }
    const current = () => session === order.session && sequences.get(answer.id) === sequence
    failedPolls.delete(answer.id)
    answers.set(answer.id, shownAnswer(answer))
    revision.value++
    try {
      const pendingNote = pendingNotes.get(answer.id)
      if (pendingNote) await pendingNote
      if (session !== order.session) return "failed"
      const saved = await $fetch<QuizSaved>(`/api/drops/${dropId}/answers`, {
        method: "POST",
        query: { v: version },
        body: { ...answer, order },
      })
      if (session !== order.session) return "failed"
      const outcome = saved.applied === false ? "superseded" : "applied"
      if (sequence <= (confirmed.get(answer.id)?.sequence ?? 0)) return outcome
      confirmed.set(answer.id, { sequence, saved })
      if (!current() && !failedPolls.has(answer.id)) return outcome
      answers.set(answer.id, saved.answer)
      if (saved.results) results.set(answer.id, saved.results)
      else results.delete(answer.id)
      push()
      return outcome
    } catch (error) {
      if (!current()) return "failed"
      if (answer.kind === "poll") {
        failedPolls.add(answer.id)
        const saved = confirmed.get(answer.id)?.saved
        answers.set(
          answer.id,
          saved?.answer ?? before ?? { choice: [], correct: null, ...(answer.note === undefined ? {} : { note: "" }) },
        )
        if (saved?.results) results.set(answer.id, saved.results)
        else results.delete(answer.id)
      }
      notify.fail("Couldn't save your answer", error)
      push()
      return "failed"
    }
  }

  function receive(message: QuizMessage) {
    if (message.type === "comark-quiz:ready") {
      shown = message.detail.ids
      return push()
    }
    void submitAnswer(message.detail)
  }

  function submitAnswer(answer: Extract<QuizMessage, { type: "comark-quiz:answer" }>["detail"], time = actionTime()) {
    if (readOnly()) return
    if (drop.value.quiz) {
      const saving = save(answer, time)
      if (answer.kind === "poll" && answer.note !== undefined) {
        pendingNotes.set(answer.id, saving)
        void saving.finally(() => {
          if (pendingNotes.get(answer.id) === saving) pendingNotes.delete(answer.id)
        })
      }
      return saving
    }
    if (answer.kind !== "poll") answers.set(answer.id, shownAnswer(answer))
    push()
  }

  return {
    receive,
    answer: submitAnswer,
    actionTime,
    decision(id: string): QuizAnswer | undefined {
      void revision.value
      return answers.get(id) ?? drop.value.quiz?.answers[id]
    },
  }
}

const shownAnswer = (answer: Extract<QuizMessage, { type: "comark-quiz:answer" }>["detail"]): QuizAnswer => ({
  choice: answer.choice,
  correct: answer.correct,
  ...(answer.kind === "poll" && answer.note !== undefined ? { note: answer.note } : {}),
})
