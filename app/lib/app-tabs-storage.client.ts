import * as v from "valibot"
import type { AppTabs } from "~/utils/app-tabs"

const STORED = "drop-app-tabs"
const StoredTabs = v.object({
  account: v.string(),
  tabs: v.pipe(v.array(v.object({ id: v.string(), path: v.string(), title: v.string() })), v.nonEmpty()),
  active: v.string(),
  next: v.optional(v.object({ id: v.string(), path: v.string(), closing: v.optional(v.string()) })),
})

export function storedTabs(account: string): AppTabs {
  try {
    const stored = v.safeParse(StoredTabs, JSON.parse(sessionStorage.getItem(STORED) ?? "null"))
    if (stored.success && stored.output.account === account) {
      const { tabs, active, next } = stored.output
      return { tabs, active, next }
    }
    sessionStorage.removeItem(STORED)
  } catch (error) {
    reportClientError("app-tabs", error)
  }
  return { tabs: [], active: "" }
}

export function saveTabs(account: string, state: AppTabs) {
  try {
    if (state.tabs.length) sessionStorage.setItem(STORED, JSON.stringify({ ...state, account }))
    else sessionStorage.removeItem(STORED)
  } catch (error) {
    reportClientError("app-tabs", error)
  }
}
