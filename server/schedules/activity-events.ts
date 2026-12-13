import { defineSchedule } from "vite-hub/schedule"
import { installationHosts } from "../utils/webhook-endpoints"
import { background } from "../utils/logs"

export default defineSchedule({
  cron: "* * * * *",
  manual: false,
  async run() {
    if (!installationHosts().length) return
    const { publishActivity } = await import("../utils/activity-events")
    const { repairWebhooks } = await import("../utils/webhook-subscriptions")
    const emitted = await publishActivity()
    const paused = await repairWebhooks()
    if (emitted || paused) background.info({ action: "activity-events", emitted, paused })
  },
})
