import { assertBodySize, defineHandler, HTTPError, readValidatedBody } from "vite-hub/server"
import * as v from "valibot"
import { MAX_FILE_BYTES } from "#shared/schemas"
import { findDrop } from "../../utils/drops"
import { requireIdentity } from "../../utils/identity"
import { PublishInput, publishInput } from "../../utils/publish"
import { requirePrivateQueue } from "../../utils/queue-decision"

const card = v.required(v.pick(PublishInput, ["markdown", "changelog", "agent", "publicationIntent", "title"]), [
  "markdown",
  "changelog",
])
const create = v.required(v.pick(PublishInput, ["folder", "decisionKey", "slug"]), ["folder", "decisionKey"])
const edit = v.required(v.pick(PublishInput, ["previous", "base", "revision", "resolves"]), ["previous", "base"])
const task = v.union([
  v.strictObject({ ...card.entries, ...create.entries }),
  v.strictObject({ ...card.entries, ...edit.entries }),
])

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  assertBodySize(event, MAX_FILE_BYTES)
  event.res.headers.set("Cache-Control", "no-store")
  const input = await readValidatedBody(event, task)
  if ("previous" in input) {
    const row = await findDrop(input.previous, event)
    if (
      !row?.parentId ||
      row.ownerId !== who.userId ||
      row.kind !== "markdown" ||
      row.share !== "private" ||
      row.role === "notes" ||
      row.draftImage
    )
      throw new HTTPError({ status: 403, message: "Only edit your own private queue cards." })
    await requirePrivateQueue(who, await findDrop(row.parentId, event))
    return (await publishInput(who, { ...input, taskFolderId: row.parentId }, event)).result
  }
  return (await publishInput(who, input, event)).result
})
