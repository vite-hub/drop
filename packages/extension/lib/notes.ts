import { parseCommentFields } from "../../../shared/comment-fields"
import { siteMatches } from "../../../shared/review"
import type { ReviewSession, ReviewTarget } from "../../../shared/review-host"
import { base64 } from "../../../shared/utils/bytes"
import { accessToken, EARLY, linked, onUnlink, refresh, requireLink, serializeLinkWrite, Unlinked } from "./oauth"
import { hold, release } from "./secrets"
import { session as stored, type SiteIndex } from "./storage"

const INDEX_FRESH = 5 * 60_000

export const NOTES_TARGET: ReviewTarget = { id: "notes", name: "My notes", access: "Private" }

export class NotesError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
  }
}

async function notes(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> },
  expected?: string,
) {
  const { drop: base, id } = await requireLink(expected)
  for (const renew of [false, true]) {
    const token = renew ? (await refresh(id)).access.token : await accessToken(id)
    await requireLink(id)
    const response = await fetch(`${base}/api/review/notes/${path}`, {
      method: init.method ?? "GET",
      credentials: "omit",
      headers: {
        accept: "application/json",
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
        ...init.headers,
        authorization: `Bearer ${token}`,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
    await requireLink(id)
    if (response.status !== 401) return response
  }
  throw new NotesError("The Drop refused this account's token.", 401)
}

async function json(response: Response) {
  if (!response.ok) throw new NotesError(`The Drop answered ${response.status}.`, response.status)
  const body: unknown = await response.json()
  return body
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null

function originsOf(body: unknown) {
  const list = isRecord(body) && Array.isArray(body.origins) ? body.origins : []
  return list.filter((item): item is string => typeof item === "string")
}

const indexing = new Map<string, { task: Promise<SiteIndex>; added: string[] }>()

async function loadIndex(base: string, id: string, cached: SiteIndex | undefined, added: string[]) {
  const response = await notes("index", cached?.etag ? { headers: { "if-none-match": cached.etag } } : {}, id)
  const at = Date.now()
  const next: SiteIndex =
    cached && response.status === 304
      ? { ...cached, at }
      : await json(response).then((body) => {
          const etag = response.headers.get("etag")
          return {
            drop: base,
            connection: id,
            origins: originsOf(body),
            at,
            ...(etag ? { etag } : {}),
            ...(isRecord(body) && body.wholePageComments === true ? { wholePageComments: true as const } : {}),
          }
        })
  return serializeLinkWrite(async () => {
    await requireLink(id)
    for (const origin of added) addOrigin(next, origin)
    await writeIndex(next)
    return next
  })
}

const reading = new Map<string, Promise<SiteIndex | undefined>>()

function writeIndex(index: SiteIndex) {
  reading.delete(index.connection)
  return stored.set(`index:${index.connection}`, index)
}

function readIndex(id: string) {
  const pending = reading.get(id)
  if (pending) return pending
  const task = stored.get(`index:${id}`).finally(() => {
    if (reading.get(id) === task) reading.delete(id)
  })
  reading.set(id, task)
  return task
}

export async function siteIndex({ fresh = false, expected }: { fresh?: boolean; expected?: string } = {}) {
  const link = expected === undefined ? await linked() : await requireLink(expected)
  if (!link) return undefined
  const cached = await readIndex(link.id)
  const pending = indexing.get(link.id)
  if (pending) return pending.task
  const usable = cached?.connection === link.id ? cached : undefined
  if (usable && !fresh && Date.now() - usable.at < INDEX_FRESH) return usable
  const added: string[] = []
  const task = loadIndex(link.drop, link.id, usable, added).finally(() => indexing.delete(link.id))
  indexing.set(link.id, { task, added })
  return task
}

export async function lastIndex(from: string, expected?: string) {
  const id = expected ?? (await linked(from))?.id
  return id ? readIndex(id) : undefined
}

export const indexed = (index: SiteIndex | undefined, origin: string) =>
  !!index && index.origins.some((address) => siteMatches(address, origin))

function addOrigin(index: SiteIndex, origin: string) {
  if (indexed(index, origin)) return false
  index.origins.push(origin)
  delete index.etag
  return true
}

function remember(origin: string, id: string) {
  return serializeLinkWrite(async () => {
    const index = await stored.get(`index:${id}`)
    if (index?.connection === id && addOrigin(index, origin)) {
      await writeIndex(index)
    }
    indexing.get(id)?.added.push(origin)
  })
}

function targetsOf(body: unknown) {
  const list = isRecord(body) && Array.isArray(body.targets) ? body.targets : []
  const targets = list.flatMap((item): ReviewTarget[] => {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      typeof item.name !== "string" ||
      typeof item.access !== "string"
    )
      return []
    const { id, name, access } = item
    const fields = id !== NOTES_TARGET.id && item.fields !== undefined ? parseCommentFields(item.fields) : undefined
    return [{ id, name, access, ...(fields ? { fields } : {}) }]
  })
  return targets.some((target) => target.id === NOTES_TARGET.id) ? targets : [...targets, NOTES_TARGET]
}

export async function siteTargets(origin: string, expected?: string) {
  return targetsOf(await json(await notes("targets", { method: "POST", body: { origin } }, expected)))
}

interface Held {
  token: string
  expiresAt: number
  reply: ReviewSession
}

const sessions = new Map<string, Held>()
const opening = new Map<string, Promise<Held | null>>()

onUnlink((id) => {
  reading.delete(id)
  for (const [key, { token }] of sessions) {
    if (!key.startsWith(`${id}\n`)) continue
    release(token)
    sessions.delete(key)
  }
})

const sessionKey = (base: string, origin: string, target: string) => `${base}\n${origin}\n${target}`

function live(key: string) {
  const held = sessions.get(key)
  return held && held.expiresAt - EARLY > Date.now() ? held : undefined
}

export async function reviewSession(
  origin: string,
  target: string,
  { create = false, expected }: { create?: boolean; expected?: string } = {},
) {
  const { id } = await requireLink(expected)
  const key = sessionKey(id, origin, target)
  const cached = live(key)
  if (cached) return cached
  for (let pending = opening.get(key); pending; pending = opening.get(key)) {
    const found = await pending
    if (found || !create) return found
  }
  const started = open(key, origin, target, create, id).finally(() => {
    if (opening.get(key) === started) opening.delete(key)
  })
  opening.set(key, started)
  return started
}

async function open(key: string, origin: string, target: string, create: boolean, id: string) {
  const response = await notes(
    "session",
    {
      method: "POST",
      body: { origin, target, ...(create ? { create: true } : {}) },
    },
    id,
  )
  if (response.status === 404 && !create) return null
  const body = await json(response)
  const { token, expiresAt, name, title } = isRecord(body) ? body : {}
  if (typeof token !== "string" || typeof expiresAt !== "number")
    throw new NotesError("The Drop sent no review session.")
  await requireLink(id)
  hold(token)
  const previous = sessions.get(key)
  if (previous) release(previous.token)
  const held: Held = {
    token,
    expiresAt,
    reply: { name: typeof name === "string" ? name : "", expiresAt, ...(typeof title === "string" ? { title } : {}) },
  }
  sessions.set(key, held)
  if (create) await remember(origin, id)
  return held
}

export async function forgetSession(origin: string, target: string, token?: string, expected?: string) {
  const id = expected ?? (await linked())?.id
  if (!id) return
  const key = sessionKey(id, origin, target)
  const held = sessions.get(key)
  if (!held || (token && held.token !== token)) return
  sessions.delete(key)
  release(held.token)
}

function reviewUrl(base: string, path: string) {
  if (!path.startsWith("/")) return undefined
  const url = new URL(path, base)
  if (url.origin !== base) return undefined
  if (!url.pathname.startsWith("/api/review/") || url.pathname.startsWith("/api/review/notes")) return undefined
  return url
}

const TEXT = /^(text\/|application\/(json|[\w.+-]+\+json|javascript|xml))/

export interface HostReply {
  status: number
  type?: string
  text?: string
  base64?: string
}

export const ENDED: HostReply = {
  status: 401,
  type: "application/json",
  text: JSON.stringify({ message: "Your review session ended. Connect again to comment." }),
}

export const sessionEnded = (error: unknown) =>
  error instanceof Unlinked || (error instanceof NotesError && error.status === 401)

type ReviewFetchInit = { method: string; body?: () => BodyInit; type?: string; mutation?: boolean }

export async function reviewFetch(
  origin: string,
  target: string,
  path: string,
  init: ReviewFetchInit,
  expected?: string,
): Promise<HostReply> {
  try {
    return await fetchReview(origin, target, path, init, expected)
  } catch (error) {
    if (sessionEnded(error)) return ENDED
    throw error
  }
}

async function fetchReview(
  origin: string,
  target: string,
  path: string,
  init: ReviewFetchInit,
  expected?: string,
): Promise<HostReply> {
  const { drop: base, id } = await requireLink(expected)
  const url = reviewUrl(base, path)
  if (!url) throw new NotesError("That path isn't part of the review API.")
  for (const retry of [false, true]) {
    const held = await reviewSession(origin, target, { expected: id })
    if (!held) return ENDED
    await requireLink(id)
    const response = await fetch(url, {
      method: init.method,
      credentials: "omit",
      headers: { authorization: `Bearer ${held.token}`, ...(init.type ? { "content-type": init.type } : {}) },
      body: init.body?.(),
    })
    const committed = response.ok && init.mutation
    if (!committed) await requireLink(id)
    if (response.status === 401 && !retry) {
      await forgetSession(origin, target, held.token, id)
      continue
    }
    const type = response.headers.get("content-type") ?? undefined
    if ([204, 205, 304].includes(response.status)) return { status: response.status, ...(type ? { type } : {}) }
    const reply =
      type === undefined || TEXT.test(type)
        ? { status: response.status, ...(type ? { type } : {}), text: await response.text() }
        : { status: response.status, type, base64: base64(new Uint8Array(await response.arrayBuffer())) }
    if (!committed) await requireLink(id)
    return reply
  }
  return ENDED
}
