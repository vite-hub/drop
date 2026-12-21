import { browser } from "wxt/browser"
import { waitForPage } from "./crawl"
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
  const file = snapshotFile(screens)
  const { id } = await browser.tabs.create({ url: drop + "/", active: false })
  if (id === undefined) throw new Error("Couldn't open Drop. Your screens are still here.")
  try {
    const ready = await waitForPage(id)
    if (ready?.origin !== drop) throw new Error("Couldn't load Drop. Your screens are still here.")
    const [frame] = await browser.scripting.executeScript({
      target: { tabId: id },
      func: uploadFromDropTab,
      args: [drop, email, file.name, await file.text()],
    })
    const upload = frame?.result
    if (!upload?.page || URL.parse(upload.page)?.origin !== drop) {
      const status = upload?.status ? ` (HTTP ${upload.status})` : ""
      throw new Error(`Couldn't save a private drop${status}. Your screens are still here.`)
    }
    await browser.tabs.update(id, { url: upload.page, active: true })
  } catch (error) {
    const tab = await browser.tabs.get(id).catch(() => undefined)
    if (tab && !tab.active) await browser.tabs.remove(id).catch(() => undefined)
    throw error
  }
}

async function uploadFromDropTab(drop: string, email: string, name: string, html: string) {
  if (location.origin !== drop) return
  const body = new FormData()
  body.set("file", new File([html], name, { type: "text/html" }))
  body.set("ownerEmail", email)
  const response = await fetch(drop + "/api/files/private", {
    method: "POST",
    body,
    redirect: "error",
    mode: "same-origin",
  })
  const result: unknown = response.ok && (await response.json())
  const page =
    result &&
    typeof result === "object" &&
    "share" in result &&
    result.share === "private" &&
    "page" in result &&
    typeof result.page === "string"
      ? result.page
      : undefined
  return { status: response.status, page }
}
