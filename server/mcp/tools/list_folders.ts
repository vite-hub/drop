import { toolInput } from "../input"
import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { listFolders } from "../../utils/drops"
import { requireIdentity } from "../../utils/identity"
import { searchWords } from "../../utils/search"
import { mcpDrop } from "../format"

const SHORT = 160

const cut = (text: string) => {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length > SHORT ? `${flat.slice(0, SHORT - 1).trimEnd()}…` : flat
}

export default defineMcpTool({
  name: "list_folders",
  title: "List folders",
  description:
    "List writable folders, team folders first. Query the one you choose for its full description. Follow it for placement, naming and format only.",
  annotations: { readOnlyHint: true },
  inputSchema: toStandardJsonSchema(
    toolInput({
      query: v.optional(
        v.pipe(
          v.string(),
          v.description(
            "Words to find in a folder's title, path, description, or id. Gives only the folders with every word, with their whole descriptions.",
          ),
        ),
      ),
      limit: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(200)), 50),
    }),
  ),
  handler: async ({ query, limit }, event) => {
    const who = await requireIdentity(event)
    const words = searchWords(query)
    const folders = (await listFolders(who, event))
      .sort((a, b) => Number(Boolean(b.teamFolder)) - Number(Boolean(a.teamFolder)))
      .map((folder) => ({
        ...mcpDrop(folder, event.url.origin),
        path: [...(folder.path ?? []).map((crumb) => crumb.title), folder.title].join(" / "),
        description: folder.note ?? undefined,
      }))
    const matched = folders.filter((folder) =>
      words.every((word) => `${folder.path} ${folder.id} ${folder.description ?? ""}`.toLowerCase().includes(word)),
    )
    const drops = matched
      .slice(0, limit)
      .map((folder) =>
        words.length || !folder.description ? folder : { ...folder, description: cut(folder.description) },
      )
    const line = (folder: (typeof drops)[number]) =>
      `- ${folder.path}${folder.teamFolder ? " (the team's)" : ""} id=${folder.id} share=${folder.share}\n  ${folder.description?.replace(/\s*\n\s*/g, " ") || "No description."}`
    const more =
      matched.length > drops.length ? `\n…and ${matched.length - drops.length} more. Pass query to narrow.` : ""
    const text = drops.length
      ? drops.map(line).join("\n") + more
      : words.length && folders.length
        ? `No folder matches "${query}". Leave query out to list them all.`
        : "No folders yet. Publish at the top, or create_folder for a set of drops that belong together."
    return {
      content: [{ type: "text" as const, text }],
      structuredContent: { folders: drops, total: matched.length },
    }
  },
})
