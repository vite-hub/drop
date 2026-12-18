import { isRealtimeAvailable, useRealtime } from "vite-hub/realtime/server"
import { afterResponse, authRequest } from "./logs"

async function sendAgentNotice({ id, ownerId }: { id: string; ownerId: string }) {
  const [error] = await useRealtime("conversation")
    .room(id)
    .notify({ type: "agent" }, { users: [ownerId] })
  if (error) throw error
}

export function notifyAgent(drop: { id: string; ownerId: string }, event = authRequest.getStore()) {
  if (isRealtimeAvailable()) return afterResponse(event, sendAgentNotice(drop), "agent-notify")
}
