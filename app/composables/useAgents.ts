import type { ConnectedAgent } from "#shared/types"

export const useAgentList = () => useApi("/api/agents", { key: keys.agents, default: () => [] })

export function useAgents() {
  const { data: agents, status } = useAgentList()
  const notify = useNotify()
  const confirm = useConfirm()

  async function disconnect(agent: ConnectedAgent) {
    if (
      !(await confirm({
        title: `Disconnect ${agent.name}?`,
        description: agent.everyplace
          ? "Your computers stop getting your messages. Connect again from Everyplace to bring them back."
          : "It has to ask again before it can drop for you. A token it already holds expires within the hour.",
        confirmLabel: "Disconnect",
        destructive: true,
      }))
    )
      return
    try {
      await $fetch(`/api/agents/${agent.id}`, { method: "DELETE" })
    } catch (error) {
      notify.fail(`Couldn't disconnect ${agent.name}`, error)
    }
    await refreshNuxtData(keys.agents)
  }

  return { agents, status, disconnect }
}
