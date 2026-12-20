import { browser } from "wxt/browser"
import { currentDrop, DEFAULT_DROP, deployments } from "./deployment"
import { hold, release } from "./secrets"
import { local, session, type Access, type Link } from "./storage"

export const SCOPE = "openid profile email offline_access"
export const EARLY = 30_000

export const notesResource = (drop: string) => `${drop}/api/review/notes`

export class LinkError extends Error {}
export class Unlinked extends LinkError {}

interface Discovery {
  authorization_endpoint: string
  token_endpoint: string
  registration_endpoint: string
  revocation_endpoint?: string
}

interface TokenResponse {
  access_token: string
  refresh_token?: string
  expires_in: number
  id_token?: string
}

const unlinkListeners = new Set<(id: string) => void>()
export function onUnlink(listener: (id: string) => void) {
  unlinkListeners.add(listener)
}

async function discover(drop: string): Promise<Discovery> {
  const response = await fetch(`${drop}/.well-known/oauth-authorization-server`, { credentials: "omit" }).catch(
    () => undefined,
  )
  if (!response?.ok) throw new LinkError("This Drop doesn't offer sign-in for apps.")
  // SAFETY: RFC 8414 metadata; the fields used are checked below.
  const metadata = (await response.json()) as Partial<Discovery>
  if (!metadata.authorization_endpoint || !metadata.token_endpoint || !metadata.registration_endpoint)
    throw new LinkError("This Drop doesn't let apps register for sign-in.")
  // SAFETY: the three required endpoints are present.
  return metadata as Discovery
}

async function client(drop: string, discovery: Discovery, redirectUri: string) {
  const clients = (await local.get("clients")) ?? {}
  const known = clients[drop]
  if (known?.redirectUri === redirectUri) return known.clientId
  const response = await fetch(discovery.registration_endpoint, {
    method: "POST",
    credentials: "omit",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "Drop browser extension",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  }).catch(() => undefined)
  if (!response?.ok) throw new LinkError("This Drop didn't register the extension.")
  // SAFETY: an RFC 7591 registration response.
  const { client_id: clientId } = (await response.json()) as { client_id?: string }
  if (!clientId) throw new LinkError("This Drop didn't register the extension.")
  await local.set("clients", { ...clients, [drop]: { clientId, redirectUri } })
  return clientId
}

async function forgetClient(drop: string) {
  const { [drop]: _gone, ...rest } = (await local.get("clients")) ?? {}
  await local.set("clients", rest)
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "")

export async function pkce() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))))
  return { verifier, challenge }
}

function account(idToken: string | undefined) {
  if (!idToken) return {}
  try {
    const payload = idToken.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/")
    const bytes = Uint8Array.from(atob(payload), (char) => char.charCodeAt(0))
    // SAFETY: an OIDC id_token payload; only its string claims are kept.
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>
    return {
      ...(typeof claims.name === "string" ? { name: claims.name } : {}),
      ...(typeof claims.email === "string" ? { email: claims.email } : {}),
    }
  } catch {
    return {}
  }
}

async function postToken(endpoint: string, form: Record<string, string>) {
  return fetch(endpoint, {
    method: "POST",
    credentials: "omit",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(form),
  })
}

let writes: Promise<unknown> = Promise.resolve()
export function serializeLinkWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = writes.then(task, task)
  writes = run.catch(() => {})
  return run
}

const generations = new Map<string, number>()
const generation = (drop: string) => generations.get(drop) ?? 0

export async function links(): Promise<Record<string, Link>> {
  const saved = await local.get("links")
  if (saved) return saved
  const previous = await local.get("link")
  return previous?.id ? { [previous.drop]: previous } : {}
}

async function replace(drop: string, saved?: Link) {
  const { [drop]: old, ...others } = await links()
  if (saved) others[drop] = saved
  await local.set("links", others)
  if (await local.get("link")) {
    await local.remove("link")
    await browser.storage.session.remove(["access", "index"])
  }
  if (old?.id === saved?.id && saved) return
  generations.set(drop, generation(drop) + 1)
  if (!old) return
  const access = await session.get(`access:${old.id}`)
  release(access?.token, old.refreshToken)
  await session.remove(`access:${old.id}`)
  await session.remove(`index:${old.id}`)
  for (const listener of unlinkListeners) listener(old.id)
}

async function save(drop: string, clientId: string, tokens: TokenResponse, started: number | Link) {
  const previous = typeof started === "number" ? undefined : started
  const refreshToken = tokens.refresh_token ?? previous?.refreshToken
  if (!tokens.access_token || !refreshToken)
    throw new LinkError("This Drop didn't return a token the extension can keep.")
  const saved: Link = {
    id: previous?.id ?? crypto.randomUUID(),
    drop,
    clientId,
    refreshToken,
    ...(previous?.name ? { name: previous.name } : {}),
    ...(previous?.email ? { email: previous.email } : {}),
    ...account(tokens.id_token),
  }
  const access: Access = {
    connection: saved.id,
    drop,
    token: tokens.access_token,
    expiresAt: Date.now() + tokens.expires_in * 1000,
  }
  return serializeLinkWrite(async () => {
    const changed = previous ? (await linked(drop))?.id !== previous.id : started !== generation(drop)
    if (changed || !(await deployments()).some((item) => item.drop === drop)) throw new Unlinked("The link changed.")
    hold(access.token, saved.refreshToken)
    await replace(drop, saved)
    await session.set(`access:${saved.id}`, access)
    return { ...saved, access }
  })
}

export interface LinkDeps {
  launch: (url: string) => Promise<string | undefined>
  redirectUri: string
}

const browserLink = (): LinkDeps => ({
  launch: (url) => browser.identity.launchWebAuthFlow({ url, interactive: true }),
  redirectUri: browser.identity.getRedirectURL(),
})

export async function link(drop: string, deps: LinkDeps = browserLink()) {
  const started = generation(drop)
  if (!(await deployments()).some((item) => item.drop === drop)) throw new Unlinked("The Drop address changed.")
  const discovery = await discover(drop)
  const clientId = await client(drop, discovery, deps.redirectUri)
  const { verifier, challenge } = await pkce()
  const state = base64url(crypto.getRandomValues(new Uint8Array(16)))
  const url = new URL(discovery.authorization_endpoint)
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: deps.redirectUri,
    scope: SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: notesResource(drop),
  }).toString()

  const returned = await deps.launch(url.href).catch((error: unknown) => {
    throw new LinkError(error instanceof Error ? error.message : "Sign-in closed.")
  })
  if (!returned) throw new LinkError("Sign-in closed.")
  const back = new URL(returned)
  if (back.searchParams.get("state") !== state) throw new LinkError("Sign-in came back for a different request.")
  const error = back.searchParams.get("error")
  if (error === "invalid_client") await forgetClient(drop)
  if (error) throw new LinkError(back.searchParams.get("error_description") ?? error)
  const code = back.searchParams.get("code")
  if (!code) throw new LinkError("Sign-in came back without a code.")

  const response = await postToken(discovery.token_endpoint, {
    grant_type: "authorization_code",
    client_id: clientId,
    code,
    code_verifier: verifier,
    redirect_uri: deps.redirectUri,
    resource: notesResource(drop),
  }).catch(() => undefined)
  if (!response) throw new LinkError("Couldn't reach the Drop.")
  // SAFETY: an OAuth token or error response.
  const body = (await response.json().catch(() => ({}))) as TokenResponse & { error?: string }
  if (body.error === "invalid_client") await forgetClient(drop)
  if (!response.ok) throw new LinkError(body.error ?? `The Drop answered ${response.status}.`)
  return save(drop, clientId, body, started)
}

type Saved = Awaited<ReturnType<typeof save>>

const refreshing = new Map<string, Promise<Saved>>()

export async function refresh(expected?: string): Promise<Saved> {
  const current = await requireLink(expected)
  const pending = refreshing.get(current.id)
  if (pending) return pending
  const task = renew(current).finally(() => refreshing.delete(current.id))
  refreshing.set(current.id, task)
  return task
}

async function renew(current: Link) {
  const discovery = await discover(current.drop)
  const response = await postToken(discovery.token_endpoint, {
    grant_type: "refresh_token",
    client_id: current.clientId,
    refresh_token: current.refreshToken,
    resource: notesResource(current.drop),
  }).catch(() => undefined)
  if (!response || response.status >= 500)
    throw new LinkError("Couldn't reach the Drop. The link is kept; try again later.")
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => undefined)
    const error = body && typeof body === "object" && "error" in body ? body.error : undefined
    if (response.status < 429 && (error === "invalid_grant" || error === "invalid_client")) {
      await unlink({ drop: current.drop, revoke: false, expected: current.id })
      throw new Unlinked("The Drop ended this link. Connect again.")
    }
    throw new LinkError(`The Drop answered ${response.status}. The link is kept; try again later.`)
  }
  // SAFETY: an OAuth token response.
  return save(current.drop, current.clientId, (await response.json()) as TokenResponse, current)
}

export async function accessToken(expected?: string): Promise<string> {
  const current = await requireLink(expected)
  const access = await session.get(`access:${current.id}`)
  if (access?.connection === current.id && access.expiresAt - EARLY > Date.now()) {
    hold(access.token, current.refreshToken)
    return access.token
  }
  return (await refresh(current.id)).access.token
}

export async function linked(drop?: string) {
  return (await links())[drop ?? (await currentDrop())]
}

export async function requireLink(expected?: string) {
  const current =
    expected === undefined ? await linked() : Object.values(await links()).find(({ id }) => id === expected)
  if (!current) throw new Unlinked("The link changed.")
  return current
}

export async function setDeployment(drop?: string) {
  await serializeLinkWrite(async () => {
    const current = await currentDrop()
    if (current === (drop ?? DEFAULT_DROP)) return
    if (!(await local.get("drops")) && (await linked(current))) await local.set("drops", await deployments())
    generations.set(current, generation(current) + 1)
    if (drop) await local.set("drop", drop)
    else await local.remove("drop")
  })
}

export async function unlink({
  drop,
  revoke = true,
  expected,
}: {
  drop?: string
  revoke?: boolean
  expected?: string
} = {}) {
  const current = await serializeLinkWrite(async () => {
    const address = drop ?? (await currentDrop())
    const stored = await linked(address)
    if (expected !== undefined && stored?.id !== expected) return
    await replace(address)
    return stored
  })
  if (!current || !revoke) return
  try {
    const { revocation_endpoint: endpoint } = await discover(current.drop)
    if (endpoint)
      await postToken(endpoint, {
        token: current.refreshToken,
        token_type_hint: "refresh_token",
        client_id: current.clientId,
      })
  } catch {}
}
