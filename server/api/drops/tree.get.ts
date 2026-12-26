import { defineValidatedHandler } from "vite-hub/server"
import { DropTreeQuerySchema } from "#shared/schemas"
import { listTree } from "../../utils/drops"
import { requireIdentity } from "../../utils/identity"

export default defineValidatedHandler({
  validate: { query: DropTreeQuerySchema },
  async handler(event) {
    const query = event.url.searchParams
    return listTree(
      await requireIdentity(event),
      event,
      query.get("open") || undefined,
      query.get("omit") === "assets" ? "pages" : undefined,
    )
  },
})
