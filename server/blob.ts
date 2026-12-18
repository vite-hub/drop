import { HTTPError } from "vite-hub/server"
import type { BlobServeAnonymousAuthorize } from "vite-hub/blob/types"

function servedKey(pathname: string) {
  let key = pathname
  try {
    key = decodeURIComponent(pathname)
  } catch {}
  return key.replace(/^\/+/, "")
}

export const authorize: BlobServeAnonymousAuthorize = async ({ event }) => {
  const pathname = event.context.params?._
  if (!pathname) throw new HTTPError({ status: 404, statusText: "Not found" })
  const { requireBlobAccess } = await import("./utils/content-access")
  return (await requireBlobAccess(event, servedKey(pathname))) ?? true
}
