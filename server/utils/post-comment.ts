import { type H3Event, HTTPError } from "vite-hub/server"
import { requireRateLimit } from "vite-hub/rate-limit"
import { agentMetadata } from "#shared/agent"
import { encodeInk } from "vite-hub/comments/anchor"
import { sitePageUrl } from "#shared/review"
import { type CommentInput, CommentSchema, SitePageCommentSchema } from "#shared/schemas"
import { clientAddress } from "./client-address"
import { checkCommentFields } from "./comment-fields"
import { attachmentsById, imageParent, lists, readCommentBody, requireSender, withImages } from "./comment-images"
import {
  commentAttribution,
  addThread,
  authorOf,
  commentSessionsFor,
  earlierThread,
  mentionedIn,
  readerOf,
  toComment,
  TOO_MANY_COMMENTS,
} from "./comments"
import { type DropRow } from "./drops"
import { guestOf } from "./guests"
import type { Identity } from "./identity"
import { logDrop } from "./logs"

export async function postComment(event: H3Event, drop: DropRow, who: Identity | null, supplied?: CommentInput) {
  await requireRateLimit(event, "comment", {
    key: who?.userId ?? clientAddress(event),
    limit: 20,
    window: "1m",
    message: TOO_MANY_COMMENTS,
  })
  const site = drop.kind === "site"
  const { input, images } = supplied
    ? { input: supplied, images: [] }
    : await readCommentBody(event, site ? SitePageCommentSchema : CommentSchema)
  const address = site && input.page ? sitePageUrl(drop.siteUrl, input.page) : undefined
  if (site && input.page && !address)
    throw new HTTPError({ status: 400, statusText: "That address isn't part of this site." })
  requireSender(who, input.as)
  if (!input.body && !images.length && input.suggestion === undefined && !input.changes)
    throw new HTTPError({ status: 400, statusText: "Write a comment." })
  const guest = who ? null : await guestOf(event, { mint: true })
  const author = authorOf(who, who?.name ?? "Guest", guest)
  const reader = readerOf(who, guest)
  const {
    agent,
    body,
    quote,
    label,
    page,
    build,
    fields,
    mentions,
    ink,
    changes,
    quickReplies,
    requestId,
    as: _sender,
    ...anchor
  } = input
  const declared = agentMetadata(agent)
  const attribution = commentAttribution(who, declared)
  const earlier = requestId ? await earlierThread(drop, requestId, author, guest ?? (await guestOf(event))) : null
  if (earlier)
    return toComment(
      earlier,
      reader,
      await attachmentsById(earlier.messages[0]?.attachments ?? []),
      await mentionedIn([earlier]),
      await commentSessionsFor([earlier], reader),
    )
  const values = site && !attribution.actor ? await checkCommentFields(drop, fields, address?.origin, event) : {}
  const { row, attachments } = await withImages(
    images.length ? await imageParent(drop) : null,
    images,
    author.name ?? "Guest",
    (ids) =>
      addThread(drop, {
        fields: {
          ...anchor,
          ...build,
          quote: quote ?? null,
          ink: ink ? encodeInk(ink) : null,
          changes: changes ? JSON.stringify(changes) : null,
          label: label ?? null,
          page: page ?? null,
          elementX: null,
          elementY: null,
          ...(quickReplies ? { quickReplies: quickReplies.join(" ") } : {}),
        },
        values,
        body,
        author,
        ...attribution,
        mentions,
        attachments: ids,
        ...(requestId ? { requestId } : {}),
      }),
    (added, ids) => (lists(added.messages[0], ids) ? { commentId: added.messages[0]!.id, replyId: null } : null),
  )
  logDrop(event, drop, { change: "comment" })
  const files = attachments
    ? new Map(attachments.map((file) => [file.id, file]))
    : await attachmentsById(row.messages[0]?.attachments ?? [])
  return toComment(row, reader, files, await mentionedIn([row]), await commentSessionsFor([row], reader))
}
