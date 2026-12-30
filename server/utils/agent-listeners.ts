import { and, eq, ne } from "drizzle-orm"
import { McpJsonRpcError } from "h3-mcp"
import { checkCaller } from "vite-hub/auth/server"
import { db } from "vite-hub/database"
import { HTTPError, type H3Event } from "vite-hub/server"
import { hex, sha256 } from "#shared/utils/bytes"
import { agentListeners as listeners } from "../databases/default/agent-mentions"
import { oauthConsent } from "../databases/default/index"
import { deliveryHash } from "./delivery"
import { bearerFrom, identify, identityOf, type Identity, requireIdentity } from "./identity"
import type { Subscriber } from "./mention-stream"

const refusal = (message: string) => new McpJsonRpcError(-32024, message, { status: 403 })

async function keyOf(secret: string) {
  const digest = hex(await sha256(new TextEncoder().encode(secret)))
  return [
    digest.slice(0, 8),
    digest.slice(8, 12),
    `4${digest.slice(13, 16)}`,
    `8${digest.slice(17, 20)}`,
    digest.slice(20, 32),
  ].join("-")
}

const sessionHash = (userId: string, key: string) => deliveryHash([userId, key])
const listenerHash = (key: string) => deliveryHash(["listener", key])

export async function openSession({ actorKind, userId, clientId }: Identity, key: string) {
  if (actorKind !== "agent") throw new HTTPError({ status: 403, message: "Use a connected agent to receive mentions." })
  if (clientId)
    await db
      .insert(listeners)
      .values({ key: await listenerHash(key), userId, clientId })
      .onConflictDoUpdate({
        target: listeners.key,
        set: { clientId },
        setWhere: and(eq(listeners.userId, userId), ne(listeners.clientId, clientId)),
      })
  return sessionHash(userId, key)
}

export async function agentSubscriber(event: H3Event, key: string): Promise<Subscriber> {
  const who = await requireIdentity(event)
  if (who.actorKind !== "agent") throw refusal("Use a connected agent to receive mentions.")
  return {
    who,
    keyHash: await sessionHash(who.userId, key),
    async recheck(fresh) {
      const [refused] = await checkCaller(fresh)
      if (refused?.code === "AUTH_MCP_TOKEN_INVALID" && refused.data.reason === "expired") return "expired"
      const now = refused ? null : await identify(fresh)
      return now?.actorKind === "agent" ? now : null
    },
  }
}

async function listenerOwner(event: H3Event, key: string): Promise<Identity | null> {
  const secret = bearerFrom(event.req.headers)
  if (!secret || (await keyOf(secret)) !== key) return null
  const [owner] = await db
    .select({ userId: listeners.userId })
    .from(listeners)
    .innerJoin(
      oauthConsent,
      and(eq(oauthConsent.clientId, listeners.clientId), eq(oauthConsent.userId, listeners.userId)),
    )
    .where(eq(listeners.key, await listenerHash(key)))
    .limit(1)
  const who = owner && (await identityOf(owner.userId))
  return who ? { ...who, actorKind: "agent", actorName: "drop-mentions" } : null
}

export async function listenerSubscriber(event: H3Event, key: string): Promise<Subscriber> {
  const who = await listenerOwner(event, key)
  if (!who) throw refusal("No connected agent has used this session's key.")
  return { who, keyHash: await sessionHash(who.userId, key), recheck: (fresh) => listenerOwner(fresh, key) }
}
