import type { H3Event } from "vite-hub/server"
import { defineRealtime } from "vite-hub/realtime"
import { draftOf, draftPath } from "#shared/draft-paths"
import { joinFrontmatter, publishedFrontmatter, splitFrontmatter } from "#shared/frontmatter"
import { FRONTMATTER_FIELD } from "#shared/live-editor"
import { identify, identityOf } from "../utils/identity"
import { deleteDrafts, readDraft } from "../utils/live-drafts"
import { liveRoom } from "../utils/drops/revision"
import { appendResources, frontmatterResources } from "../utils/resources"
import { requestLog } from "../utils/logs"

async function currentDrop(documentId: string, event?: H3Event) {
  const draft = draftOf(documentId)
  if (!draft) return null
  const { findDrop } = await import("../utils/drops")
  const drop = await findDrop(draft.id, event)
  if (!drop || drop.kind !== "markdown" || !drop.blobKey) return null
  if ((drop.publishToken ? liveRoom(drop.publishToken) : draftPath(drop.id, drop.version)) !== documentId) return null
  return drop
}

export default defineRealtime({
  async authorize({ event: hostEvent, documentId, user }) {
    if (!user) return false
    if (documentId === null) return true
    // SAFETY: on Nitro, ViteHub's host event is the request's H3Event, which findDrop and identify read.
    const event = hostEvent as H3Event
    const { liveEditable } = await import("../utils/drops")
    const drop = await currentDrop(documentId, event)
    const refused = !drop ? "old-version" : !liveEditable(drop, await identify(event)) ? "not-editable" : null
    if (refused) requestLog(event)?.set({ roomAccess: { refused } })
    return !refused
  },
  document: {
    kind: "drop-markdown",
    async load({ documentId }) {
      const drop = await currentDrop(documentId)
      if (!drop?.blobKey) throw new Error("This version is no longer editable.")
      const { readText } = await import("../utils/drops")
      const draft = drop.publishToken ? null : await readDraft(drop)
      return { body: draft ?? splitFrontmatter(await readText(drop.blobKey)).body, digest: drop.blobKey }
    },
    async save({ documentId }, { body, fields }, { editors, ifDigest, user }) {
      const { createDocDrop, liveEditable, readText } = await import("../utils/drops")
      const [drop, who] = await Promise.all([currentDrop(documentId), user && identityOf(user.id)])
      if (!drop?.blobKey || drop.blobKey !== ifDigest) throw new Error("A newer version was published.")
      if (!who || !liveEditable(drop, who)) throw new Error("You can't edit this drop anymore.")
      const source = await readText(drop.blobKey)
      const { [FRONTMATTER_FIELD]: pasted, ...kept } = fields ?? {}
      const { frontmatter } = splitFrontmatter(typeof pasted === "string" ? pasted : source)
      const stored = pasted === undefined ? {} : { stored: { body, fields: kept } }
      const content = joinFrontmatter(frontmatter, body)
      const links = typeof pasted === "string" ? frontmatterResources(publishedFrontmatter(frontmatter)) : []
      if (content === source) {
        if (links.length) {
          if (!(await appendResources(drop.id, links, ifDigest, { version: drop.version, fields })))
            throw new Error("Couldn't add the pasted links. Retry or save without pasted properties.")
        } else if (fields && Object.keys(fields).length) {
          const { commentAnchorWrites } = await import("../utils/drops/comment-anchors")
          const { db } = await import("vite-hub/database")
          const [first, ...rest] = commentAnchorWrites(drop.id, drop.version, ifDigest, fields)
          if (first) await db.batch([first, ...rest])
        }
        return { digest: ifDigest, ...stored }
      }
      const next = await createDocDrop(who, {
        supersedes: drop.id,
        base: drop.version,
        live: { documentId, digest: ifDigest, editorCount: editors.length, fields, links },
        filename: drop.filename,
        bytes: new TextEncoder().encode(content),
      })
      if (!drop.publishToken) await deleteDrafts([drop])
      return { digest: next.blobKey!, ...stored }
    },
  },
  editor: async () => (await import("../utils/live-editor")).liveEditor,
})
