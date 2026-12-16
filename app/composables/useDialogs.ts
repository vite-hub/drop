import type { Component } from "vue"

const ConfirmModal = defineAsyncComponent(() => import("~/components/ConfirmModal.vue"))
const PromptModal = defineAsyncComponent(() => import("~/components/PromptModal.vue"))
const SiteModal = defineAsyncComponent(() => import("~/components/SiteModal.vue"))
const FolderModal = defineAsyncComponent(() => import("~/components/FolderModal.vue"))
const ReleaseModal = defineAsyncComponent(() => import("~/components/ReleaseModal.vue"))
const MoveModal = defineAsyncComponent(() => import("~/components/MoveModal.vue"))

interface Dialog {
  key: symbol
  component: Component
  props: object
  close: (result?: unknown) => void
}
const stack: InjectionKey<ShallowRef<Dialog[]>> = Symbol("dialogs")
export function provideDialogs() {
  const dialogs = shallowRef<Dialog[]>([])
  provide(stack, dialogs)
  return dialogs
}

export function useDialog<T extends Component & (new () => { $props: { onClose?: (value: never) => void } })>(
  component: T,
) {
  type Props = InstanceType<T>["$props"]
  type Result = Parameters<NonNullable<Props["onClose"]>>[0]
  const dialogs = inject(stack)!
  const active = new Set<Dialog>()
  onScopeDispose(() => {
    for (const dialog of active) dialog.close()
  })
  return (props: Omit<Props, "onClose">) =>
    new Promise<Result | undefined>((resolve) => {
      const dialog: Dialog = {
        key: Symbol(),
        component,
        props,
        close(result) {
          active.delete(dialog)
          dialogs.value = dialogs.value.filter((d) => d !== dialog)
          // SAFETY: the dialog receives its own component's close event, or no result on scope disposal.
          resolve(result as Result | undefined)
        },
      }
      active.add(dialog)
      dialogs.value = [...dialogs.value, dialog]
    })
}

export function useConfirm() {
  const open = useDialog(ConfirmModal)
  return async (props: Parameters<typeof open>[0]) => Boolean(await open(props))
}

export function usePrompt() {
  const open = useDialog(PromptModal)
  return async (props: Parameters<typeof open>[0]) => (await open(props)) ?? null
}

export function useSiteDialog() {
  const open = useDialog(SiteModal)
  return async () => (await open({})) ?? null
}

export function useFolderDialog() {
  const open = useDialog(FolderModal)
  return async (props: Parameters<typeof open>[0] = {}) => (await open(props)) ?? null
}

export function useMoveDialog() {
  const open = useDialog(MoveModal)
  return async (props: Parameters<typeof open>[0]) => Boolean(await open(props))
}

export function useReleaseDialog() {
  const open = useDialog(ReleaseModal)
  return (restoreFocus: () => void) => open({ restoreFocus })
}
