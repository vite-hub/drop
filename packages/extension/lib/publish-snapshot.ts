import { MAX_FILE_BYTES } from "../../../shared/quotas"
import { snapshotHtml, type SavedScreen } from "./snapshot"

export function snapshotFile(screens: SavedScreen[]) {
  const name = new URL(screens[0]!.url).hostname
  const file = new File([snapshotHtml(screens)], name + ".html", { type: "text/html" })
  if (file.size > MAX_FILE_BYTES) throw new Error("This screen would take the copy over 4 MiB.")
  return file
}

export async function publishSnapshot(drop: string, email: string, screens: SavedScreen[]) {
  const options = { credentials: "include", redirect: "error", cache: "no-store" } as const
  const response = await fetch(drop + "/api/me", options)
  const viewer: unknown = response.ok && (await response.json())
  if (!viewer || typeof viewer !== "object" || !("email" in viewer) || viewer.email !== email)
    throw new Error(`Sign in to ${new URL(drop).host} as ${email}, then try again.`)
  const body = new FormData()
  body.set("file", snapshotFile(screens))
  body.set("ownerEmail", email)
  const upload = await fetch(drop + "/api/files/private", { ...options, method: "POST", body })
  const result: unknown = upload.ok && (await upload.json())
  if (
    !result ||
    typeof result !== "object" ||
    !("share" in result) ||
    result.share !== "private" ||
    !("page" in result) ||
    typeof result.page !== "string" ||
    URL.parse(result.page)?.origin !== drop
  )
    throw new Error("Couldn't save a private drop. Your screens are still here.")
  return result.page
}
