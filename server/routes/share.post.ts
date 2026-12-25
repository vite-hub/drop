import { and, eq, isNull } from "drizzle-orm"
import { db } from "vite-hub/database"
import { defineHandler, type H3Event, HTTPError, redirect, requireContentType } from "vite-hub/server"
import { slugify } from "#shared/links"
import { MIB } from "#shared/quotas"
import { MAX_RESOURCE_URL, resourceUrl } from "#shared/resources"
import { textValue } from "#shared/utils/text"
import { drops } from "../databases/default/index"
import { createDocDrop, dropPageUrl, findDrop, MAX_FILE_BYTES, storedFilename } from "../utils/drops"
import { renewDrop } from "../utils/expiry"
import { createFolder } from "../utils/folders"
import { identify, type Identity } from "../utils/identity"
import { createLinkDrop } from "../utils/link-items"
import { readFormWithin } from "../utils/params"
import { ownerFileBytes, requireFileSize } from "../utils/quotas"

const MAX_SHARED_FILES = 10
const MAX_SHARED_BYTES = 40 * MIB
const SHARED_FOLDER = {
  title: "Shared from phone",
  note: "What the owner sent from their phone's share menu: photos, files, links and text, newest first. Read them, don't publish here.",
}

export default defineHandler(async (event) => {
  const site = event.req.headers.get("sec-fetch-site")
  if (site && site !== "same-origin" && site !== "none")
    throw new HTTPError({ status: 403, statusText: "Share to Drop from your phone's share menu." })
  const who = await identify(event)
  if (!who) {
    await event.req.body?.cancel().catch(() => {})
    return redirect("/signin?redirect=%2Fdrops&share=unsaved", 303)
  }
  requireContentType(event, "multipart/form-data")
  const tooLarge = () =>
    new HTTPError({ status: 413, statusText: `Share ${MAX_SHARED_BYTES / MIB} MiB at most at a time.` })
  const form = await readFormWithin(event, MAX_SHARED_BYTES + 64 * 1024).catch((error: unknown) => {
    throw HTTPError.isError(error) && error.status === 413 ? tooLarge() : error
  })
  const files = form
    .getAll("files")
    .filter((file): file is File => file instanceof File && (file.size > 0 || file.name !== ""))
  if (files.some((file) => file.size === 0))
    throw new HTTPError({ status: 400, statusText: "Remove empty files and share again." })
  if (files.length > MAX_SHARED_FILES)
    throw new HTTPError({ status: 400, statusText: `Share ${MAX_SHARED_FILES} files at most at a time.` })
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_SHARED_BYTES) throw tooLarge()
  const large = files.some((file) => file.size > MAX_FILE_BYTES)
  const limit = large ? await ownerFileBytes(who, who.userId) : MAX_FILE_BYTES
  for (const file of files) requireFileSize({ name: storedFilename(file.name), size: file.size }, limit)
  const field = (name: string) => textValue(form.get(name))?.trim() || undefined
  const title = field("title")
  const text = [...new Set([field("text"), field("url")])].filter(Boolean).join("\n\n")
  if (!files.length && !text) throw new HTTPError({ status: 400, statusText: "Nothing was shared." })

  const folder = await sharedFolder(who, event)
  const destination = { folder, share: "private" } as const
  const saved = []
  for (const file of files)
    saved.push(
      await createDocDrop(
        who,
        { filename: file.name, bytes: new Uint8Array(await file.arrayBuffer()), ...destination },
        event,
      ),
    )
  if (text) {
    const url = /\s/.test(text) ? null : resourceUrl(text)
    saved.push(
      url && url.length <= MAX_RESOURCE_URL
        ? await createLinkDrop(who, { url, title, ...destination }, event)
        : await createDocDrop(
            who,
            {
              filename: `${slugify(title ?? "") || "shared"}.md`,
              bytes: new TextEncoder().encode(text),
              title,
              ...destination,
            },
            event,
          ),
    )
  }
  return redirect(dropPageUrl(event.url.origin, saved.length === 1 ? saved[0]! : folder), 303)
})

async function sharedFolder(who: Identity, event: H3Event) {
  const [found] = await db
    .select({ id: drops.id })
    .from(drops)
    .where(
      and(
        eq(drops.ownerId, who.userId),
        eq(drops.kind, "folder"),
        eq(drops.title, SHARED_FOLDER.title),
        eq(drops.share, "private"),
        eq(drops.teamFolder, false),
        isNull(drops.parentId),
        isNull(drops.trashedAt),
      ),
    )
    .limit(1)
  if (!found) return createFolder(who, { ...SHARED_FOLDER, share: "private" }, event)
  await renewDrop(found)
  return (await findDrop(found.id, event))!
}
