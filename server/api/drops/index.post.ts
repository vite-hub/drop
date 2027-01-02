import { defineValidatedHandler } from "vite-hub/server"
import * as v from "valibot"
import { PageActionsInput } from "#shared/page-actions"
import { fileSizeError, MAX_DOCUMENT_BYTES, MAX_FILE_BYTES, MIB } from "#shared/quotas"
import { PublishBaseSchema } from "#shared/schemas"
import { SHARES } from "#shared/share"
import { createDocDrop, toSummary } from "../../utils/drops"
import { requireFolder } from "../../utils/folders"
import { requireIdentity } from "../../utils/identity"

const NewDocSchema = v.pipe(
  v.object({
    share: v.optional(v.picklist(SHARES)),
    folder: v.optional(v.pipe(v.string(), v.maxLength(600))),
    filename: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
    content: v.pipe(
      v.string(),
      v.maxLength(MAX_DOCUMENT_BYTES, `The file exceeds the ${MAX_DOCUMENT_BYTES / MIB} MiB limit.`),
    ),
    title: v.optional(v.string()),
    supersedes: v.optional(v.string()),
    base: v.optional(PublishBaseSchema),
    revision: v.optional(v.string()),
    actions: v.optional(PageActionsInput),
  }),
  v.check(
    ({ filename, content }) => !fileSizeError({ name: filename, size: content.length }, MAX_FILE_BYTES),
    `The file exceeds the ${MAX_FILE_BYTES / MIB} MiB limit.`,
  ),
)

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
