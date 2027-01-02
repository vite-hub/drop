import type { ComarkKitOptions } from "comark-ui/editor"

export const LIVE_EDITOR_KIT: ComarkKitOptions = { starterKit: { link: { openOnClick: false } } }

// A room holds only the body, so front matter pasted with a whole file waits in its fields for the next save.
export const FRONTMATTER_FIELD = "frontmatter"
