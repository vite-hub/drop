import { HTTPError, type H3Event } from "vite-hub/server"
import { hex, sha256 } from "#shared/utils/bytes"
import type { Identity } from "./identity"

export function deliveryKey(event: H3Event, who: Identity) {
  const requestId = event.req.headers.get("idempotency-key")
  if (!requestId) return
  if (event.req.headers.get("x-drop-account") !== who.userId)
    throw new HTTPError({ status: 401, statusText: "Sign in to the account that saved this change." })
  if (!/^[\da-f-]{36}$/i.test(requestId)) throw new HTTPError({ status: 400, statusText: "Invalid delivery key." })
  return requestId
}

export const deliveryHash = async (input: unknown) => hex(await sha256(new TextEncoder().encode(JSON.stringify(input))))
