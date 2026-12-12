import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpPrompt } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { requireIdentity } from "../../utils/identity"
import { latestWatchable, MAX_WATCHED, mintWatch, WATCH_EVENTS, WATCH_FROM, WATCH_HOW_TO } from "../../utils/watch"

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
    "Hear back when the owner, or someone who can edit the drop, comments, approves or decides. Keep listening while delegating authorized edits. Gives a watch URL for the drops or folder you name, or for your latest drop.",
  inputSchema: toStandardJsonSchema(
    v.object({
      harness: v.optional(
        v.pipe(
          v.string(),
          v.maxLength(80),
          v.description("Your agent name, e.g. Claude Code or Codex, shown to reviewers while watching."),
        ),
      ),
      drops: v.optional(
        v.pipe(v.string(), v.description(`Comma-separated ids or links of your drops, up to ${MAX_WATCHED}.`)),
      ),
      folder: v.optional(v.pipe(v.string(), v.description("Id or link of a folder of yours."))),
      events: v.optional(
        v.pipe(v.string(), v.description(`Comma-separated: ${WATCH_EVENTS.join(", ")}. All by default.`)),
      ),
      from: v.optional(
        v.pipe(
          v.string(),
          v.description(
            "Whose acts wake it: owner (your user only), editors (your user and people who can edit the drop, the default), or anyone (everyone who can comment, guests included).",
          ),
        ),
      ),
    }),
  ),
  handler: async ({ drops, folder, events, from, harness }, event) => {
    const who = await requireIdentity(event)
    const named = list(drops)
    const latest = named || folder ? undefined : await latestWatchable(event, who)
    if (!named && !folder && !latest)
      return `You have no drop to watch yet. Publish one, then request this prompt again.\n${WATCH_HOW_TO}`
    const url = await mintWatch(event, who, {
      drops: named ?? (latest ? [latest.id] : []),
      folder,
      harness,
      events: v.parse(v.optional(v.array(v.picklist(WATCH_EVENTS))), list(events)),
      from: v.parse(v.optional(v.picklist(WATCH_FROM)), from?.trim() || undefined),
    })
    const what = latest ? `your latest drop (${latest.id})` : "what you named"
    return `Watch URL for ${what}: ${url}\n${WATCH_HOW_TO}`
  },
})
