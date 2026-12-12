import { type H3Event, HTTPError } from "vite-hub/server"
import { checkRateLimit, type RateLimitError } from "vite-hub/rate-limit"

export const PUBLISH_BURST = 30

function retryDelay(error: RateLimitError | undefined) {
  if (!error) return
  if (error.code === "RATE_LIMIT_UNAVAILABLE")
    throw new HTTPError({ status: 503, statusText: "Rate limiting is unavailable.", cause: error })
  return Math.ceil(error.data.retryAfter ?? 60) || 60
}

export async function publishBurst(event: H3Event, ownerId: string, docImage = false) {
  const [error] = docImage
    ? await checkRateLimit(event, "doc-image-upload", { key: ownerId, limit: PUBLISH_BURST, window: "1m" })
    : await checkRateLimit(event, "file-upload", { key: ownerId, limit: PUBLISH_BURST, window: "1m" })
  return retryDelay(error)
}

export async function draftBurst(event: H3Event, dropId: string, userId: string) {
  const [error] = await checkRateLimit(event, "agent-draft", {
    key: `${dropId}:${userId}`,
    limit: PUBLISH_BURST,
    window: "1m",
  })
  return retryDelay(error)
}
