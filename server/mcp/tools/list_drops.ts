import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { HTTPError } from "vite-hub/server"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { MIB } from "#shared/quotas"
import { DROP_KINDS } from "#shared/types"
import { findDropByRef, listDrops, listFolder, listSharedWithMe, permissions } from "../../utils/drops"
import { requireIdentity } from "../../utils/identity"
import { getUsage } from "../../utils/quotas"
import { searchWords } from "../../utils/search"
import { activityStart } from "../../utils/activity"
import { ownWatch, watchLine } from "../../utils/watch"
import { dropLine, mcpDrop } from "../format"

const quota = (name: string, used: number, max: number | null, unit = (n: number) => String(n)) =>
  `${name} ${unit(used)}${max === null ? "" : `/${unit(max)}`}`
const mib = (n: number) => `${Math.ceil((n / MIB) * 10) / 10} MiB`

export default defineMcpTool({
  name: "list_drops",
  title: "List drops",
  description:
    "List top-level drops with access, expiry and plan usage. Choose at most one of folder, trash or sharedWithMe. Use query or kind to search subfolders. Owners get a watch URL for the selected folder.",
  annotations: { readOnlyHint: true },
  inputSchema: toStandardJsonSchema(
    v.strictObject({
      query: v.optional(
        v.pipe(
          v.string(),
          v.description(
            "Search titles, filenames, slugs, notes and saved URLs. For example, #12 finds a link to PR 12. Outside Trash and Shared with me, also search document text, resources and earlier version notes.",
          ),
        ),
      ),
      folder: v.optional(
        v.pipe(v.string(), v.description("Folder ID or link. Lists direct children unless query or kind is set.")),
      ),
      kind: v.optional(v.picklist(DROP_KINDS)),
      shared: v.optional(
        v.pipe(
          v.boolean(),
          v.description("Filter by sharing setting. Use false for private and true for team or public."),
        ),
      ),
      trash: v.optional(v.pipe(v.boolean(), v.description("List the Trash instead."))),
      sharedWithMe: v.optional(
        v.pipe(
          v.boolean(),
          v.description("List drops shared with you, including invitations, team folders and public links you opened."),
        ),
      ),
      limit: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(200)), 50),
    }),
  ),
  handler: async ({ query, folder, kind, shared, trash, sharedWithMe, limit }, event) => {
    const who = await requireIdentity(event)
    if ([folder, trash, sharedWithMe].filter(Boolean).length > 1)
      throw new HTTPError({ status: 400, message: "Choose only one of folder, trash or sharedWithMe." })
    const words = searchWords(query)
    const kinds = kind ? [kind] : undefined
    const inside = folder ? await findDropByRef(folder, event) : null
    if (folder && (!inside || inside.kind !== "folder" || !permissions(inside, who).view))
      throw new HTTPError({ status: 404, message: `No folder with id ${folder}.` })
    const start =
      inside && who.actorKind === "agent" && who.userId === inside.ownerId ? await activityStart() : undefined
    const list = inside
      ? listFolder(inside, event, { query, kinds, who })
      : sharedWithMe
        ? listSharedWithMe(who, event)
        : listDrops(who, event, trash ? { trash } : { query, kinds })
    const [all, usage, watch] = await Promise.all([
      list,
      getUsage(who.userId),
      inside ? ownWatch(event, inside, who, start) : undefined,
    ])
    const matched = all.filter(
      (drop) =>
        (!kind || drop.kind === kind) &&
        (shared === undefined || (drop.share !== "private") === shared) &&
        (!(trash || sharedWithMe) ||
          words.every((word) =>
            `${drop.title} ${drop.filename} ${drop.slug} ${drop.note ?? ""} ${drop.href ?? ""}`
              .toLowerCase()
              .includes(word),
          )),
    )
    const drops = matched.slice(0, limit).map((drop) => mcpDrop(drop, event.url.origin))
    const usageLine = usage.enabled
      ? `Plan ${usage.plan}: ${quota("drops", usage.drops.used, usage.drops.limit)}, ${quota("storage", usage.bytes.used, usage.bytes.limit, mib)}, ${quota("writes this month", usage.writes.used, usage.writes.limit)}.`
      : "No plan limits."
    const empty =
      words.length || kind || shared !== undefined
        ? "No drops match these filters."
        : inside
          ? `Nothing in ${inside.title}.`
          : trash
            ? "The Trash is empty."
            : sharedWithMe
              ? "Nothing is shared with you yet."
              : "No drops."
    const text = `${drops.map(dropLine).join("\n") || empty}${matched.length > drops.length ? `\n…and ${matched.length - drops.length} more.` : ""}\n${usageLine}${watch ? `\n\n${watchLine(watch)}` : ""}`
    return {
      content: [{ type: "text" as const, text }],
      structuredContent: { drops, total: matched.length, usage, ...(watch ? { watch } : {}) },
    }
  },
})
