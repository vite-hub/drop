import { toJsonSchema } from "@valibot/to-json-schema"
import {
  type ExtensionPlugin,
  invalidParamsError,
  McpJsonRpcError,
  mcpMethod,
  parseParams,
  requireParamString,
} from "h3-mcp"
import * as v from "valibot"
import type { H3Event } from "vite-hub/server"
import { AgentKey } from "../mcp/mentions"
import { startListening } from "./agent-states"
import { mentionPage, wakingEvents } from "./agent-deliveries"
import { MAX_EVENTS, MENTIONED, occurrence, openMentionStream, type Refusal, type Subscriber } from "./mention-stream"

const POLL_MS = 10_000
const HEARTBEAT = { min: 5000, usual: 30_000, max: 45_000 }
const SUBSCRIPTION = "io.modelcontextprotocol/subscriptionId"

const Arguments = v.strictObject({ key: AgentKey, backlog: v.optional(v.boolean()) })
const Payload = v.object({
  delivery: v.pipe(v.string(), v.description("Delivery id. Claim it with the agent_mentions tool before work.")),
  claimed: v.optional(v.pipe(v.boolean(), v.description("The session has already claimed it."))),
})
const count = (min: number) => v.nullish(v.pipe(v.number(), v.safeInteger(), v.minValue(min)))
const Subscription = v.object({
  arguments: Arguments,
  cursor: v.nullish(v.pipe(v.string(), v.regex(/^\d{1,15}$/), v.transform(Number))),
  maxAgeMs: count(0),
  maxEvents: count(1),
  heartbeatMs: count(0),
})

type Subscribe = (event: H3Event, key: string) => Promise<Subscriber | Refusal>

async function subscriptionOf(input: unknown, event: H3Event, subscribe: Subscribe) {
  const params = parseParams(input)
  const name = requireParamString(params, "name")
  if (!event.req.headers.has("mcp-name")) throw new McpJsonRpcError(-32020, "Missing Mcp-Name header", { status: 400 })
  if (name !== MENTIONED) throw new McpJsonRpcError(-32023, `No event named ${name}`, { data: { kind: "event" } })
  const parsed = v.safeParse(Subscription, params)
  if (!parsed.success) throw invalidParamsError(v.summarize(parsed.issues))
  const { arguments: args, cursor, maxAgeMs, maxEvents, heartbeatMs } = parsed.output
  const subscriber = await subscribe(event, args.key)
  if ("refused" in subscriber) throw new McpJsonRpcError(-32024, subscriber.refused, { status: 403 })
  return {
    subscriber,
    backlog: args.backlog,
    cursor: cursor ?? undefined,
    since: maxAgeMs == null ? 0 : Date.now() - maxAgeMs,
    limit: Math.min(maxEvents ?? MAX_EVENTS, MAX_EVENTS),
    heartbeatMs: Math.min(Math.max(heartbeatMs ?? HEARTBEAT.usual, HEARTBEAT.min), HEARTBEAT.max),
  }
}

function sse(messages: AsyncIterator<unknown>, cancel: () => void) {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await messages.next()
      if (done) controller.close()
      else controller.enqueue(encoder.encode(`event: message\ndata: ${JSON.stringify(value)}\n\n`))
    },
    cancel,
  })
  return new Response(body, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  })
}

export function mcpEvents(subscribe: Subscribe): ExtensionPlugin {
  return {
    id: "io.modelcontextprotocol/events",
    settings: () => ({}),
    methods: (ctx) => ({
      "events/list": (req, event) =>
        mcpMethod(ctx, req, event, () => ({
          events: [
            {
              name: MENTIONED,
              description:
                "A person or agent mentioned this session or replied to it. Read and claim the delivery with agent_mentions, using the same key.",
              delivery: ["push", "poll"],
              inputSchema: toJsonSchema(Arguments),
              payloadSchema: toJsonSchema(Payload),
            },
          ],
        })),
      "events/poll": (req, event) =>
        mcpMethod(ctx, req, event, async () => {
          const { subscriber, backlog, cursor, since, limit } = await subscriptionOf(req.params, event, subscribe)
          const { who, keyHash } = subscriber
          const page = await mentionPage(who.userId, keyHash, { cursor, limit })
          const { events, truncated } = await wakingEvents(event, who, keyHash, page.rows, since)
          if (!backlog) await startListening(event, who.userId, keyHash)
          return {
            events: events.map(occurrence),
            cursor: String(page.cursor),
            truncated: page.lost || truncated,
            hasMore: page.hasMore,
            nextPollMs: POLL_MS,
          }
        }),
      "events/stream": async (req, event) => {
        const open = await mcpMethod(ctx, req, event, async () => {
          const { subscriber, ...options } = await subscriptionOf(req.params, event, subscribe)
          return openMentionStream(event, subscriber, options)
        })
        const _meta = { [SUBSCRIPTION]: req.id }
        const tag = ({ method, params }: { method: string; params: object }) =>
          [`notifications/events/${method}`, { ...params, _meta }] as const
        const { transportSignal, notify } = event.context.mcp ?? {}
        if (transportSignal && notify) {
          const signal = AbortSignal.any([transportSignal, event.req.signal])
          for await (const message of open(signal)) notify(...tag(message))
          return { _meta }
        }
        const cancelled = new AbortController()
        const signal = AbortSignal.any([cancelled.signal, event.req.signal])
        async function* messages() {
          for await (const message of open(signal)) {
            const [method, params] = tag(message)
            yield { jsonrpc: "2.0", method, params }
          }
          if (!signal.aborted) yield { jsonrpc: "2.0", id: req.id, result: { resultType: "complete", _meta } }
        }
        throw sse(messages(), () => cancelled.abort())
      },
    }),
  }
}
