import { defineHandler, HTTPError, redirect } from "vite-hub/server"
import { findDrop, permissions } from "../../utils/drops"
import { CALLBACK_PATH, connectState, requireGitHubReview } from "../../utils/github-review"
import { requireIdentity } from "../../utils/identity"

export default defineHandler(async (event) => {
  const github = requireGitHubReview(event)
  const who = await requireIdentity(event)
  if (who.actorKind !== "browser") throw new HTTPError({ status: 403, statusText: "Only people review on GitHub." })
  const drop = await findDrop(event.url.searchParams.get("drop") ?? "", event)
  if (!drop || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "This drop is private, or it was deleted." })
  const state = await connectState(event, who.userId, drop.id)
  return redirect(github.authorizeUrl({ redirectUri: `${event.url.origin}${CALLBACK_PATH}`, state }), 302)
})
