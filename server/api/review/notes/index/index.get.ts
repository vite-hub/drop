import { defineHandler } from "vite-hub/server"
import { notesCaller, notesIndex } from "../../../../utils/notes"

export default defineHandler(async (event) => {
  const { who } = await notesCaller(event)
  event.res.headers.set("Cache-Control", "private, no-cache")
  return { ...(await notesIndex(who)), wholePageComments: true }
})
