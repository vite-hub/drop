import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { QuizId } from "#shared/quiz"
import { findDrop, permissions } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { logDrop } from "../../../utils/logs"
import { checkResolveQuestion, questionOf, resolveQuestion } from "../../../utils/decisions"

const Body = v.strictObject(
  { question: QuizId, resolved: v.boolean() },
  "Send { question: the question's id, resolved: true to resolve its thread or false to reopen it }.",
)

export default defineValidatedHandler({
  validate: { body: Body },
  async handler(event) {
    const id = await routeId(event)
    const who = await requireIdentity(event)
    const drop = await findDrop(id, event)
    if (!drop || !permissions(drop, who).view)
      throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
    const { question, resolved } = await event.req.json()
    const decision = questionOf(drop, question)
    await checkResolveQuestion(drop, who, decision)
    const resolution = await resolveQuestion(event, drop, who, decision, resolved)
    logDrop(event, drop, { change: resolved ? "resolve" : "reopen" })
    return { resolved: resolution }
  },
})
