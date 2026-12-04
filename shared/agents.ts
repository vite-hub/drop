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
  item.agent ? `${item.agent.name} (${item.authorName})` : item.authorName

export function declaredAgent(client: string, harness: string | null | undefined) {
  const named = harness?.trim().slice(0, 80)
  const signedIn = knownAgent(client)
  if (!named) return { label: client, logo: signedIn?.logo ?? null, via: null }
  const shown = knownAgent(named)
  const same = named.toLowerCase() === client.trim().toLowerCase() || (shown !== null && shown === signedIn)
  return { label: named, logo: shown?.logo ?? null, via: same ? null : client }
}

const T3_THREADS = "https://app.t3.codes/threads"
const T3_APP = "t3-thread://v2/"
const dotSegment = (part: string) => part === "." || part === ".."

export function threadLinks(thread: string | null | undefined): { app: string; web: string | null } | null {
  const url = thread ? URL.parse(thread) : null
  if (url?.protocol === "http:" || url?.protocol === "https:") return { app: url.href, web: null }
  if (!thread?.startsWith(T3_APP) || !thread.isWellFormed()) return null
  const identifiers = thread.slice(T3_APP.length)
  const separator = identifiers.indexOf("/")
  if (separator <= 0 || separator === identifiers.length - 1) return null
  const environment = identifiers.slice(0, separator)
  const id = identifiers.slice(separator + 1)
  const web =
    dotSegment(environment) || dotSegment(id)
      ? null
      : `${T3_THREADS}/${encodeURIComponent(environment)}/${encodeURIComponent(id)}`
  return { app: thread, web }
}
