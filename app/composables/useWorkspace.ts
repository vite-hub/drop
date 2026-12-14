export const useMobileSidebar = () => useState("workspace-nav-open", () => false)

export function defineShortcuts(shortcuts: Partial<Record<"/" | "escape" | "meta_b" | "meta_k", () => unknown>>) {
  onKeyStroke((event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return
    const mod = usesCommandKey() ? event.metaKey : event.ctrlKey
    if (!mod && (event.ctrlKey || event.metaKey)) return
    const key = event.key.toLowerCase()
    const shortcut = mod ? "meta_" + key : key
    const actions: Record<string, (() => unknown) | undefined> = shortcuts
    const action = actions[shortcut]
    if (!action) return
    const origin = event.composedPath()[0]
    if (
      origin instanceof HTMLElement &&
      (origin.getRootNode() !== document ||
        (shortcut !== "meta_k" &&
          (origin.isContentEditable ||
            origin.closest("input,textarea,select,[role=dialog],[role=menu],[role=listbox]"))))
    )
      return
    event.preventDefault()
    action()
  })
}
