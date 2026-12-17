import type { AgentConversation } from "#shared/agent-thread"

export function useAgentAction(
  conversation: Ref<AgentConversation | undefined>,
  refresh: () => Promise<void>,
  press: (id: string, requestId: string) => Promise<void>,
) {
  const asked = ref<string>()
  const action = computed(() => conversation.value?.pageActions.find(({ id }) => id === asked.value))
  const error = ref<string>()
  const pressing = ref(false)
  let requestId = crypto.randomUUID()

  async function ask(id: string) {
    if (asked.value) return
    asked.value = id
    requestId = crypto.randomUUID()
    error.value = undefined
    await refresh()
    if (asked.value === id && !action.value) asked.value = undefined
  }

  async function confirm() {
    if (!asked.value || pressing.value) return false
    pressing.value = true
    error.value = undefined
    try {
      await press(asked.value, requestId)
      asked.value = undefined
      return true
    } catch (cause) {
      error.value = errorText(cause, "Couldn’t send. Try again.")
      return false
    } finally {
      pressing.value = false
    }
  }

  const dismiss = () => (asked.value = undefined)

  return { action, error, pressing, ask, confirm, dismiss }
}
