import type { DocWidth } from "#shared/doc-width"
import { injectRelativeNow } from "vite-hub/ui/headless"
import type { DeviceFrameSize } from "vite-hub/ui"
import type { PillLayout } from "~/utils/pill-layout"

const year = 60 * 60 * 24 * 365

export const useFolderPreviewWidth = () =>
  useCookie<number>("drop-folder-preview-width", { default: () => 22, maxAge: year, sameSite: "lax" })

export const useDropsView = () =>
  useCookie<"pinned" | "recent" | "folders">("drop-drops-view", {
    default: () => "pinned",
    maxAge: year,
    sameSite: "lax",
  })
export const useDropsLayout = () =>
  useCookie<"grid" | "list">("drop-drops-layout", { default: () => "grid", maxAge: year, sameSite: "lax" })
export const useDocWidth = () =>
  useCookie<DocWidth>("drop-doc-width", { default: () => "readable", maxAge: year, sameSite: "lax" })

export const useZen = () => useCookie<boolean>("drop-zen", { default: () => false, maxAge: year, sameSite: "lax" })

export const useCommentsShown = () =>
  useCookie<boolean>("drop-comments-shown", { default: () => true, maxAge: year, sameSite: "lax" })

export const useDeviceSize = () =>
  useCookie<DeviceFrameSize>("drop-device-mode", {
    default: () => ({ on: false, id: "iphone", width: 393, height: 852, zoom: null }),
    maxAge: year,
    sameSite: "lax",
  })

export const usePageCardAtTop = () =>
  useCookie<boolean>("drop-page-card-top", { default: () => false, maxAge: year, sameSite: "lax" })

export const useGetStartedHidden = () =>
  useCookie<boolean>("drop-get-started-hidden", { default: () => false, maxAge: year, sameSite: "lax" })

export function useReleaseNotice() {
  const { version, releaseTitle } = useRuntimeConfig().public
  const seen = useCookie("drop-seen-version", { default: () => version, maxAge: year, sameSite: "lax" })
  const unread = computed(() => !!releaseTitle && version.localeCompare(seen.value, "en", { numeric: true }) > 0)
  function markRead() {
    if (unread.value) seen.value = version
  }
  return { version, releaseTitle, to: `/docs/changelog#v${version}`, unread, markRead }
}

export interface SidebarNav {
  size: number
  collapsed: boolean
}

const savedSidebar = () => useCookie<SidebarNav | null>("drop-sidebar-nav").value

export const useSidebarCollapsed = () => useState<boolean>("drop-sidebar-collapsed", () => !!savedSidebar()?.collapsed)

export const useInboxSidebarOpen = () =>
  useState<boolean>(
    "drop-inbox-sidebar-open",
    () => useCookie<boolean | undefined>("drop-inbox-sidebar-open").value ?? false,
  )

export const useOpenedOnLink = () =>
  useState<boolean>("drop-opened-on-link", () => import.meta.server && useRoute().name === "d-id-slug")

export function useSidebarHidden() {
  const route = useRoute()
  const collapsed = useSidebarCollapsed()
  const inboxOpen = useInboxSidebarOpen()
  const onLink = useOpenedOnLink()
  const inInbox = computed(() => route.path === "/inbox")
  const hidden = computed(() => (inInbox.value ? !inboxOpen.value : collapsed.value || onLink.value))
  function toggle() {
    if (inInbox.value) {
      inboxOpen.value = !inboxOpen.value
      return
    }
    const fold = !hidden.value
    onLink.value = false
    collapsed.value = fold
  }
  return { hidden, toggle }
}

export const useTreeOpen = () => useState<Record<string, boolean>>("drop-tree-open", () => ({}))

export const useRelativeNow = () => injectRelativeNow()!

export const COPY_MS = 1400

export function useCopy() {
  const notify = useNotify()
  const { copy: write } = useClipboard({ legacy: true })
  const last = ref<string>()
  const { start } = useTimeoutFn(() => (last.value = undefined), COPY_MS, { immediate: false })
  type Options = { key?: string; announce?: string }
  function done({ key = "", announce }: Options) {
    last.value = key
    start()
    if (announce) notify.done(announce)
  }
  function failed(error: unknown) {
    reportClientError("copy", error)
    notify.alert("Couldn't copy")
  }
  return {
    copied: (key = "") => last.value === key,
    copy: async (text: string, options: Options = {}) => {
      try {
        await write(text)
        done(options)
      } catch (error) {
        failed(error)
      }
    },
    copyLoading: async (text: Promise<string>, options: Options = {}) => {
      try {
        if ("ClipboardItem" in globalThis && navigator.clipboard?.write)
          await navigator.clipboard.write([
            new ClipboardItem({ "text/plain": text.then((value) => new Blob([value], { type: "text/plain" })) }),
          ])
        else await write(await text)
        done(options)
      } catch (error) {
        failed(error)
      }
    },
  }
}

export function usePillLayout(inbox: boolean) {
  const defaults = inbox ? INBOX_PILL_DEFAULT : PILL_DEFAULT
  const saved = useCookie<PillLayout>(inbox ? "drop-inbox-pill-layout" : "drop-pill-layout", {
    default: () => defaults,
    maxAge: year,
    sameSite: "lax",
  })
  const layout = computed({ get: () => currentPill(saved.value, inbox), set: (value) => (saved.value = value) })
  return { layout, defaults }
}
