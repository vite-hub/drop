import { assertBodySize, defineHandler, readValidatedBody } from "vite-hub/server"
import { DAY_MS } from "#shared/expiry"
import * as v from "valibot"
import { requireIdentity } from "../../utils/identity"
import { readInbox } from "../../utils/inbox"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  assertBodySize(event, 64 * 1024)
  const { ids, done, snoozeUntil } = await readValidatedBody(
    event,
    v.pipe(
      v.object({
        ids: v.array(v.string()),
        done: v.optional(v.boolean()),
        snoozeUntil: v.optional(
          v.pipe(v.number(), v.safeInteger(), v.minValue(Date.now() + 1), v.maxValue(Date.now() + 8 * DAY_MS)),
        ),
      }),
      v.check((input) => input.snoozeUntil === undefined || input.done === undefined),
    ),
  )
  return readInbox(event, who, ids, snoozeUntil ? false : done, snoozeUntil)
})
