import { defineHandler } from "vite-hub/server"
import { linkedPull } from "../../../utils/github-pull"
import { readTicket } from "../../../utils/github-ticket"

export default defineHandler(async (event) => {
  const { userId, pull } = await linkedPull(event)
  return { ticket: await readTicket(event, userId, pull) }
})
