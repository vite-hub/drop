import { defineHandler, HTTPError } from "h3"
import * as v from "valibot"
import { findDrop, permissions } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { QuizId } from "#shared/quiz"
import { changePick, MAX_ANSWER_TEXT } from "../../../utils/decisions"

const Body = v.object({
  question: QuizId,
  options: v.pipe(v.array(v.number()), v.maxLength(9)),
  text: v.optional(v.pipe(v.string(), v.maxLength(MAX_ANSWER_TEXT))),
})

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  const version = event.url.searchParams.get("v")
  if (version !== null && version !== String(drop.version))
    throw new HTTPError({ status: 409, statusText: "A newer revision is available. Open it before deciding." })
  const body = v.safeParse(Body, await event.req.json().catch(() => null))
  if (!body.success)
    throw new HTTPError({
      status: 400,
      statusText: "Send { question: the poll's id, options: number[], text?: string }.",
    })
  const { question, ...answer } = body.output
  return changePick(event, drop, who, question, answer)
})
