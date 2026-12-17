import { toStandardJsonSchema } from "@valibot/to-json-schema"
import { HTTPError } from "vite-hub/server"
import { defineMcpTool } from "nitro-mcp-toolkit"
import * as v from "valibot"
import { agentMetadata, AgentSessionId, WriterAgentInput } from "#shared/agent"
import { AgentProject } from "#shared/agent-thread"
import { LIFETIMES, MAX_KEEP_REASON } from "#shared/expiry"
import { MAX_SLUG, slugify } from "#shared/links"
import { pickAgentSession } from "../../utils/agent-sessions"
import { requireAgentOwner } from "../../utils/agent-thread"
import { changedNotice, resolveComments, Resolves } from "../../utils/comments"
import { permissions, toSummary } from "../../utils/drops"
import {
  checkedPreviewPulls,
  findDropOrSite,
  mayResolveSite,
  PreviewPullsInput,
  savePreviewPulls,
} from "../../utils/review"
import { OrderSchema, PositionSchema } from "#shared/schemas"
import { SHARES } from "#shared/share"
import { type DropChange, updateDrop } from "../../utils/drop-update"
import { requireIdentity } from "../../utils/identity"
import { noticeComments } from "../../utils/presence"
import { isAttachment } from "../../utils/nodes"
import { recordAction } from "../../utils/drop-actions"
import { resourceList, ResourcesInput, saveResources } from "../../utils/resources"
import { MAX_RESOURCE_URL } from "#shared/resources"
import { embedSection, embedWarnings } from "../../utils/embed-access"
import { dropLine, mcpDrop, SHARE_INPUT } from "../format"

export default defineMcpTool({
  name: "update_drop",
  title: "Update a drop",
  description:
    "Change sharing, title, slug, lifetime, folder, position, order or resource links. Edit a link's address or note. Move to Trash for 15 days or restore. Folder sharing, lifetime and Trash apply to all its contents. Only people delete permanently or describe team folders. Use resolves to close completed comments on sites, boards and links.",
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  inputSchema: toStandardJsonSchema(
    v.object({
      id: v.pipe(
        v.string(),
        v.description(
          "Drop id, its link, or the address of a page under site review, such as a pull request's preview: that finds the site drop covering it.",
        ),
      ),
      share: v.optional(v.pipe(v.picklist(SHARES), v.description(SHARE_INPUT))),
      title: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(160))),
      slug: v.optional(
        v.pipe(
          v.string(),
          v.minLength(1),
          v.maxLength(MAX_SLUG),
          v.description(
            "The readable part of the link, like hipoteca-madrid: lowercase words and dashes. Old links keep working.",
          ),
        ),
      ),
      lifetime: v.optional(
        v.pipe(
          v.picklist(LIFETIMES),
          v.description(
            "temporary (14 days after the last visit), review (30 days), or keep (never expires; needs keepReason). Starts a fresh window.",
          ),
        ),
      ),
      keepReason: v.optional(
        v.pipe(v.string(), v.maxLength(MAX_KEEP_REASON), v.description("Why it should be kept, in a sentence or two.")),
      ),
      renew: v.optional(v.pipe(v.boolean(), v.description("Start a fresh window without changing the lifetime."))),
      trash: v.optional(
        v.pipe(
          v.boolean(),
          v.description(
            "true moves it to the Trash, false restores it (also after it expired). When cleaning up storage, recheck cleanup_report and trash only the ids the user approved.",
          ),
        ),
      ),
      folder: v.optional(
        v.pipe(
          v.string(),
          v.description(
            "Id or link of the folder to move it into, or an empty string to move it out to the top. In a folder it shares and lives with the folder.",
          ),
        ),
      ),
      position: v.optional(PositionSchema),
      order: v.optional(OrderSchema),
      note: v.optional(
        v.pipe(
          v.string(),
          v.maxLength(2000),
          v.description("Links only. Replace the note or pass an empty string to clear it."),
        ),
      ),
      description: v.optional(
        v.pipe(
          v.string(),
          v.maxLength(2000),
          v.description(
            "Folders the user owns: what goes in it and how (naming, format), which agents read with list_folders to pick it. Links: the note on what the page is. Empty clears it.",
          ),
        ),
      ),
      url: v.optional(
        v.pipe(
          v.string(),
          v.maxLength(MAX_RESOURCE_URL),
          v.description("Links only: the page it opens, https or http on localhost. Its title stays as it is."),
        ),
      ),
      resources: v.optional(
        v.pipe(
          ResourcesInput,
          v.description(
            "Every link the drop should show at the top of its page, in order, replacing the ones it has: its pull request, that PR's preview. read_drop lists the current ones. [] removes them all.",
          ),
        ),
      ),
      previewPulls: v.optional(
        v.pipe(
          v.nullable(PreviewPullsInput),
          v.description(
            "Pattern sites only: the repository of its previews and where the pull request number sits in a preview's label, so readers can send their comments on a preview to that pull request as a GitHub review. null clears it.",
          ),
        ),
      ),
      resolves: v.optional(Resolves),
      agentSession: v.optional(
        v.pipe(
          AgentSessionId,
          v.description(
            "Admins, on a drop they own: the session that gets its comments and private messages from now on, such as your own. Later publishes don't change it.",
          ),
        ),
      ),
      agentProject: v.optional(
        v.pipe(
          AgentProject,
          v.description(
            "Admins, on a folder they own: the project name or folder path where a new session for a drop inside starts, unless the drop was published from a project. Empty clears it.",
          ),
        ),
      ),
      agent: v.optional(WriterAgentInput),
    }),
  ),
  handler: async (
    { id, renew, trash, resolves, resources, previewPulls, agentSession, agent, note, ...rest },
    event,
  ) => {
    const who = await requireIdentity(event)
    if (rest.slug !== undefined && !slugify(rest.slug))
      throw new HTTPError({ status: 400, message: "Use letters or numbers in the slug." })
    const { drop } = await findDropOrSite(id, who, event)
    if (!drop || (note !== undefined && !permissions(drop, who).manage))
      throw new HTTPError({ status: 404, message: `No drop with id ${id}.` })
    if (note !== undefined) {
      if (drop.kind !== "link") throw new HTTPError({ status: 400, message: "Only links take note in update_drop." })
      if (rest.description !== undefined)
        throw new HTTPError({ status: 400, message: "Pass note or description for the link, only once." })
      rest.description = note
    }
    const change: DropChange = {
      ...rest,
      ...(renew ? { renew: true } : {}),
      ...(trash !== undefined ? { trashed: trash } : {}),
    }
    if (!Object.keys(change).length && !resolves?.length && !resources && previewPulls === undefined && !agentSession)
      throw new HTTPError({ status: 400, message: "Nothing to change." })
    const mayResolve = drop.kind === "site" ? mayResolveSite(drop, who, false) : permissions(drop, who).manage
    if (resolves?.length && (isAttachment(drop) || !mayResolve))
      throw new HTTPError({ status: 404, message: `No drop with id ${id}.` })
    const links = resources && resourceList(resources)
    if (links && (isAttachment(drop) || !permissions(drop, who).edit))
      throw new HTTPError({ status: 404, message: `No drop with id ${id}.` })
    if (previewPulls !== undefined && !permissions(drop, who).edit)
      throw new HTTPError({ status: 404, message: `No drop with id ${id}.` })
    if (previewPulls) checkedPreviewPulls((drop.kind === "site" && drop.siteUrl) || "", previewPulls)
    if (links && drop.expired && trash !== false)
      throw new HTTPError({ status: 409, message: "This drop is in the Trash. Restore it first." })
    if (agentSession) requireAgentOwner(drop, who)
    const changed = Object.keys(change).length ? await updateDrop(drop, who, { ...change, agent }, event) : null
    const updated = mcpDrop(changed ?? toSummary(drop), event.url.origin, drop)
    if (links) {
      await saveResources(drop, links)
      if (!changed) await recordAction(drop, who, "resources", agentMetadata(agent))
    }
    if (previewPulls !== undefined) await savePreviewPulls(drop, previewPulls)
    if (agentSession) await pickAgentSession(drop, who, agentSession)
    const { threads, changed: skipped } = resolves?.length
      ? await resolveComments(drop, resolves, who, agentMetadata(agent))
      : { threads: [], changed: [] }
    if (threads.length) await noticeComments(event, drop, threads)
    const resolved = threads.map((thread) => thread.n)
    const warnings = embedWarnings({
      embeds: changed?.privateEmbeds ?? [],
      unchecked: changed?.uncheckedEmbeds ?? null,
      failed: changed?.embedCheckFailed,
    })
    const result = {
      ...updated,
      ...(resolved.length ? { resolved } : {}),
      ...(skipped.length ? { changed: skipped } : {}),
      ...(warnings.length ? { warnings } : {}),
    }
    return {
      content: [
        {
          type: "text" as const,
          text: `Updated${links ? `, ${links.length ? `${links.length} ${links.length === 1 ? "link" : "links"}` : "no links"} at the top` : ""}${previewPulls ? `, previews go to pull requests in ${previewPulls.repo}` : previewPulls === null ? ", previews no longer name pull requests" : ""}${resolved.length ? `, resolved ${resolved.map((n) => `#${n}`).join(", ")}` : ""}:\n${dropLine(updated)}${embedSection(warnings)}${changedNotice(skipped)}`,
        },
      ],
      structuredContent: result,
    }
  },
})
