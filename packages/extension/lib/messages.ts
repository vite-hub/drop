import { browser } from "wxt/browser"
import type { ReviewHostRequest } from "../../../shared/review-host"
import type { toolbarDestination } from "./destinations"
import type { DropCheck } from "./deployment"
import type { Binding, PillStart } from "./host"

export type Hand = "press" | "everywhere"

interface Account {
  name?: string
  email?: string
}

export interface DropState {
  drop: string
  dropName?: string
  account?: Account
}

export interface State extends DropState {
  drops: DropState[]
  rules: Record<string, string>
  hand: Hand
  kept: string[]
  site?: SiteState
  capture?: {
    running?: boolean
    titles: string[]
    error?: string
    drop: string
    origin: string
    missing: MissingFiles[]
  }
}

export interface MissingFiles {
  origin: string
  count: number
  granted: boolean
}

export interface SiteState {
  origin: string
  page: string
  pattern?: string
  blocked?: "drop" | "own" | "unsupported"
  design?: string
  granted?: boolean
  kept: boolean
}

export type InjectResult =
  | { ok: true; origin: string }
  | { ok: false; reason: "no-grant" | "blocked" | "unsupported" | "failed"; error?: string }

export type LinkProblem = "closed" | "denied" | "open" | "failed"

export type LinkResult = { ok: true; state: State } | { ok: false; problem: LinkProblem; detail: string; state: State }

export interface PageRequests {
  "state.get": [{ tabId?: number }, State]
  "deployment.check": [{ drop: string }, DropCheck]
  "deployment.set": [{ drop: string }, State]
  "deployment.reset": [Record<string, never>, State]
  "deployment.add": [{ drop: string }, State]
  "deployment.remove": [{ drop: string }, State]
  "rule.set": [{ address: string; drop?: string; tabId?: number }, State]
  "link.start": [{ drop?: string }, LinkResult]
  "link.remove": [{ drop?: string }, State]
  "hand.set": [{ hand: Hand; tabId?: number }, State]
  "site.keep": [{ origin: string; keep: boolean; tabId?: number }, State]
  "capture.add": [
    { tabId: number; origin: string; drop: string; depth?: number; temporary?: boolean; design?: string },
    State,
  ]
  "capture.stop": [{ tabId: number }, State]
  "capture.recover": [{ tabId: number; temporary: string[] }, State]
  "capture.discard": [{ tabId: number }, State]
  "capture.save": [{ tabId: number; count: number }, State]
  "tab.inject": [{ tabId: number }, InjectResult]
}

export interface ContentRequests {
  "capture.progress": [
    Record<string, never>,
    (Pick<NonNullable<State["capture"]>, "titles" | "running" | "error"> & { missing: number }) | null,
  ]
  "pill.closed": [Record<string, never>, null]
  "destination.get": [Record<string, never>, Awaited<ReturnType<typeof toolbarDestination>>]
  "notes.targets": [Record<string, never>, PillStart]
  "review.host": [{ request: ReviewHostRequest; binding: Binding }, unknown]
}

export type Requests = PageRequests & ContentRequests
export type RequestType = keyof Requests
export type Message<K extends RequestType = RequestType> = { type: K } & Requests[K][0]

type Reply<K extends RequestType> = { ok: true; value: Requests[K][1] } | { ok: false; error: string }

class MessageError extends Error {}

export async function send<K extends RequestType>(type: K, payload: Requests[K][0]): Promise<Requests[K][1]> {
  // SAFETY: the background answers every message with a Reply for its type (lib/router.ts).
  const reply = (await browser.runtime.sendMessage({ ...payload, type })) as Reply<K> | undefined
  if (!reply) throw new MessageError(`No answer to ${type}`)
  if (!reply.ok) throw new MessageError(reply.error)
  return reply.value
}
