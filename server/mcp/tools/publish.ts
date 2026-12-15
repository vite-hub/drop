import { agentMetadata } from "#shared/agent"
import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { requireIdentity } from "../../utils/identity"
import { publishInput, PublishInput } from "../../utils/publish"
import { quotaToolResult } from "../../utils/quotas"
import { findDrop } from "../../utils/drops"
import { activityStart } from "../../utils/activity"
import { ownWatch, watchLine } from "../../utils/watch"

export default defineMcpTool({
  name: "publish",
  title: "Publish a drop",
  description:
    "Publish a document (markdown or html), static app (files or archive), file, website for review (site), board or link. Pass note for links and sites, changelog otherwise. For new drops, call list_folders and set publicationIntent. For revisions pass previous and the base version from read_drop. On conflict read again. With files, send changed app files and list deletions in removes. With archive, upload the complete build and omit removes. Share the relevant ?path= link from the result. Before naming generated screenshot uploads, use pr-evidence/scripts/compress-screenshot.py if available. Use lossless WebP when smaller and compatible; otherwise keep the original. For Markdown images, list filenames in images, reference each as ./<name> and send each to its uploadUrl with curl --fail-with-body -T. Pass agent including session.thread when known. Never repeat a successful publish.",
  annotations: { readOnlyHint: false, destructiveHint: true },
  inputSchema: toStandardJsonSchema(
    v.pipe(
      PublishInput,
      v.metadata({
        if: { anyOf: [{ required: ["link"] }, { required: ["site"] }] },
        // oxlint-disable-next-line unicorn/no-thenable -- JSON Schema keyword for a conditional requirement.
        then: { required: ["note"] },
        else: { required: ["changelog"] },
      }),
    ),
  ),
  handler: async (input, event) =>
    quotaToolResult(async () => {
      const who = await requireIdentity(event)
      const start = await activityStart()
      const { text, result } = await publishInput(who, input, event)
      const drop = "id" in result ? await findDrop(result.id, event) : undefined
      const watch = drop && (await ownWatch(event, drop, who, start, agentMetadata(input.agent)?.harness))
      return {
        content: [
          {
            type: "text" as const,
            text: watch ? `${text}\n\n${watchLine(watch)}` : text,
          },
        ],
        structuredContent: watch ? { ...result, watch } : result,
      }
    }),
})
