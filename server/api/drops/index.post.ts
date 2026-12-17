import { defineValidatedHandler } from "vite-hub/server"
import { NewDocSchema } from "#shared/schemas"
import { createDocDrop, toSummary } from "../../utils/drops"
import { requireFolder } from "../../utils/folders"
import { requireIdentity } from "../../utils/identity"

export default defineValidatedHandler({
  validate: { body: NewDocSchema },
  async handler(event) {
    const who = await requireIdentity(event)
    const body = await event.req.json()
    const drop = await createDocDrop(
      who,
      {
        folder: body.folder ? await requireFolder(body.folder, who, event) : undefined,
        filename: body.filename,
        bytes: new TextEncoder().encode(body.content),
        title: body.title,
        share: body.share,
        supersedes: body.supersedes,
        base: body.base,
        revision: body.revision,
        actions: body.actions,
      },
      event,
    )
    return toSummary(drop)
  },
})
