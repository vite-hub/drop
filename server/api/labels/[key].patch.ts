import { defineValidatedHandler, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { requireIdentity } from "../../utils/identity"
import { LabelFields, patchLabel, toLabelSummary } from "../../utils/labels"

const Patch = v.strictObject({
  name: v.optional(LabelFields.name),
  color: v.optional(LabelFields.color),
  icon: v.nullish(LabelFields.icon),
  description: v.nullish(LabelFields.description),
})

export default defineValidatedHandler({
  validate: { body: Patch },
  async handler(event) {
    const who = await requireIdentity(event)
    if (who.actorKind !== "browser") throw new HTTPError({ status: 403, statusText: "Only people can edit a label." })
    const key = event.context.params?.key
    if (!key) throw new HTTPError({ status: 404, statusText: "No such label." })
    return toLabelSummary(await patchLabel(who.userId, key, await event.req.json()))
  },
})
