import { defineSchedule } from "vite-hub/schedule"
import { background } from "../utils/logs"

export default defineSchedule({
  cron: "*/5 * * * *",
  manual: false,
  async run({ scheduledAt }) {
    const { connect, forgetOldListeners } = await import("../utils/agent-feed")
    const result = await connect.sweep(scheduledAt.getTime())
    await forgetOldListeners(scheduledAt.getTime())
    if (result.failed || result.ended) background.info({ action: "agent-feed-sweep", ...result })
  },
})
