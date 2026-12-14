import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { uploadFile } from "../files.post"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  return uploadFile(event, who, true)
})
