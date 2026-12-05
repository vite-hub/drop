import { defineHandler } from "vite-hub/server"
import { requireIdentity } from "../../utils/identity"
import { ownerLabels, toLabelSummary } from "../../utils/labels"

export default defineHandler(async (event) => {
  const who = await requireIdentity(event)
  return (await ownerLabels(who.userId)).map(toLabelSummary)
})
