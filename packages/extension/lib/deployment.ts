import { local, type Deployment } from "./storage"

export const DEFAULT_DROP = "https://drop.vitehub.dev"

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"])

export type DropProblem = "invalid-address" | "unreachable" | "not-a-drop" | "outdated" | "redirects" | "server-error"

export type DropCheck =
  | { ok: true; drop: string; name: string; version: string; content?: string }
  | { ok: false; error: DropProblem; status?: number }
  | { ok: false; error: "elsewhere"; drop: string }

export function parseAddress(input: string) {
  const text = input.trim()
  const url = URL.parse(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  if (url && !url.username && !url.password) return url
}

export function normalizeDrop(input: string): string | undefined {
  const url = parseAddress(input)
  if (!url) return undefined
  if (url.protocol === "https:") return url.origin
  if (url.protocol === "http:" && LOOPBACK.has(url.hostname)) return url.origin
  return undefined
}

export function originPattern(origin: string) {
  const { protocol, hostname } = new URL(origin)
  return `${protocol}//${hostname}/*`
}

export function matchesContentOrigin(origin: string, pattern: string | undefined) {
  if (!pattern) return false
  const source = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\/]/g, "\\$&"))
    .join("[^./:]+")
  return new RegExp(`^${source}$`).test(origin)
}

export async function currentDrop() {
  return (await local.get("drop")) ?? DEFAULT_DROP
}

export async function deployments(): Promise<Deployment[]> {
  const drop = await currentDrop()
  const saved = await local.get("drops")
  const home = saved?.find((item) => item.drop === drop) ?? (await local.get("hello"))
  return [home?.drop === drop ? home : { drop }, ...(saved ?? []).filter((item) => item.drop !== drop)]
}

export async function remember({ drop, name, content }: Deployment) {
  const others = (await deployments()).filter((item) => item.drop !== drop)
  await local.set("drops", [...others, { drop, name, content }])
}

export async function checkDrop(input: string, fetcher: typeof fetch = fetch): Promise<DropCheck> {
  const drop = normalizeDrop(input)
  if (!drop) return { ok: false, error: "invalid-address" }
  let response: Response
  try {
    response = await fetcher(`${drop}/api/review/notes/hello`, {
      credentials: "omit",
      headers: { accept: "application/json" },
      redirect: "manual",
    })
  } catch {
    return { ok: false, error: "unreachable" }
  }
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400))
    return { ok: false, error: "redirects" }
  if (response.status >= 500) return { ok: false, error: "server-error", status: response.status }
  if (response.status === 404 && (await offersSignIn(drop, fetcher))) return { ok: false, error: "outdated" }
  if (!response.ok) return { ok: false, error: "not-a-drop", status: response.status }
  const hello: unknown = await response.json().catch(() => undefined)
  if (!isHello(hello)) return { ok: false, error: "not-a-drop" }
  const home = normalizeDrop(hello.drop)
  if (home && home !== drop) return { ok: false, error: "elsewhere", drop: home }
  return {
    ok: true,
    drop,
    name: hello.name,
    version: hello.version,
    ...(typeof hello.content === "string" ? { content: hello.content } : {}),
  }
}

async function offersSignIn(drop: string, fetcher: typeof fetch) {
  const response = await fetcher(`${drop}/.well-known/oauth-authorization-server`, {
    credentials: "omit",
    headers: { accept: "application/json" },
    redirect: "manual",
  }).catch(() => undefined)
  if (!response?.ok) return false
  const metadata: unknown = await response.json().catch(() => undefined)
  return !!metadata && typeof metadata === "object" && "authorization_endpoint" in metadata
}

function isHello(value: unknown): value is { drop: string; name: string; version: string; content?: unknown } {
  if (!value || typeof value !== "object") return false
  return (
    "drop" in value &&
    typeof value.drop === "string" &&
    "name" in value &&
    typeof value.name === "string" &&
    "version" in value &&
    typeof value.version === "string"
  )
}
