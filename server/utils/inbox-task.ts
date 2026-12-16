import { HTTPError, type H3Event } from "vite-hub/server"
import * as v from "valibot"
import { findDrop } from "./drops"
import type { Identity } from "./identity"
import { PublishInput, publishInput } from "./publish"
import { requirePrivateQueue } from "./queue-decision"

const { markdown, changelog, agent, publicationIntent, title, folder, decisionKey, slug } = PublishInput.entries
const { previous, base, revision, resolves } = PublishInput.entries
const card = { markdown: markdown.wrapped, changelog: changelog.wrapped, agent, publicationIntent, title }
export const TaskInput = v.union([
  v.strictObject({ ...card, folder: folder.wrapped, decisionKey: decisionKey.wrapped, slug }),
  v.strictObject({ ...card, previous: previous.wrapped, base: base.wrapped, revision, resolves }),
])

export async function publishTask(event: H3Event, who: Identity, input: v.InferOutput<typeof TaskInput>) {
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
}
