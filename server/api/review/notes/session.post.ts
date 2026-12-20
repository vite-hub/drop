import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import { requireRateLimit } from "vite-hub/rate-limit"
import { NotesSessionSchema } from "#shared/schemas"
import { exactOrigin, ensureNotes, findNotes, NOTES_TARGET, notesCaller, targetSite } from "../../../utils/notes"
import { permissions } from "../../../utils/drops"
import { issueReviewToken } from "../../../utils/review-tokens"

export default defineValidatedHandler({
  validate: { body: NotesSessionSchema },
  async handler(event) {
    const { who, grant, clientId } = await notesCaller(event)
    await requireRateLimit(event, "review-notes", { key: who.userId, limit: 60, window: "1m" })
    const body = await event.req.json()
    const origin = exactOrigin(event, body.origin)
    if (body.create && body.target !== NOTES_TARGET)
      throw new HTTPError({ status: 400, statusText: "Only your notes are made on demand." })
    const notes = body.target === NOTES_TARGET
    const found = notes
      ? body.create
        ? await ensureNotes(who, origin, event)
        : await findNotes(who, origin, event)
      : await targetSite(who, origin, body.target, event)
    const site = found && (!notes || permissions(found, who).comment) ? found : null
    if (!site)
      throw new HTTPError({
        status: 404,
        statusText: notes ? "You have no notes on this site yet." : "You can't comment on that review anymore.",
      })
    const { token, expiresAt } = await issueReviewToken(event, {
      clientId,
      userId: who.userId,
      review: { d: site.id, n: who.name, o: origin, grant },
    })
    return { token, expiresAt, origin, title: site.title, name: who.name }
  },
})
