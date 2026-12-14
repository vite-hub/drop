import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import { HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { INBOX_MAX_IDS, INBOX_MAX_SNOOZE } from "#shared/inbox"
import { readInbox } from "../../utils/inbox"
import { requireIdentity } from "../../utils/identity"

const WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

function wakeAt(snoozeUntil: string) {
  const day = snoozeUntil.slice(0, 10)
  const validDay = new Date(`${day}T00:00:00Z`).getUTCDate() === Number(day.slice(8))
  const at = validDay && WITH_ZONE.test(snoozeUntil) ? Date.parse(snoozeUntil) : Number.NaN
  if (Number.isNaN(at))
    throw new HTTPError({
      status: 400,
      statusText: "Write snoozeUntil as an ISO time with its offset, like 2026-12-14T18:00:00+01:00.",
    })
  const now = Date.now()
  if (at <= now || at > now + INBOX_MAX_SNOOZE)
    throw new HTTPError({ status: 400, statusText: "Snooze to a time in the next 8 days." })
  return at
}

export default defineMcpTool({
  name: "inbox_mark_read",
  title: "Read, finish, snooze or restore Inbox items",
  description:
    "Mark inbox_list ids read. Set done only for verified work or as requested. Snooze only on request: items return unread at the top when due, or sooner on task republish. Shared comments stay open. On conflict, list again. Never clear the whole Inbox.",
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  inputSchema: toStandardJsonSchema(
    v.object({
      done: v.optional(v.pipe(v.boolean(), v.description("True finishes, false restores. Omit to mark read only."))),
      snoozeUntil: v.optional(
        v.pipe(
          v.nullable(v.string()),
          v.description(
            "When the items come back: an ISO time with its offset, up to 8 days ahead, like 2026-12-14T18:00:00+01:00. null brings them back now. Not with done.",
          ),
        ),
      ),
      ids: v.pipe(v.array(v.pipe(v.string(), v.minLength(1))), v.minLength(1), v.maxLength(INBOX_MAX_IDS)),
    }),
  ),
  handler: async ({ ids, done, snoozeUntil }, event) => {
    const who = await requireIdentity(event)
    if (snoozeUntil !== undefined && done !== undefined)
      throw new HTTPError({ status: 400, statusText: "Snooze or set done, not both." })
    const until = typeof snoozeUntil === "string" ? wakeAt(snoozeUntil) : snoozeUntil
    const unique = [...new Set(ids)]
    await readInbox(event, who, unique, done, until)
    const count = `${unique.length} Inbox ${unique.length === 1 ? "item" : "items"}`
    const text =
      until === undefined
        ? `Marked ${count} ${done === undefined ? "read" : done ? "done" : "pending"}.`
        : until === null
          ? `Brought ${count} back from snooze.`
          : `Snoozed ${count} until ${new Date(until).toISOString()}.`
    return {
      content: [{ type: "text" as const, text }],
      structuredContent: { read: unique, done, ...(until === undefined ? {} : { snoozedUntil: until }) },
    }
  },
})
