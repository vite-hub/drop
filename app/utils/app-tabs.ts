export interface AppTab {
  id: string
  path: string
  title: string
}

export interface AppTabs {
  tabs: AppTab[]
  active: string
  next?: { id: string; path: string; closing?: string }
}

export const HOME_TAB = "/drops"

export const createTab = (path: string, title = "Drop"): AppTab => ({ id: crypto.randomUUID(), path, title })

export const removeTab = (state: AppTabs, id: string | undefined): AppTabs => ({
  ...state,
  tabs: state.tabs.filter((tab) => tab.id !== id),
})

export function visitPage({ tabs, active, next }: AppTabs, path: string, owner?: string): AppTabs {
  const has = (id?: string) => tabs.some((tab) => tab.id === id)
  const landed = next?.path === path && has(next.id) ? next : undefined
  const id = owner && has(owner) ? owner : (landed?.id ?? active)
  if (!has(id)) {
    const tab = createTab(path)
    return { tabs: [...tabs, tab], active: tab.id }
  }
  const moved = tabs.map((tab) => (tab.id === id ? { ...tab, path } : tab))
  return removeTab({ tabs: moved, active: id }, landed?.closing)
}

const pageKey = (path: string) => {
  const url = new URL(path, "https://drop.invalid")
  const drop = url.pathname.match(/^\/(?:d|drops)\/([\w-]+)/)?.[1]
  return drop ? `${drop}@${url.searchParams.get("v") ?? ""}` : url.pathname + url.search
}

export function launchPage({ tabs }: AppTabs, path: string): AppTabs {
  const open = tabs.find((tab) => pageKey(tab.path) === pageKey(path))
  const tab = open ? { ...open, path } : createTab(path)
  return { tabs: open ? tabs.map((item) => (item === open ? tab : item)) : [...tabs, tab], active: tab.id }
}

export function tabBeside({ tabs, active }: AppTabs, step: number) {
  const at = tabs.findIndex((tab) => tab.id === active)
  return tabs[(at + step + tabs.length) % tabs.length]
}

export function tabAfterClosing({ tabs }: AppTabs, id: string) {
  const at = tabs.findIndex((tab) => tab.id === id)
  return tabs[at + 1] ?? tabs[at - 1]
}
