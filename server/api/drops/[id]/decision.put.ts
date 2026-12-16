import { withIdempotency } from "vite-hub/database"
import { hex, sha256 } from "#shared/utils/bytes"
import { deliveryHash, deliveryKey } from "../../../utils/delivery"
import { defineHandler, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { findDrop, permissions } from "../../../utils/drops"
import { requireIdentity } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { QuizId } from "#shared/quiz"
import { MAX_ANSWER_TEXT, MAX_COMMENT_IMAGES } from "#shared/schemas"
import { readCommentBody } from "../../../utils/comment-images"
import { changePick } from "../../../utils/decisions"

const Body = v.object(
  {
    question: QuizId,
    options: v.pipe(v.array(v.number()), v.maxLength(9)),
    text: v.optional(v.pipe(v.string(), v.maxLength(MAX_ANSWER_TEXT))),
    images: v.optional(v.pipe(v.array(v.string()), v.maxLength(MAX_COMMENT_IMAGES))),
    message: v.optional(v.boolean()),
  },
  "Send { question: the poll's id, options: number[], text?: string, images?: the ids of its images to keep, message?: true when text and new images are a new message in the question's thread }, as JSON or as multipart data with new images.",
)

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  const drop = await findDrop(await routeId(event), event)
  if (!drop || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  const key = deliveryKey(event, who)
  const version = event.url.searchParams.get("v")
  if (!key && version !== null && version !== String(drop.version))
    throw new HTTPError({ status: 409, statusText: "A newer revision is available. Open it before deciding." })
  const { input, images } = await readCommentBody(event, Body)
  const { question, ...answer } = input
  if (!key) return changePick(event, drop, who, question, answer, images)
  const files = await Promise.all(images.map(async (image) => hex(await sha256(new Uint8Array(image.bytes)))))
  const digest = await deliveryHash([drop.id, version, event.url.searchParams.get("revision"), input, files])
  const [error, receipt] = await withIdempotency(
    `decision:${who.userId}:${key}`,
    async () => {
      await changePick(event, drop, who, question, answer, images, key)
      return digest
    },
    { ttl: "30d" },
  )
  if (error) throw new HTTPError({ status: 503, statusText: "Waiting for the previous attempt." })
  if (receipt !== digest) throw new HTTPError({ status: 409, statusText: "This submission has changed." })
  return { ok: true }
})
