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
import { AgentKey } from "../mcp/mentions"
import { mentionEvents } from "./agent-deliveries"
import { sessionHash } from "./agent-mentions"
import { requireIdentity } from "./identity"

const NAME = "agent.mentioned"
const POLL_MS = 10_000
const MAX_EVENTS = 100

const Arguments = v.strictObject({ key: AgentKey })
const Payload = v.object({
  delivery: v.pipe(v.string(), v.description("Delivery id. Claim it with the agent_mentions tool before work.")),
})
const count = (min: number) => v.nullish(v.pipe(v.number(), v.safeInteger(), v.minValue(min)))
const Poll = v.object({
  arguments: Arguments,
  cursor: v.nullish(v.pipe(v.string(), v.regex(/^\d{1,15}$/), v.transform(Number))),
  maxAgeMs: count(0),
  maxEvents: count(1),
})

/** The MCP Events extension (SEP-3415), by polling: it wakes a session when a mention or reply waits for it. */
export function mcpEvents(): ExtensionPlugin {
  return {
    id: "io.modelcontextprotocol/events",
    settings: () => ({}),
    methods: (ctx) => ({
      "events/list": (req, event) =>
        mcpMethod(ctx, req, event, () => ({
          events: [
            {
              name: NAME,
              description:
                "A person or agent mentioned this session or replied to it. Read and claim the delivery with agent_mentions, using the same key.",
              delivery: ["poll"],
              inputSchema: toJsonSchema(Arguments),
              payloadSchema: toJsonSchema(Payload),
            },
          ],
        })),
      "events/poll": (req, event) =>
        mcpMethod(ctx, req, event, async () => {
          const params = parseParams(req.params)
          const name = requireParamString(params, "name")
          // h3-mcp compares Mcp-Name with params.name, and requires it only for the core methods.
          if (!event.req.headers.has("mcp-name"))
            throw new McpJsonRpcError(-32020, "Missing Mcp-Name header", { status: 400 })
          if (name !== NAME) throw new McpJsonRpcError(-32023, `No event named ${name}`, { data: { kind: "event" } })
          const input = v.safeParse(Poll, params)
          if (!input.success) throw invalidParamsError(v.summarize(input.issues))
          const { arguments: args, cursor, maxAgeMs, maxEvents } = input.output
          const who = await requireIdentity(event)
          if (who.actorKind !== "agent")
            throw new McpJsonRpcError(-32024, "Use a connected agent to receive mentions.", { status: 403 })
          const page = await mentionEvents(event, who, await sessionHash(who, args.key), {
            cursor: cursor ?? undefined,
            limit: Math.min(maxEvents ?? MAX_EVENTS, MAX_EVENTS),
            since: maxAgeMs == null ? 0 : Date.now() - maxAgeMs,
          })
          return {
            ...page,
            // A delivery that moves back or is mentioned again keeps its id, so seq tells its activations apart.
            events: page.events.map(({ seq, delivery, at }) => ({
              eventId: `${delivery}:${seq}`,
              name: NAME,
              timestamp: new Date(at).toISOString(),
              data: { delivery },
            })),
            cursor: String(page.cursor),
            nextPollMs: POLL_MS,
          }
        }),
    }),
  }
}
