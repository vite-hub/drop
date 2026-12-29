import { defineHandler, HTTPError } from "vite-hub/server"
import { slugify } from "#shared/links"
import { isPublic } from "#shared/share"
import { appFilesGrant } from "../../utils/app-files"
import { appConnections } from "../../utils/connections"
import { contentOrigin, perDropOrigins, serverHostId, standaloneOrigins } from "../../utils/content-origin"
import {
  diffDetail,
  dropDetail,
  embedDetail,
  expiredLink,
  findDropAt,
  permissions,
  recordSharedVisit,
  waitingForReview,
} from "../../utils/drops"
import { identify } from "../../utils/identity"
import { afterResponse, requestLog } from "../../utils/logs"
import { canOpenApp } from "../../utils/quotas"
import { routeId } from "../../utils/params"
import { runtimeErrors } from "../../utils/runtime-errors"
import { countView } from "../../utils/views"

export default defineHandler(async (event) => {
  const id = await routeId(event)
  const version = Number(event.url.searchParams.get("v")) || undefined
  const [drop, who] = await Promise.all([findDropAt(id, version, event), identify(event)])
  if (waitingForReview(drop, who))
    throw new HTTPError({ status: 403, statusText: "Waiting for review", data: { shareReview: "pending" } })
  if (expiredLink(drop, who))
    throw new HTTPError({ status: 410, statusText: "This drop expired after nobody opened it for a while." })
  if (!drop || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  event.res.headers.set("Cache-Control", "private, no-store")
  const prefetch = event.url.searchParams.get("prefetch") === "1"
  const omit = new Set(event.url.searchParams.getAll("omit").flatMap((value) => value.split(",")))
  if (who && !prefetch)
    await afterResponse(
      event,
      Promise.all([countView(event, drop, who, "beacon"), recordSharedVisit(drop, who, event)]),
      "drop-visit",
    )
  if (event.url.searchParams.get("embed") === "1") return embedDetail(drop, event.url.origin)
  if (version && event.url.searchParams.get("diff") === "1") return diffDetail(drop, event.url.origin)
  const frameOrigin = drop.kind === "app" || drop.kind === "html" ? await contentOrigin(event, drop.id) : null
  const served = drop.kind === "app" && !!frameOrigin && perDropOrigins(event)
  const hub =
    drop.kind === "folder" && permissions(drop, null).view
      ? import("../../utils/hub-skills")
          .then(({ hubInstall }) => hubInstall(drop, event))
          .catch((error: unknown) => {
            requestLog(event)?.warn("Skill hub install metadata failed", {
              hub: { failure: error instanceof Error ? error.message : String(error) },
            })
            return undefined
          })
      : undefined
  const [detail, install, errors] = await Promise.all([
    dropDetail(
      drop,
      who,
      event.url.origin,
      event,
      served ? "none" : "all",
      event.url.searchParams.get("in") ?? undefined,
      {
        omitContent: omit.has("content"),
        omitExcerpt: (prefetch || omit.has("content")) && drop.kind === "html" && !isPublic(drop.share),
      },
    ),
    hub,
    drop.kind === "app" || drop.kind === "html" ? runtimeErrors(drop.id, drop.version) : undefined,
  ])
  if (drop.kind === "markdown" && omit.has("html")) delete detail.html
  if (install) detail.install = install
  if (errors?.length) detail.errors = errors
  const head = drop.head ?? drop.raw ?? drop
  const latestPublisher = head.publisherId ?? head.sessionPublisherId
  const linkMeta = {
    slug: head.slug ?? slugify(head.title),
    latest: head.version,
    ...(who && latestPublisher === who.userId ? { latestMine: true as const } : {}),
  }
  if (!frameOrigin) return { ...detail, ...linkMeta }
  if (served && !version && (drop.server || (await standaloneOrigins(event))) && (await canOpenApp(drop.ownerId)))
    detail.standaloneApp = true
  return {
    ...detail,
    ...linkMeta,
    contentOrigin: frameOrigin,
    ...(served ? { contentGrant: await appFilesGrant(event, drop.id, who) } : {}),
    ...(served && drop.server && !version
      ? {
          serverOrigin: await contentOrigin(event, serverHostId(drop), "server"),
          connections: appConnections(drop, who, event),
        }
      : {}),
  }
})
