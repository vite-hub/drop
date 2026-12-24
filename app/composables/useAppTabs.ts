import type { AppTabs } from "~/utils/app-tabs"
import type { AppKey } from "#shared/app-keys"
import { saveTabs, storedTabs } from "~/lib/app-tabs-storage.client"

export const useAppTabs = createGlobalState(() => {
  const router = useRouter()
  const state = shallowRef<AppTabs>({ tabs: [], active: "" })
  const tabs = computed(() => state.value.tabs)
  const active = computed(() => state.value.active)

  const claimEntry = () => history.replaceState({ ...history.state, appTab: active.value }, "")
  function rename(id: string, change: { path?: string; title?: string }) {
    state.value = { ...state.value, tabs: tabs.value.map((tab) => (tab.id === id ? { ...tab, ...change } : tab)) }
  }
  function visit(path: string) {
    state.value = visitPage(state.value, path, history.state?.appTab)
    claimEntry()
  }

  async function select(id: string, closing?: string) {
    const tab = tabs.value.find((item) => item.id === id)
    if (!tab || id === active.value) return
    rename(active.value, { path: location.pathname + location.search + location.hash })
    state.value = { ...state.value, next: { id, path: tab.path, closing } }
    if (tab.path === router.currentRoute.value.fullPath) {
      const title = tabs.value.find((item) => item.id === active.value)?.title
      state.value = visitPage(state.value, tab.path)
      if (title) rename(id, { title })
      return claimEntry()
    }
    await navigateTo(tab.path, { external: !router.resolve(tab.path).matched.length })
  }
  function open(path = HOME_TAB, { title, background = false }: { title?: string; background?: boolean } = {}) {
    const tab = createTab(path, title)
    state.value = { ...state.value, tabs: [...tabs.value, tab] }
    if (!background) void select(tab.id)
  }
  function close(id: string) {
    if (tabs.value.length < 2) return
    if (id === active.value) void select(tabAfterClosing(state.value, id)!.id, id)
    else state.value = removeTab(state.value, id)
  }

  const tabsShown = useMediaQuery(APP_TABS_WINDOW)
  const several = computed(() => tabs.value.length > 1)
  const enabledKeys = computed<AppKey[]>(() => {
    if (!tabsShown.value) return []
    return several.value ? ["new_tab", "close_tab", "next_tab", "previous_tab"] : ["new_tab"]
  })
  function press(key: AppKey) {
    if (!enabledKeys.value.includes(key)) return false
    if (key === "new_tab") open()
    else if (key === "close_tab") close(active.value)
    else void select(tabBeside(state.value, key === "next_tab" ? 1 : -1)!.id)
    return true
  }
  function relay(key: AppKey) {
    if (import.meta.client && navigator.userActivation.isActive) press(key)
  }

  function start() {
    const { data: me } = useNuxtData<{ id: string } | null>(keys.me)
    const account = computed(() => me.value?.id ?? "")
    let before = storedTabs(account.value)
    state.value = before
    watch(state, (value) => saveTabs(account.value, value), { flush: "sync" })
    watch(
      account,
      () => {
        // A late launch callback must also forget the previous account's snapshot.
        before = { tabs: [], active: "" }
        state.value = before
        visit(HOME_TAB)
      },
      { flush: "sync" },
    )
    router.afterEach((to, _, failure) => {
      if (!failure) visit(to.fullPath)
    })
    visit(router.currentRoute.value.fullPath)
    const title = useTitle(null, { observe: true })
    watch(
      title,
      (now) => {
        if (now) rename(active.value, { title: now.replace(/ · Drop$/, "") })
      },
      { immediate: true },
    )
    return function launched() {
      if (!before.tabs.length) return
      state.value = launchPage(before, router.currentRoute.value.fullPath)
      rename(active.value, { title: title.value?.replace(/ · Drop$/, "") || "Drop" })
      claimEntry()
    }
  }

  return { tabs, active, keys: enabledKeys, select, open, close, press, relay, start }
})
