import { isRealtimeAvailable } from "vite-hub/realtime/server"
import { defineSchedule } from "vite-hub/schedule"
import { background } from "../utils/logs"

export default defineSchedule({
  cron: "*/15 * * * *",
  manual: false,
  async handler({ scheduledAt }) {
    if (!isRealtimeAvailable()) return
    const { cleanupIdleAgentDrafts } = await import("../utils/agent-drafts")
    const result = await cleanupIdleAgentDrafts(scheduledAt)
    if (result.deleted) background.info({ action: "agent-draft-cleanup", ...result })
  },
})
