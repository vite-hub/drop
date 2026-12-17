import { defineHandler, HTTPError } from "vite-hub/server"
import { appFilesGrant } from "../../../utils/app-files"
import { contentOrigin, perDropOrigins, serverHostId, standaloneOrigins } from "../../../utils/content-origin"
import { findDrop, permissions } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { routeId } from "../../../utils/params"
import { canOpenApp } from "../../../utils/quotas"

export default defineHandler(async (event) => {
  const { searchParams } = event.url
  const mode = searchParams.get("mode")
  const path = searchParams.get("path") ?? "/"
  if ((mode !== "app" && mode !== "isolated" && mode !== "server") || !path.startsWith("/"))
    throw new HTTPError({ status: 400, statusText: "Invalid app launch" })

  const id = await routeId(event)
  const [drop, who] = await Promise.all([findDrop(id, event), identify(event)])
  if (
    !drop ||
    drop.kind !== "app" ||
    drop.trashedAt !== null ||
    drop.expired ||
    !permissions(drop, who).view ||
    (mode === "server") !== !!drop.server ||
    !(mode === "server" ? perDropOrigins(event) : await standaloneOrigins(event)) ||
    !(await canOpenApp(drop.ownerId))
  )
    throw new HTTPError({ status: 404, statusText: "Standalone app is unavailable" })

  const origin = await (mode === "server"
    ? contentOrigin(event, serverHostId(drop), "server")
    : contentOrigin(event, drop.id, "launch"))
  if (!origin) throw new HTTPError({ status: 404, statusText: "Standalone app is unavailable" })
  const grant = await appFilesGrant(event, drop.id, who)
  return new Response(null, {
    status: 303,
    headers: {
      Location:
        mode === "server"
          ? `${origin}${path}#${new URLSearchParams({ grant })}`
          : `${origin}/${mode}#${new URLSearchParams({ path, grant })}`,
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  })
})
