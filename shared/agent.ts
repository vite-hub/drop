import * as v from "valibot"

const label = v.pipe(v.string(), v.minLength(1), v.maxLength(160), v.regex(/\S/))

const identifier = (max: number) =>
  v.pipe(
    v.string(),
    v.minLength(1),
    v.maxLength(max),
    v.regex(new RegExp(`^(?!\\s{1,${max}}$)[^\\u0000-\\u001f\\u007f\\u2028\\u2029]{1,${max}}$`)),
  )

export const AgentSessionId = identifier(320)

const AgentSessionSchema = v.object({
  harness: v.optional(v.pipe(identifier(160), v.description("Host app, e.g. Claude Code."))),
  thread: v.optional(
    v.pipe(
      AgentSessionId,
      v.description(
        "Everyplace session id, as the agent's Everyplace session list shows it, e.g. claude:<session id>.",
      ),
    ),
  ),
  project: v.optional(v.pipe(identifier(160), v.description("Project name or id."))),
  repository: v.optional(
    v.pipe(identifier(200), v.description("Repository for project labels, e.g. github.com/vite-hub/drop.")),
  ),
  worktree: v.optional(v.pipe(identifier(160), v.description("Working directory or worktree."))),
  branch: v.optional(v.pipe(identifier(160), v.description("Git branch."))),
})

const AgentMetadataSchema = v.object({
  model: v.optional(v.pipe(label, v.description("Exact model name or id."))),
  harness: v.optional(v.pipe(label, v.description("Agent harness, e.g. Codex or Claude Code."))),
  through: v.optional(
    v.pipe(identifier(80), v.description("Gateway that carried this call, e.g. Everyplace. Shown as via.")),
  ),
  reasoningLevel: v.optional(v.pipe(label, v.description("Reasoning level, e.g. high."))),
  session: v.optional(v.pipe(AgentSessionSchema, v.description("Short session identifiers. Omit unknown fields."))),
})

export type AgentMetadata = v.InferOutput<typeof AgentMetadataSchema>

export const WriterAgentInput = v.pipe(
  v.union([label, AgentMetadataSchema]),
  v.description(
    "Send your own harness and model on every write. Include session.harness and session.thread when known. Omit unknowns. Drop identifies the account.",
  ),
)

export function agentMetadata(agent: v.InferOutput<typeof WriterAgentInput> | undefined): AgentMetadata | undefined {
  return v.is(label, agent) ? { model: agent } : agent
}

export function agentLabel(agent: AgentMetadata | null) {
  return [agent?.model, agent?.harness, agent?.reasoningLevel && `${agent.reasoningLevel} reasoning`]
    .filter(Boolean)
    .join(" · ")
}

export function sessionLabel(agent: AgentMetadata | null) {
  const fields = Object.entries(agent?.session ?? {}).filter(([, value]) => value)
  return fields.length ? `session ${fields.map(([key, value]) => `${key} ${JSON.stringify(value)}`).join(", ")}` : ""
}
