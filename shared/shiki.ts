import { createHighlighterCore } from "shiki/core"
import { createJavaScriptRegexEngine } from "shiki/engine/javascript"

export { stringifyTokenStyle } from "shiki/core"

export const highlighter = createHighlighterCore({ themes: [], langs: [], engine: createJavaScriptRegexEngine() })
