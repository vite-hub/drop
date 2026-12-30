import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { requireRateLimit } from "vite-hub/rate-limit"
import { joinFrontmatter, splitFrontmatter } from "#shared/frontmatter"
import { PublishBaseSchema } from "#shared/schemas"
import { createDocDrop, findDrop, permissions, readText, toSummary } from "../../../utils/drops"
import { matchesRevision } from "../../../utils/drops/revision"
import { embedResponse, openedEmbeds } from "../../../utils/embed-access"
import { identify } from "../../../utils/identity"
import { deleteDrafts, readDraft } from "../../../utils/live-drafts"
import { routeId } from "../../../utils/params"

export default defineValidatedHandler({
  validate: {
    body: v.object({
      version: v.optional(PublishBaseSchema),
      force: v.optional(v.boolean()),
      base: v.optional(PublishBaseSchema),
      revision: v.optional(v.string()),
    }),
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
      !permissions(drop, who, "live-draft").edit
    )
      throw new HTTPError({ status: 404, statusText: "You can't edit this drop." })
    await requireRateLimit(event, "drop-version", { key: `${drop.id}:${who.userId}`, limit: 20, window: "1m" })
    const { version, force, base, revision } = await event.req.json()
    if (version === undefined && !permissions(drop, who).manage)
      throw new HTTPError({ status: 400, statusText: "Pass the version of the draft you edited." })
    const draftVersion = version ?? drop.version
    if ((draftVersion !== drop.version && (!force || base !== drop.version)) || !matchesRevision(drop, revision))
      throw new HTTPError({
        status: 409,
        statusText: `The document changed while you were editing. Open v${drop.version} before publishing.`,
        data: { head: { id: drop.id, version: drop.version } },
      })
    const edited = { id: drop.id, version: draftVersion }
    const draft = await readDraft(edited)
    if (draft === null) throw new HTTPError({ status: 404, statusText: "There is no draft to publish." })
    const source = await readText(drop.blobKey)
    const content = joinFrontmatter(splitFrontmatter(source).frontmatter, draft)
    if (content === source && draftVersion === drop.version) return { ...toSummary(drop), unchanged: true }
    const next = await createDocDrop(
      who,
      {
        filename: drop.filename,
        bytes: new TextEncoder().encode(content),
        supersedes: drop.id,
        base: drop.version,
        revision,
      },
      event,
    )
    await deleteDrafts([edited])
    return { ...toSummary(next), ...embedResponse(await openedEmbeds(next.id, who, event)) }
  },
})
