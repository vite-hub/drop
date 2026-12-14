import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { Plugin } from "vite-plus"

// Workaround: vite-hub/vitehub#6622
const UNUSED_SLOT = new RegExp(
  `^(?:${[
    "status(?:-indicator|-label)?",
    "(?:message|bubble|chat|tool-list|trace|agent-session|sync-status|drop-field|filter-search|hold-to-delete)(?:-.+)?",
    "(?:code-view|file-diff|file-view|multi-file-diff|patch-diff|unresolved-file)",
    "(?:comment-margin|comment-page-island|comment-toolbar|comment-filters)(?:-.+)?",
    "comment-list(?:-(?:header|scopes?|empty|items?))?",
    "comment-layer(?:-overlay|-popover|-area-size)?",
    "attachment-(?:description|trigger)",
    "marker-(?:separator|icon)",
    "code-block-footer",
    "comment-pin-number",
    "invocation",
  ].join("|")})$`,
)
const UNUSED_CLASS = /^vh-(?:ws|workspace|primitive)(?:-|$)/
const UNUSED_IMPORT = /@import\s+"(?:comark-chat\/style\.css|@xterm\/xterm\/css\/xterm\.css)"[^;]*;/g

const parts = (selector: string) => [
  ...[...selector.matchAll(/\[data-slot=([\w-]+)\]/g)].map((match) => UNUSED_SLOT.test(match[1]!)),
  ...[...selector.matchAll(/\.(vh-[\w-]+)/g)].map((match) => UNUSED_CLASS.test(match[1]!)),
]
function selectors(list: string) {
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < list.length; i++) {
    if (list[i] === "(") depth++
    else if (list[i] === ")") depth--
    else if (list[i] === "," && depth === 0) {
      out.push(list.slice(start, i))
      start = i + 1
    }
  }
  return [...out, list.slice(start)]
}
function unused(selector: string) {
  const outside = selector.replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "")
  if (parts(outside).some(Boolean)) return true
  const named = parts(selector)
  return !selector.includes(":not(") && named.length > 0 && named.every(Boolean)
}
export function trimViteHubUiCss(css: string) {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(UNUSED_IMPORT, "")
  let i = 0
  const block = (): string => {
    let out = ""
    while (i < source.length) {
      const open = source.indexOf("{", i)
      const close = source.indexOf("}", i)
      if (close !== -1 && (open === -1 || close < open)) {
        out += source.slice(i, close)
        i = close + 1
        return out
      }
      if (open === -1) {
        out += source.slice(i)
        i = source.length
        return out
      }
      const head = source.slice(i, open)
      const statementEnd = head.lastIndexOf(";")
      const before = head.slice(0, statementEnd + 1)
      const prelude = head.slice(statementEnd + 1).trim()
      i = open + 1
      const body = block()
      const rule = prelude.startsWith("@")
        ? prelude
        : selectors(prelude)
            .filter((selector) => !unused(selector))
            .join(",")
      out += before
      if (rule && (body.trim() || rule.startsWith("@keyframes"))) out += `\n${rule} {${body}}`
    }
    return out
  }
  return block()
}

export function viteHubUiCss(): Plugin {
  return {
    name: "drop:vite-hub-ui-css",
    enforce: "pre",
    async transform(code, id) {
      if (!/[\\/]vite-hub[\\/]dist[\\/]ui[\\/]styles\.css(?:\?|$)/.test(id)) return
      const ui = await this.resolve("@vite-hub/ui/styles.css", id)
      if (!ui) return
      this.addWatchFile(ui.id)
      const css = trimViteHubUiCss(readFileSync(ui.id, "utf8")).replace(
        /@import\s+"\.\/([^"]+)"/g,
        (_, file: string) => `@import ${JSON.stringify(join(dirname(ui.id), file))}`,
      )
      return { code: code.replace(/@import\s+"@vite-hub\/ui\/styles\.css";/, () => css) }
    },
  }
}
