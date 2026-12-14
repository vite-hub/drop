import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import { requireRateLimit } from "vite-hub/rate-limit"
import { MAX_QUIZ_BLOCKS, QuizAnswerRequest } from "#shared/quiz"
import type { QuizSaved } from "#shared/types"
import { answerable, pollVoters, quizBlocks, quizResults, recordAnswer } from "../../../utils/answers"
import { expiredLink, findDropAt, permissions, readText, waitingForReview } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { logDrop } from "../../../utils/logs"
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
    await requireRateLimit(event, "quiz-answer", { key: `${drop.id}:${who.userId}`, limit: 30, window: "1m" })
    const key = drop.blobKey
    const { renderMarkdownCached } = await import("../../../utils/markdown-document")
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
    const kept = await recordAnswer(link, who.userId, answer)
    if (!kept)
      throw new HTTPError({ status: 409, statusText: `A doc keeps answers to ${MAX_QUIZ_BLOCKS} blocks at most.` })
    logDrop(event, drop, { change: "answer" })
    if (answer.kind === "recall") return { answer: kept.answer }
    const [results, voters] = await Promise.all([
      quizResults(link, { question: answer.id }),
      answer.kind === "poll" ? pollVoters(link, who.userId, { question: answer.id }) : undefined,
    ])
    const { counts, total } = results.get(answer.id) ?? { counts: {}, total: 0 }
    const faces = voters?.get(answer.id)
    return { answer: kept.answer, results: { counts, total, ...(faces ? { voters: faces } : {}) } }
  },
})
