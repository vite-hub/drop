import { agentIdentity, formatAuthor, sessionLink as legacySessionLink } from "whoacted"

export interface KnownAgent {
  key: string
  label: string
  icon?: string
  color?: string
  logo: string
  names: readonly string[]
}

const AGENTS: readonly KnownAgent[] = [
  {
    key: "claude",
    label: "Claude",
    icon: "i-simple-icons-claude",
    color: "#D97757",
    logo: "/agents/claude.svg",
    names: ["claude", "claude code", "anthropic"],
  },
  {
    key: "codex",
    label: "Codex",
    icon: "i-simple-icons-openai",
    logo: "/agents/codex.svg",
    names: ["codex", "openai"],
  },
  { key: "chatgpt", label: "ChatGPT", icon: "i-simple-icons-openai", logo: "/agents/codex.svg", names: ["chatgpt"] },
  { key: "cursor", label: "Cursor", icon: "i-simple-icons-cursor", logo: "/agents/cursor.svg", names: ["cursor"] },
  {
    key: "copilot",
    label: "Copilot",
    icon: "i-simple-icons-githubcopilot",
    logo: "/agents/copilot.svg",
    names: ["copilot", "github copilot"],
  },
  {
    key: "gemini",
    label: "Gemini",
    icon: "i-simple-icons-googlegemini",
    color: "#8E75B2",
    logo: "/agents/gemini.svg",
    names: ["gemini", "gemini cli"],
  },
  {
    key: "windsurf",
    label: "Windsurf",
    icon: "i-simple-icons-windsurf",
    logo: "/agents/windsurf.svg",
    names: ["windsurf"],
  },
  { key: "zed", label: "Zed", icon: "i-simple-icons-zedindustries", logo: "/agents/zed.svg", names: ["zed"] },
  {
    key: "opencode",
    label: "OpenCode",
    icon: "i-simple-icons-opencode",
    logo: "/agents/opencode.svg",
    names: ["opencode"],
  },
  {
    key: "github-actions",
    label: "GitHub Actions",
    icon: "i-simple-icons-githubactions",
    color: "#2088FF",
    logo: "/agents/github-actions.svg",
    names: ["github actions"],
  },
  { key: "t3", label: "T3 Code", logo: "/agents/t3.svg", names: ["t3 code"] },
  { key: "executor", label: "Executor", logo: "/agents/executor.png", names: ["executor", "executor cli"] },
  { key: "everyplace", label: "Everyplace", logo: "/agents/everyplace.svg", names: ["everyplace"] },
]

export function knownAgent(name: string): KnownAgent | null {
  const needle = name.trim().toLowerCase()
  return (
    AGENTS.find((agent) =>
      agent.names.some((candidate) => needle === candidate || needle.startsWith(`${candidate} `)),
    ) ?? null
  )
}

export const writtenBy = (item: { authorName: string; agent?: { name: string } | null }) =>
  formatAuthor(item.authorName, item.agent?.name)

export function declaredAgent(client: string, harness: string | null | undefined, through?: string | null) {
  const named = harness?.trim().slice(0, 80)
  const shown = knownAgent(named || client)
  const { name, via } = agentIdentity(client, named, shown !== null && shown === knownAgent(client))
  return { label: name, logo: shown?.logo ?? null, via: via && (through?.trim() || via) }
}

export function sessionLink(origin: string, session: string) {
  if (!session.isWellFormed()) return null
  if (/^\s*https?:/i.test(session)) return legacySessionLink(session)
  return `${origin}/link?session=${encodeURIComponent(session)}`
}
