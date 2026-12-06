import { defineHandler, HTTPError, redirect } from "vite-hub/server"
import { dropPath } from "#shared/links"
import { findDrop, permissions, toSummary } from "../../utils/drops"
import { CALLBACK_PATH, openConnectState, requireGitHubReview, saveGrant } from "../../utils/github-review"
import { requireIdentity } from "../../utils/identity"

export default defineHandler(async (event) => {
  const github = requireGitHubReview(event)
  const who = await requireIdentity(event)
  const { searchParams } = event.url
  const dropId = await openConnectState(event, searchParams.get("state") ?? "", who.userId)
  const code = searchParams.get("code")
  if (!dropId || !code) throw new HTTPError({ status: 400, statusText: "This GitHub sign-in expired. Try again." })
  const [error, grant] = await github.exchange({
    code,
    redirectUri: `${event.url.origin}${CALLBACK_PATH}`,
    signal: AbortSignal.timeout(10_000),
  })
  if (error) throw new HTTPError({ status: 502, statusText: "GitHub didn't connect. Try again." })
  await saveGrant(event, who.userId, grant)
  const drop = await findDrop(dropId, event)
  return redirect(drop && permissions(drop, who).view ? dropPath(toSummary(drop)) : "/", 302)
})
