interface AgentPanel {
  ask: (id: string) => Promise<void>
  suggest: (text: string) => void
}

export function useAgentPage(options: {
  owner: Ref<boolean>
  shown: Ref<boolean>
  panel: Ref<AgentPanel | null | undefined>
  open: () => Promise<AgentPanel | undefined>
}) {
  async function use(run: (panel: AgentPanel) => void) {
    if (!options.owner.value) return
    const panel = (options.shown.value && options.panel.value) || (await options.open())
    if (panel) run(panel)
  }
  return {
    action: (id: string) => void use((panel) => void panel.ask(id)),
    suggest: (text: string) => void use((panel) => panel.suggest(text)),
  }
}
