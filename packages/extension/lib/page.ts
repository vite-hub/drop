import { onScopeDispose, ref, watch, type Ref } from "vue"
import { browser } from "wxt/browser"
import { DEFAULT_DROP, normalizeDrop, originPattern } from "./deployment"
import { send, type Hand, type LinkProblem, type RequestType, type Requests, type State } from "./messages"
import { allowOrigin, hasOrigin } from "./permissions"

const ALL_SITES = "<all_urls>"

export { DEFAULT_DROP }

function allowDrop(input: string) {
  const drop = normalizeDrop(input)
  return drop ? allowOrigin(drop) : Promise.resolve(false)
}

function allowEverywhere() {
  return browser.permissions.request({ origins: [ALL_SITES] })
}

export async function releaseOrigin(origin: string, state: State | undefined) {
  const pattern = originPattern(origin)
  const used = [state?.drop ?? DEFAULT_DROP, ...(state?.kept ?? [])].some((item) => originPattern(item) === pattern)
  if (!used) await browser.permissions.remove({ origins: [pattern] }).catch(() => false)
}

export const hostOf = (origin: string) => (URL.canParse(origin) ? new URL(origin).host : origin)

const SECOND_LEVEL = new Set(["ac", "co", "com", "edu", "gov", "net", "org"])

/** What to call a Drop: ViteHub's own, or "Acme Drop" for the one at drop.acme.dev or drop.acme.co.uk. */
export function dropTitle(drop: string) {
  if (drop === DEFAULT_DROP) return "ViteHub Drop"
  const labels = new URL(drop).hostname.split(".")
  const name = labels.at(labels.length > 2 && SECOND_LEVEL.has(labels.at(-2)!) ? -3 : -2)
  return name && /^[a-z][a-z\d-]*$/i.test(name) ? `${name[0]!.toUpperCase()}${name.slice(1)} Drop` : "Your team's Drop"
}

export function useBackground() {
  const state = ref<State>()
  const error = ref<string>()
  const busy = ref<RequestType>()

  async function act<K extends RequestType>(type: K, payload: Requests[K][0]) {
    busy.value = type
    error.value = undefined
    try {
      const value = await send(type, payload)
      // SAFETY: callers pass only messages that answer with State; the others go through send() directly.
      state.value = value as State
      return true
    } catch (caught) {
      error.value = caught instanceof Error ? caught.message : String(caught)
      return false
    } finally {
      busy.value = undefined
    }
  }

  return { state, error, busy, act }
}

export type ConnectProblem = "permission" | LinkProblem

export function useSiteAccess(state: Ref<State | undefined>) {
  const siteAccess = ref<boolean>()

  async function checkAccess() {
    const drop = state.value?.drop
    if (!drop) return
    const granted = await hasOrigin(drop).catch(() => undefined)
    if (state.value?.drop === drop) siteAccess.value = granted
  }

  watch(
    () => state.value?.drop,
    () => {
      siteAccess.value = undefined
      void checkAccess()
    },
    { immediate: true },
  )
  browser.permissions.onAdded.addListener(checkAccess)
  browser.permissions.onRemoved.addListener(checkAccess)
  onScopeDispose(() => {
    browser.permissions.onAdded.removeListener(checkAccess)
    browser.permissions.onRemoved.removeListener(checkAccess)
  })
  return siteAccess
}

export function useConnect(state: Ref<State | undefined>) {
  const problem = ref<ConnectProblem>()
  const detail = ref("")
  const connecting = ref(false)
  const siteAccess = useSiteAccess(state)

  watch(
    () => state.value?.drop,
    () => (problem.value = undefined),
  )

  async function connect() {
    problem.value = undefined
    const drop = state.value?.drop
    if (!drop) return false
    connecting.value = true
    try {
      if (!siteAccess.value) siteAccess.value = await allowDrop(drop)
      if (!siteAccess.value) {
        problem.value = "permission"
        return false
      }
      if (state.value?.account) return true
      const result = await send("link.start", {})
      state.value = result.state
      if (result.ok) return true
      problem.value = result.problem
      detail.value = result.detail
      return false
    } catch (caught) {
      problem.value = "failed"
      detail.value = caught instanceof Error ? caught.message : String(caught)
      return false
    } finally {
      connecting.value = false
    }
  }

  return { problem, detail, connecting, connect, siteAccess }
}

export type HandOutcome = "saved" | "denied" | "failed"

export function setHand(
  next: Hand,
  current: Hand | undefined,
  act: (type: "hand.set", payload: { hand: Hand }) => Promise<boolean>,
): Promise<HandOutcome> {
  const save = async () => ((await act("hand.set", { hand: next })) ? "saved" : "failed")
  if (next === current) return Promise.resolve("saved")
  if (next === "press") return save()
  return allowEverywhere().then((granted) => (granted ? save() : "denied"))
}

export async function shortcutKeys() {
  const commands = await browser.commands.getAll().catch(() => [])
  const shortcut = commands.find((command) => command.name === "toggle-pill")?.shortcut
  if (!shortcut) return []
  return shortcut.includes("+") ? shortcut.split("+") : shortcut.split("")
}

export const isBeta = (version: string) => version.split(".").length > 3
