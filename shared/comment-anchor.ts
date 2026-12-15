import { createBoxAnchor } from "vite-hub/comments/anchor"
import type { CommentAnchor } from "vite-hub/comments/client"
import type { DropComment } from "./types"

type Place = Pick<DropComment, "kind" | "selector" | "ox" | "oy" | "ow" | "oh" | "imageKey" | "quoteContext"> & {
  quote?: string | null
}

export function commentAnchor(place: Place): CommentAnchor {
  if (place.kind === "page") return { kind: "page" }
  const selector = place.selector || "body"
  if (place.kind === "text" && place.quote) {
    const { prefix = "", suffix = "" } = place.quoteContext ?? {}
    return { kind: "text", selector, exact: place.quote, prefix, suffix }
  }
  return createBoxAnchor({
    selector,
    image: place.kind === "image",
    imageKey: place.imageKey,
    x: place.ox,
    y: place.oy,
    width: place.ow,
    height: place.oh,
  })
}
