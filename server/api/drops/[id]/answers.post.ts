import { defineValidatedHandler, HTTPError } from "h3"
import { requireRateLimit } from "vite-hub/rate-limit"
import { MAX_QUEUE_TASKS, MAX_QUIZ_BLOCKS, QuizAnswerRequest } from "#shared/quiz"
import type { QuizSaved } from "#shared/types"
import { answerable, quizBlocks, quizResults, recordAnswer } from "../../../utils/answers"
import { expiredLink, findDropAt, permissions, readText, waitingForReview } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { logDrop } from "../../../utils/logs"
import { renderMarkdownCached } from "../../../utils/markdown-document"
import { queueTasks } from "../../../utils/markdown-queue"
import { routeId } from "../../../utils/params"

export default defineValidatedHandler({
  validate: { body: QuizAnswerRequest },
  async handler(event): Promise<QuizSaved> {
    const who = await requireIdentity(event)
    const version = Number(event.url.searchParams.get("v")) || undefined
    const drop = await findDropAt(await routeId(event), version, event)
    if (waitingForReview(drop, who))
      throw new HTTPError({ status: 403, statusText: "Waiting for review", data: { shareReview: "pending" } })
    if (expiredLink(drop, who))
      throw new HTTPError({ status: 410, statusText: "This drop expired after nobody opened it for a while." })
    if (!drop || !permissions(drop, who).view)
      throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
    if (!answerable(drop, who) || !drop.blobKey)
      throw new HTTPError({ status: 403, statusText: "Only people answer, on a Markdown doc that isn't in the Trash." })
    const answer = await event.req.json()
    const limitKey = `${drop.id}:${who.userId}`
    if (answer.kind === "task")
      await requireRateLimit(event, "queue-decision", { key: limitKey, limit: 120, window: "1m" })
    else await requireRateLimit(event, "quiz-answer", { key: limitKey, limit: 30, window: "1m" })
    const key = drop.blobKey
    const { html } = await renderMarkdownCached(key, () => readText(key), event)
    const block = quizBlocks(html).get(answer.id)
    if (
      block?.kind !== answer.kind ||
      drop.decisions?.some((decision) => decision.id === answer.id) ||
      (answer.kind !== "recall" && answer.choice.some((option) => !block.keys.has(option)))
    )
      throw new HTTPError({ status: 400, statusText: "That isn't a block of this doc, or one of its options." })
    answer.correct =
      answer.kind === "question"
        ? answer.choice.length === block.correct.size && answer.choice.every((option) => block.correct.has(option))
        : null
    const link = drop.id
    const pickedLabel =
      answer.kind === "task" && answer.choice[0] && answer.choice[0] !== "done"
        ? queueTasks(html).find((task) => task.id === answer.id)?.options[Number(answer.choice[0]) - 1]
        : undefined
    const kept = await recordAnswer(link, who.userId, answer, Date.now(), pickedLabel)
    if (!kept)
      throw new HTTPError({
        status: 409,
        statusText:
          answer.kind === "task"
            ? `A doc keeps decisions on ${MAX_QUEUE_TASKS} tasks at most.`
            : `A doc keeps answers to ${MAX_QUIZ_BLOCKS} blocks at most.`,
      })
    logDrop(event, drop, { change: "answer" })
    if (answer.kind === "task") return kept
    if (answer.kind === "recall") return { answer: kept.answer }
    const { counts, total } = (await quizResults(link, { question: answer.id })).get(answer.id) ?? {
      counts: {},
      total: 0,
    }
    return { answer: kept.answer, results: { counts, total } }
  },
})
