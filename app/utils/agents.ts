import { knownAgent } from "#shared/agents"

type Writer = { name: string; agent?: string | null; model?: string | null; via?: string | null }

/** Who wrote it, for a tooltip: "Claude Code · claude-opus-5-5 · via Executor · for Max". */
export const writerDetail = ({ name, agent, model, via }: Writer) =>
  agent ? [agent, model, via ? `via ${via}` : "connected directly", `for ${name}`].filter(Boolean).join(" · ") : name

export function agentLogo(name: string): { icon?: string; color?: string; logo: string } | null {
  const agent = knownAgent(name)
  return agent ? { icon: agent.icon, color: agent.color, logo: agent.logo } : null
}
