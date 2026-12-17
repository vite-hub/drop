import type { AgentConversation } from "#shared/agent-thread"
import type { PageAction } from "#shared/page-actions"

export function useAgentAction(
  conversation: Ref<AgentConversation | undefined>,
  refresh: () => Promise<void>,
  press: (id: string, requestId: string, version: number) => Promise<void>,
) {
  const pending = ref<{ action: PageAction; version: number; requestId: string }>()
  const action = computed(() => pending.value?.action)
  const error = ref<string>()
  const pressing = ref(false)
  let asking = false

  const dismiss = () => (pending.value = undefined)
  watch(() => conversation.value?.version, dismiss, { flush: "sync" })

  async function ask(id: string) {
    if (asking || pending.value || pressing.value) return
    asking = true
    error.value = undefined
    try {
      await refresh()
      const current = conversation.value
      const declared = current?.pageActions.find((item) => item.id === id)
      if (current && declared)
        pending.value = { action: declared, version: current.version, requestId: crypto.randomUUID() }
    } finally {
      asking = false
    }
  }

  async function confirm() {
    const reviewed = pending.value
    if (!reviewed || pressing.value) return false
    pressing.value = true
    error.value = undefined
    try {
      await press(reviewed.action.id, reviewed.requestId, reviewed.version)
      dismiss()
      return true
    } catch (cause) {
      if (cause && typeof cause === "object" && "status" in cause && cause.status === 409) {
        dismiss()
        await refresh()
      }
      error.value = errorText(cause, "Couldn’t send. Try again.")
      return false
    } finally {
      pressing.value = false
    }
  }

  return { action, error, pressing, ask, confirm, dismiss }
}
