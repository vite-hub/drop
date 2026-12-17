import * as v from "valibot"

export const LINK_EMBED_ALLOW = "local-network-access; local-network; loopback-network"
export const LINK_EMBED_MIN_HEIGHT = 40
export const LINK_EMBED_MAX_HEIGHT = 480

const LinkEmbedMessage = v.object({
  type: v.literal("everyplace:link-embed"),
  state: v.picklist(["unpaired", "live", "working", "gone"]),
  height: v.pipe(v.number(), v.finite()),
})

export const linkEmbedUrl = (origin: string, session: string) =>
  `${origin}/link/embed?session=${encodeURIComponent(session)}`

export function readLinkEmbed(
  event: Pick<MessageEvent, "origin" | "source" | "data">,
  from: { origin: string; frame: Window | null | undefined },
) {
  if (event.origin !== from.origin || !from.frame || event.source !== from.frame) return null
  const result = v.safeParse(LinkEmbedMessage, event.data)
  if (!result.success) return null
  const { state, height } = result.output
  return { state, height: Math.min(LINK_EMBED_MAX_HEIGHT, Math.max(LINK_EMBED_MIN_HEIGHT, Math.round(height))) }
}
