import type { WebContainerConnection, WebContainerGateway } from "@vite-hub/web-container/gateway"
import { useLogger } from "evlog/nitro/v3"
import * as v from "valibot"
import { useServerEnv } from "vite-hub/env"
import { getCookie, type H3Event } from "vite-hub/server"
import { GATEWAY_BASE } from "#shared/server-app"
import { isPublic } from "#shared/share"
import type { AppConnections, ConnectionApproval } from "#shared/types"
import { onOwnOrigin, ownOrigin, serverHostId } from "./content-origin"
import { findDrop, permissions } from "./drops"
import type { DropRow } from "./drops/types"
import { identityOf, type Identity } from "./identity"
import { seal, unseal } from "./review"

const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/

const Connection = v.object({
  type: v.literal("http"),
  url: v.pipe(
    v.string(),
    v.check((url) => /^https?:$/.test(URL.parse(url)?.protocol ?? "")),
  ),
  headers: v.optional(v.record(v.string(), v.string())),
  forwardAuthorization: v.optional(v.boolean()),
})

export function parseConnections(raw: string): Record<string, WebContainerConnection> {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    throw new Error("DROP_CONNECTIONS isn't valid JSON.")
  }
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error('DROP_CONNECTIONS must be an object of connections by name, such as { "api": { ... } }.')
  const connections: Record<string, WebContainerConnection> = {}
  for (const [name, connection] of Object.entries(value)) {
    if (!NAME.test(name))
      throw new Error(`DROP_CONNECTIONS: the name "${name}" must be lowercase letters, digits, "-" or "_".`)
    const parsed = v.safeParse(Connection, connection)
    if (!parsed.success)
      throw new Error(
        `DROP_CONNECTIONS: connection "${name}" needs "type": "http" and an http or https "url". Its "headers" are strings, and "forwardAuthorization" is true or false.`,
      )
    connections[name] = parsed.output
  }
  return connections
}

interface Configured {
  raw: string
  connections: Record<string, WebContainerConnection>
  gateway?: WebContainerGateway
  problem?: string
}
let configured: Configured | undefined
const events = new WeakMap<Request, H3Event>()

function connectionsOf(event?: H3Event): Configured {
  const raw = useServerEnv(event).drop.connections?.unseal().trim() ?? ""
  if (configured?.raw === raw) return configured
  try {
    configured = { raw, connections: raw ? parseConnections(raw) : {} }
  } catch (error) {
    configured = { raw, connections: {}, problem: error instanceof Error ? error.message : String(error) }
  }
  return configured
}

const definedConnections = (event?: H3Event) => new Set(Object.keys(connectionsOf(event).connections))

const Token = v.object({ l: v.string(), u: v.nullable(v.string()), e: v.number() })
type Token = v.InferOutput<typeof Token>

const secure = (event: H3Event) => ownOrigin(event).startsWith("https:")
const cookieName = (event: H3Event) => (secure(event) ? "__Host-drop_gateway" : "drop_gateway")

export async function gatewayCookies(event: H3Event, token: Token): Promise<string[]> {
  const cookie = `${cookieName(event)}=${await seal(event, "gateway", token)}; Path=/; Max-Age=${Math.max(0, Math.ceil((token.e - Date.now()) / 1000))}; HttpOnly`
  const framed = `${cookie}; Secure; SameSite=None`
  return secure(event) ? [framed] : [framed, `${cookie}; SameSite=Lax`]
}

const publiclyShared = (drop: Pick<DropRow, "share">) => isPublic(drop.share)

function approvedNames(drop: DropRow): string[] {
  const approval = drop.connectionApproval
  if (!approval || approval.version !== drop.version || publiclyShared(drop)) return []
  const asked = new Set(Object.values(drop.server?.connections ?? {}))
  return approval.names.filter((name) => asked.has(name))
}

async function authorize(event: H3Event) {
  if (event.req.headers.has("upgrade")) return undefined
  const sealed = getCookie(event, cookieName(event))
  const token = sealed ? await unseal(event, "gateway", Token, sealed, 1024) : null
  if (!token) return undefined
  const [drop, who] = await Promise.all([findDrop(token.l, event), token.u ? identityOf(token.u) : null])
  if (!drop || !opens(drop, who) || !(await onOwnOrigin(event, serverHostId(drop), "server"))) return undefined
  return {
    id: `${token.u ?? ""}\n${token.l}`,
    origin: ownOrigin(event),
    connections: approvedNames(drop),
    expiresAt: token.e,
  }
}

const opens = (drop: DropRow, who: Identity | null) =>
  drop.kind === "app" && !!drop.server && drop.trashedAt === null && !drop.expired && permissions(drop, who).view

export async function serveGateway(event: H3Event): Promise<Response> {
  const current = connectionsOf(event)
  if (!current.problem && !current.gateway) {
    const { createWebContainerGateway } = await import("@vite-hub/web-container/gateway")
    try {
      current.gateway = createWebContainerGateway({
        base: GATEWAY_BASE,
        connections: current.connections,
        authorize: (request) => authorize(events.get(request)!),
      })
    } catch (error) {
      current.problem = `DROP_CONNECTIONS: ${error instanceof Error ? error.message : String(error)}`
    }
  }
  if (!current.gateway) {
    useLogger(event).error(current.problem!, { action: "connections" })
    return new Response("This Drop's connections aren't set up.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    })
  }
  events.set(event.req, event)
  return current.gateway.fetch(event.req)
}

export function appConnections(drop: DropRow, who: Identity | null, event: H3Event): AppConnections | undefined {
  const names = [...new Set(Object.values(drop.server?.connections ?? {}))]
  if (!names.length) return undefined
  const canApprove = canApproveConnections(who)
  const approval = drop.connectionApproval
  const approved = approval?.version === drop.version
  const defined = canApprove ? definedConnections(event) : undefined
  const usable = (name: string) => defined?.has(name) && (!approved || approval.names.includes(name))
  return {
    names,
    approved,
    public: publiclyShared(drop),
    canApprove,
    ...(defined ? { unknown: names.filter((name) => !usable(name)) } : {}),
    ...(canApprove && approved ? { approval: { byName: approval.byName, at: approval.at } } : {}),
  }
}

const canApproveConnections = (who: Identity | null) => who?.role === "admin" && who.actorKind === "browser"

export function connectionApproval(
  drop: DropRow,
  who: Identity,
  names: string[],
  event: H3Event,
): ConnectionApproval | string {
  const asked = new Set(Object.values(drop.server?.connections ?? {}))
  const defined = definedConnections(event)
  const wrong = names.find((name) => !asked.has(name) || !defined.has(name))
  if (wrong !== undefined)
    return asked.has(wrong)
      ? `"${wrong}" isn't a connection on this Drop, so it can't be approved.`
      : `This app doesn't ask for "${wrong}".`
  return { version: drop.version, names: [...new Set(names)], by: who.userId, byName: who.name, at: Date.now() }
}
