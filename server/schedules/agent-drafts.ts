import { defineSchedule } from "vite-hub/schedule"
import { background } from "../utils/logs"

export default defineSchedule({
  cron: "*/5 * * * *",
  manual: false,
  async handler({ scheduledAt }) {
    const { cleanupIdleAgentDrafts } = await import("../utils/agent-drafts")
    const result = await cleanupIdleAgentDrafts(scheduledAt)
    if (result.deleted) background.info({ action: "agent-draft-cleanup", ...result })
  },
})
