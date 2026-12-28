import { useServerEnv } from "vite-hub/env"
import type { H3Event } from "vite-hub/server"
import { installedWebhooks } from "vite-hub/webhooks/runtime"
import { parseWebhookHosts } from "#shared/webhook-config"

export const installationHosts = (event?: H3Event) =>
  installedWebhooks()?.endpoints ? parseWebhookHosts(useServerEnv(event).drop.webhookHosts) : []
