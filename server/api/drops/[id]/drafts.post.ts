import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { requireRateLimit } from "vite-hub/rate-limit"
import { addDraft, deleteDraft, DraftWrite, editDraftNotes, editDraftReply, useDraft } from "#shared/draft-blocks"
import { joinFrontmatter, splitFrontmatter } from "#shared/frontmatter"
import { PublishBaseSchema } from "#shared/schemas"
import { createDocDrop, findDrop, permissions, readText, toSummary } from "../../../utils/drops"
import { matchesRevision } from "../../../utils/drops/revision"
import { identify } from "../../../utils/identity"
import { unpublishedEdits } from "../../../utils/live-drafts"
import { routeId } from "../../../utils/params"

export default defineValidatedHandler({
  validate: {
    body: v.intersect([DraftWrite, v.object({ base: PublishBaseSchema, revision: v.optional(v.string()) })]),
  },
  async handler(event) {
    const drop = await findDrop(await routeId(event), event)
    const who = await identify(event)
    if (
      !drop ||
      !who ||
      who.actorKind !== "browser" ||
      drop.kind !== "markdown" ||
      !drop.blobKey ||
      !permissions(drop, who).edit
    )
      throw new HTTPError({ status: 404, statusText: "You can't change drafts in this drop." })
    await requireRateLimit(event, "drop-version", { key: `${drop.id}:${who.userId}`, limit: 20, window: "1m" })
    const input = await event.req.json()
    if (input.base !== drop.version || !matchesRevision(drop, input.revision))
      throw new HTTPError({
        status: 409,
        statusText: `The text changed since you opened the doc. ${
          input.op === "use" || input.op === "delete"
            ? "Look at it, then try again."
            : "Your draft is still in the box: save it again."
        }`,
        data: { head: { id: drop.id, version: drop.version } },
      })
    const source = await readText(drop.blobKey)
    const { frontmatter, body } = splitFrontmatter(source)
    if (await unpublishedEdits(drop, body))
      throw new HTTPError({
        status: 409,
        statusText:
          "This doc has unpublished edits. Choose Keep editing and make a change to publish them, then save the draft.",
      })
    const written = (() => {
      switch (input.op) {
        case "add":
          return addDraft(body, input.anchor, input.notes, who.name)
        case "edit":
          return { ...editDraftNotes(body, input.id, input.notes), id: input.id }
        case "reply":
          return { ...editDraftReply(body, input.id, input.text, who.name), id: input.id }
        case "use":
          return { ...useDraft(body, input.id, input.from), id: input.id }
        case "delete":
          return { ...deleteDraft(body, input.id), id: input.id }
        default:
          throw new HTTPError({ status: 400, statusText: "Unknown draft change." })
      }
    })()
    if ("error" in written) throw new HTTPError({ status: 409, statusText: written.error })
    const { id } = written
    const note = {
      add: `Added draft #${id}`,
      edit: `Changed the notes of draft #${id}`,
      reply: `Changed the reply to draft #${id}`,
      use:
        input.op === "use" && input.from === "notes"
          ? `Put the notes of draft #${id} in the doc`
          : `Put the reply to draft #${id} in the doc`,
      delete: `Deleted draft #${id}`,
    }[input.op]
    if (written.body === body) return { ...toSummary(drop), draft: id, note, unchanged: true }
    const next = await createDocDrop(
      who,
      {
        filename: drop.filename,
        bytes: new TextEncoder().encode(joinFrontmatter(frontmatter, written.body)),
        supersedes: drop.id,
        base: drop.version,
        revision: input.revision,
        note,
      },
      event,
    )
    return { ...toSummary(next), draft: id, note }
  },
})
