import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpPrompt } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { requireIdentity } from "../../utils/identity"
import { latestWatchable, MAX_WATCHED, mintWatch, WATCH_EVENTS, WATCH_HOW_TO } from "../../utils/watch"

const list = (text?: string) => {
  const items = text
    ?.split(",")
    .map((item) => item.trim())
    .filter(Boolean)
  return items?.length ? items : undefined
}

export default defineMcpPrompt({
  name: "watch",
  title: "How to watch a drop",
  description:
    "Hear back when the owner comments, approves or decides. Gives a watch URL for the drops or folder you name, or for your latest drop.",
  inputSchema: toStandardJsonSchema(
    v.object({
      drops: v.optional(
        v.pipe(v.string(), v.description(`Comma-separated ids or links of your drops, up to ${MAX_WATCHED}.`)),
      ),
      folder: v.optional(v.pipe(v.string(), v.description("Id or link of a folder of yours."))),
      events: v.optional(
        v.pipe(v.string(), v.description(`Comma-separated: ${WATCH_EVENTS.join(", ")}. All by default.`)),
      ),
    }),
  ),
  handler: async ({ drops, folder, events }, event) => {
    const who = await requireIdentity(event)
    const named = list(drops)
    const latest = named || folder ? undefined : await latestWatchable(event, who)
    if (!named && !folder && !latest)
      return `You have no drop to watch yet. Publish one, then request this prompt again.\n${WATCH_HOW_TO}`
    const url = await mintWatch(event, who, {
      drops: named ?? (latest ? [latest.id] : []),
      folder,
      events: v.parse(v.optional(v.array(v.picklist(WATCH_EVENTS))), list(events)),
    })
    const what = latest ? `your latest drop, ${latest.title} (${latest.id})` : "what you named"
    return `Watch URL for ${what}: ${url}\n${WATCH_HOW_TO}`
  },
})
