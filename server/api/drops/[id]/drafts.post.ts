import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { requireRateLimit } from "vite-hub/rate-limit"
import { addDraft, DraftWrite, editDraftNotes } from "#shared/draft-blocks"
import { joinFrontmatter, splitFrontmatter } from "#shared/frontmatter"
import { PublishBaseSchema } from "#shared/schemas"
import { createDocDrop, findDrop, permissions, readText, toSummary } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { readDraft } from "../../../utils/live-drafts"
import { routeId } from "../../../utils/params"

export default defineValidatedHandler({
  validate: {
    body: v.intersect([DraftWrite, v.object({ base: PublishBaseSchema })]),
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
      throw new HTTPError({ status: 404, statusText: "You can't add drafts to this drop." })
    await requireRateLimit(event, "drop-version", { key: `${drop.id}:${who.userId}`, limit: 20, window: "1m" })
    const input = await event.req.json()
    if (input.base !== drop.version)
      throw new HTTPError({
        status: 409,
        statusText: `v${drop.version} was published since you opened the doc. Your draft is still in the box: save it again.`,
        data: { head: { id: drop.id, version: drop.version } },
      })
    const source = await readText(drop.blobKey)
    const { frontmatter, body } = splitFrontmatter(source)
    const unpublished = await readDraft(drop)
    if (unpublished !== null && unpublished.trim() !== body.trim())
      throw new HTTPError({
        status: 409,
        statusText: "This doc has unpublished edits. Publish or discard them in edit mode, then add the draft.",
      })
    const written =
      input.op === "add"
        ? addDraft(body, input.anchor, input.notes, who.name)
        : { ...editDraftNotes(body, input.id, input.notes), id: input.id }
    if ("error" in written) throw new HTTPError({ status: 409, statusText: written.error })
    const { id } = written
    if (written.body === body) return { ...toSummary(drop), draft: id, unchanged: true }
    const next = await createDocDrop(
      who,
      {
        filename: drop.filename,
        bytes: new TextEncoder().encode(joinFrontmatter(frontmatter, written.body)),
        supersedes: drop.id,
        base: drop.version,
        note: input.op === "add" ? `Added draft #${id}` : `Changed the notes of draft #${id}`,
      },
      event,
    )
    return { ...toSummary(next), draft: id }
  },
})
