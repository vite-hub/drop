import { assertBodySize, defineHandler, readValidatedBody } from "vite-hub/server"
import { INBOX_MAX_SNOOZE } from "#shared/inbox"
import * as v from "valibot"
import { requireIdentity } from "../../utils/identity"
import { deliveryKey } from "../../utils/delivery"
import { readInbox } from "../../utils/inbox"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  deliveryKey(event, who)
  assertBodySize(event, 64 * 1024)
  const { ids, done, snoozeUntil } = await readValidatedBody(
    event,
    v.pipe(
      v.object({
        ids: v.array(v.string()),
        done: v.optional(v.boolean()),
        snoozeUntil: v.nullish(
          v.pipe(v.number(), v.safeInteger(), v.minValue(Date.now() + 1), v.maxValue(Date.now() + INBOX_MAX_SNOOZE)),
        ),
      }),
      v.check((input) => input.snoozeUntil === undefined || input.done === undefined),
    ),
  )
  return readInbox(event, who, ids, done, snoozeUntil)
})
