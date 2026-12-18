import * as v from "valibot"

export const AGENT_PICKERS = ["owner", "agent"] as const
export const AGENT_FEED_KINDS = ["comment", "private-message", "decision", "action", "start"] as const
const AGENT_FEED_ACKS = ["delivered", "queued", "working", "failed", "gone"] as const
export const AGENT_FEED_STATUSES = ["sent", ...AGENT_FEED_ACKS, "replied", "cancelled"] as const

const whole = (max: number) => v.pipe(v.string(), v.toNumber(), v.integer(), v.minValue(0), v.maxValue(max))
const word = (max: number) => v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(max))

export const AgentFeedByeSchema = v.object({ machine: word(80), id: v.optional(word(80)) })

export const AgentFeedQuerySchema = v.object({
  ...AgentFeedByeSchema.entries,
  after: v.optional(whole(Number.MAX_SAFE_INTEGER), "0"),
  wait: v.optional(whole(50), "0"),
  starts: v.optional(v.picklist(["1", "0"])),
})

export const AgentMachineNameSchema = v.object({ machine: word(90) })

export const AgentMachinePatchSchema = v.pipe(
  v.object({ enabled: v.optional(v.boolean()), allowStart: v.optional(v.boolean()) }),
  v.minEntries(1),
)

export interface AgentMachine {
  machine: string
  online: boolean
  lastSeenAt: number
  enabled: boolean
  allowStart: boolean
  starts: boolean | null
}

export const AgentFeedAckSchema = v.object({
  id: word(80),
  status: v.picklist(AGENT_FEED_ACKS),
  via: v.optional(word(40)),
  session: v.optional(word(320)),
})

export interface AgentFeedEvent {
  seq: number
  id: string
  kind: (typeof AGENT_FEED_KINDS)[number]
  dropId: string
  version: number
  messageId?: string
  questionId?: string
  actionId?: string
  session: string | null
  project?: string
  createdAt: string
}
