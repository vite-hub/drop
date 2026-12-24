import { defineHandler, HTTPError } from "vite-hub/server"
import { isPdf } from "#shared/plans"
import { pdfPins } from "../../../utils/comments"
import { findDrop, permissions } from "../../../utils/drops"
import { identify } from "../../../utils/identity"
import { routeId } from "../../../utils/params"

export default defineHandler(async (event) => {
  event.res.headers.set("Cache-Control", "private, no-store")
  const id = await routeId(event)
  const [who, drop] = await Promise.all([identify(event), findDrop(id, event)])
  if (!drop || drop.kind !== "file" || !isPdf(drop.filename) || !permissions(drop, who).view)
    throw new HTTPError({ status: 404, statusText: "No PDF with that id." })
  return pdfPins(drop)
})
