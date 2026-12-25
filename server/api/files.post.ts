import * as v from "valibot"
import { agentMetadata, WriterAgentInput } from "#shared/agent"
import { useLogger } from "evlog/nitro/v3"
import { defineHandler, type H3Event, HTTPError, requireContentType } from "vite-hub/server"
import { textValue } from "#shared/utils/text"
import { MAX_LARGE_FILE_BYTES, MIB } from "#shared/quotas"
import { createDocDrop, dropPageUrl, findDrop, permissions } from "../utils/drops"
import { embedResponse, openedEmbeds } from "../utils/embed-access"
import { requireFolder } from "../utils/folders"
import { type Identity, requireIdentity } from "../utils/identity"
import { readFormWithin } from "../utils/params"
import { requireFileSize } from "../utils/quotas"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event).catch(async (error) => {
    await event.req.body?.cancel().catch(() => {})
    throw error
  })
  return uploadFile(event, who)
})

export async function uploadFile(event: H3Event, who: Identity, privateUpload = false) {
  requireContentType(event, "multipart/form-data")

  let form: FormData
  try {
    form = await readFormWithin(event, MAX_LARGE_FILE_BYTES + 64 * 1024)
  } catch (error) {
    if (HTTPError.isError(error) && error.status === 413)
      throw new HTTPError({ status: 413, statusText: `The file exceeds the ${MAX_LARGE_FILE_BYTES / MIB} MiB limit.` })
    throw new HTTPError({ status: 400, statusText: "Exactly one file is required." })
  }
  const file = form.get("file")
  if (!(file instanceof File) || form.getAll("file").length !== 1)
    throw new HTTPError({ status: 400, statusText: "Exactly one file is required." })
  requireFileSize(file)

  if (privateUpload && form.has("ownerEmail") && form.get("ownerEmail") !== who.email)
    throw new HTTPError({ status: 403, statusText: "The signed-in account changed." })
  if (privateUpload && ["document", "folder", "supersedes"].some((key) => form.has(key)))
    throw new HTTPError({ status: 400, statusText: "A private upload creates a new top-level drop." })
  const document = textValue(form.get("document"))
  const attachment = document ? await findDrop(document, event) : null
  if (
    form.has("document") &&
    (who.actorKind !== "browser" || attachment?.kind !== "markdown" || !permissions(attachment, who, "live-draft").edit)
  )
    throw new HTTPError({ status: 404, statusText: "You can't edit this drop." })
  const folderRef = attachment ? undefined : textValue(form.get("folder"))
  const folder = folderRef ? await requireFolder(folderRef, who, event) : undefined
  const rawBase = attachment ? undefined : textValue(form.get("base"))
  const base = rawBase === undefined ? undefined : Number(rawBase)
  if (!attachment && form.has("base") && (base === undefined || !Number.isSafeInteger(base) || base < 1))
    throw new HTTPError({ status: 400, statusText: "base must be a positive version number." })
  const agent = v.safeParse(
    v.nullable(v.pipe(v.string(), v.parseJson(), WriterAgentInput)),
    who.actorKind === "agent" ? form.get("agent") : null,
  )
  if (!agent.success) throw new HTTPError({ status: 400, statusText: "Invalid agent metadata." })
  const input = {
    filename: file.name,
    bytes: new Uint8Array(await file.arrayBuffer()),
    agent: agentMetadata(agent.output ?? undefined),
  }
  const drop = await createDocDrop(
    who,
    attachment
      ? { ...input, attachment }
      : {
          ...input,
          share: privateUpload ? "private" : undefined,
          title: textValue(form.get("title")),
          slug: textValue(form.get("slug"))?.slice(0, 200),
          supersedes: textValue(form.get("supersedes")),
          base,
          revision: textValue(form.get("revision")),
          folder,
        },
    event,
  )
  useLogger(event).set({ drop: { id: drop.id, kind: drop.kind, size: drop.size, version: drop.version } })
  const origin = event.url.origin
  const path = `/f/${drop.blobKey}`
  const embeds = drop.kind === "markdown" && !attachment ? embedResponse(await openedEmbeds(drop.id, who, event)) : {}
  return {
    id: drop.id,
    url: attachment ? path : new URL(path, origin).href,
    page: dropPageUrl(origin, drop),
    share: drop.share,
    version: drop.version,
    ...embeds,
  }
}
