import * as v from "valibot"
import { defineSchedule } from "vite-hub/schedule"
import { nextInboxWake, sendInboxNotice } from "../utils/inbox-notices"

export default defineSchedule({
  schema: v.object({ userId: v.string() }),
  retries: { limit: 2, delay: "1s" },
  async run({ payload, scheduledAt }) {
    const at = scheduledAt.getTime()
    if ((await nextInboxWake(payload.userId, at)) !== at) return
    await sendInboxNotice([payload.userId])
  },
})
