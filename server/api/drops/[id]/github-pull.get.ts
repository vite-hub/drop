import { defineHandler } from "vite-hub/server"
import { linkedPull, readPull } from "../../../utils/github-pull"

export default defineHandler(async (event) => {
  const { userId, pull } = await linkedPull(event)
  return readPull(event, userId, pull)
})
