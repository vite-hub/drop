import { defineHandler, HTTPError } from "vite-hub/server"
import { requireRateLimit } from "vite-hub/rate-limit"
import { agentMetadata } from "#shared/agent"
import { CommentReplySchema } from "#shared/schemas"
import { clientAddress } from "../../../utils/client-address"
import {
  attachmentsById,
  imageParent,
  lists,
  readCommentBody,
  refuseSend,
  requireSender,
  withImages,
} from "../../../utils/comment-images"
import {
  commentAttribution,
  authorOf,
  earlierReply,
  findThread,
  keepReplyTarget,
  readerOf,
  replyTo,
  replyWithSession,
  startThread,
  TOO_MANY_COMMENTS,
} from "../../../utils/comments"
import { findDrop, permissions } from "../../../utils/drops"
import { guestOf } from "../../../utils/guests"
import { identify } from "../../../utils/identity"
import { logDrop } from "../../../utils/logs"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  const id = await routeId(event)
  const [{ thread, drop }, who] = await Promise.all([
    findThread(id).then(async (found) => ({
      thread: found,
      drop: found ? await findDrop(found.meta.dropId, event) : null,
    })),
    identify(event),
  ])
  if (!thread || !drop || !permissions(drop, who).comment)
    return refuseSend(event, who, new HTTPError({ status: 404, statusText: "You can't reply to this comment." }))
  await requireRateLimit(event, "comment", {
    key: who?.userId ?? clientAddress(event),
    limit: 20,
    window: "1m",
    message: TOO_MANY_COMMENTS,
  })
  const { input, images } = await readCommentBody(event, CommentReplySchema)
  requireSender(who, input.as)
  if (!input.body && !images.length) throw new HTTPError({ status: 400, statusText: "Write a reply." })
  const guest = who ? null : await guestOf(event, { mint: true })
  const author = authorOf(who, who?.name ?? "Guest", guest)
  const reader = readerOf(who, guest)
  const inThread = input.replyTo === thread.id
  const target = inThread ? undefined : input.replyTo
  const earlier = input.requestId
    ? await earlierReply(thread, input.requestId, author, guest ?? (await guestOf(event)))
    : null
  if (earlier) {
    if (inThread) await startThread(thread, earlier.createdAt)
    await keepReplyTarget(earlier.id, target)
    return replyWithSession(earlier, reader, await attachmentsById(earlier.attachments), input.replyTo)
  }
  const declared = agentMetadata(input.agent)
  const { row, attachments } = await withImages(
    images.length ? await imageParent(drop) : null,
    images,
    author.name ?? "Guest",
    (ids) =>
      replyTo(thread, author, input.body, {
        ...commentAttribution(who, declared),
        mentions: input.mentions,
        attachments: ids,
        ...(input.requestId ? { requestId: input.requestId } : {}),
      }),
    (added, ids) => (lists(added, ids) ? { commentId: thread.messages[0]!.id, replyId: added.id } : null),
  )
  if (inThread) await startThread(thread, row.createdAt)
  await keepReplyTarget(row.id, target)
  logDrop(event, drop, { change: "reply" })
  const files = attachments
    ? new Map(attachments.map((file) => [file.id, file]))
    : await attachmentsById(row.attachments)
  return replyWithSession(row, reader, files, input.replyTo)
})
