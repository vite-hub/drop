import type { H3Event } from "vite-hub/server"
import { defineRealtime } from "vite-hub/realtime"

export default defineRealtime({
  async identify({ event, request }) {
    const { agentRoomUser } = await import("../utils/agent-feed")
    // SAFETY: on Nitro, ViteHub's host event is the request's H3Event, which the feed's bearer check reads.
    return agentRoomUser(event as H3Event, request)
  },
  authorize: ({ user, documentId }) => user?.id.startsWith(`${documentId}/`) === true,
  scope: "user",
  document: false,
  awareness: false,
})
