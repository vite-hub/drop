import type { AgentMachine } from "#shared/agent-feed"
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
        description:
          "It has to ask again before it can drop for you. A token it already holds expires within the hour.",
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
    await refreshNuxtData([keys.agents, keys.agentMachines])
  }

  return { agents, status, disconnect }
}

export function useAgentMachines() {
  const {
    data: machines,
    status,
    refresh,
  } = useApi("/api/agent/machines", { key: keys.agentMachines, default: () => [] })
  const notify = useNotify()
  const confirm = useConfirm()

  async function change(row: AgentMachine, changes: Partial<Pick<AgentMachine, "enabled" | "allowStart">>) {
    const before = machines.value
    machines.value = before.map((item) => (item.machine === row.machine ? { ...item, ...changes } : item))
    try {
      await $fetch("/api/agent/machines", { method: "PATCH", query: { machine: row.machine }, body: changes })
    } catch (error) {
      machines.value = before
      notify.fail(`Couldn't change ${row.machine}`, error)
    }
    await refresh()
  }

  async function disconnect(row: AgentMachine) {
    if (
      !(await confirm({
        title: `Disconnect ${row.machine}?`,
        description: "It stops getting your messages. Connect it again with Everyplace to bring it back.",
        confirmLabel: "Disconnect",
        destructive: true,
      }))
    )
      return
    try {
      await $fetch("/api/agent/machines", { method: "DELETE", query: { machine: row.machine } })
    } catch (error) {
      notify.fail(`Couldn't disconnect ${row.machine}`, error)
    }
    await refreshNuxtData([keys.agentMachines, keys.agents])
  }

  return { machines, status, refresh, change, disconnect }
}
