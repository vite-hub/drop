import { defineHandler } from "vite-hub/server"
import { linkedPull, readPull } from "../../../utils/github-pull"

export default defineHandler(async (event) => {
  const { userId, pull } = await linkedPull(event)
  const { comments, ...review } = await readPull(event, userId, pull)
  const view = event.url.searchParams.get("view")
  if (view === "comments") return { comments }
  return view === "review" ? review : { ...review, comments }
})
