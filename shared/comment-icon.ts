import { commentIconPath } from "vite-hub/ui"

const commentIconSvg = (active: boolean) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" stroke="none" d="${commentIconPath(active)}"/></svg>`

export const COMMENT_ICON_SVG = commentIconSvg(false)
export const COMMENT_ICON_FILLED_SVG = commentIconSvg(true)
