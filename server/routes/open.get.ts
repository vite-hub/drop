import { defineHandler, redirect } from "vite-hub/server"
import { appLinkTarget } from "#shared/app-link"

export default defineHandler((event) =>
  redirect(appLinkTarget(event.url.searchParams.get("link"), event.url.host)?.path ?? "/drops", 302),
)
