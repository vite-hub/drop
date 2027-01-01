import { createMarkdownExit } from "markdown-exit"
import { h, type VNodeChild } from "vue"
import { plainLine, splitMarkdownLead } from "../../../shared/markdown-lead"
import { type MentionedName, mentionText } from "./mention-text"

const markdown = createMarkdownExit({ html: false, breaks: true, linkify: true }).disable("image")
markdown.validateLink = (href) => {
  try {
    const { protocol } = new URL(href, "https://drop.invalid")
    return protocol === "http:" || protocol === "https:" || protocol === "mailto:"
  } catch {
    return false
  }
}

export function inboxDropPreview(title: string, content?: string, excerpt?: string) {
  const { body, rawHeadline, rest } = splitMarkdownLead(content ?? "")
  const inline = rawHeadline && markdown.parseInline(rawHeadline, {})[0]?.children
  const heading = inline && plainLine(inline.map((token) => token.content).join(""))
  const source = heading === plainLine(title) ? rest.replace(/^(?:\r?\n)+/, "") : body
  const preview = source || excerpt || ""
  if (preview.length <= 3000) {
    const tokens = markdown.parse(preview)
    if (tokens.length === 3 && (tokens[0]?.type === "paragraph_open" || tokens[0]?.type === "heading_open")) {
      const text = tokens[1]?.children?.map((token) => (token.tag === "br" ? " " : token.content)).join("")
      if (text && plainLine(text) === plainLine(title)) return title
    }
  }
  return preview.slice(0, 3000)
}

const tags = new Set([
  "a",
  "blockquote",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "ol",
  "p",
  "s",
  "strong",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "ul",
])

type Tokens = ReturnType<typeof markdown.parse>

function renderTokens(tokens: Tokens, names?: readonly MentionedName[], baseUrl?: string): VNodeChild[] {
  const children: VNodeChild[] = []
  const stack = [children]
  for (const token of tokens) {
    const current = stack[stack.length - 1]!
    if (token.hidden) continue
    if (token.nesting === 1 && tags.has(token.tag)) {
      const nested: VNodeChild[] = []
      const raw = token.tag === "a" ? token.attrGet("href") : null
      const start = token.tag === "ol" ? token.attrGet("start") : null
      const href = raw && baseUrl ? URL.parse(raw, baseUrl)?.href : raw
      const away = href && /^(https?:|\/\/)/i.test(href) ? { target: "_blank", rel: "noopener noreferrer" } : null
      const props = href && markdown.validateLink(href) ? { href, ...away } : start ? { start: Number(start) } : null
      current.push(h(token.tag, props, nested))
      stack.push(nested)
    } else if (token.nesting === -1 && tags.has(token.tag)) {
      stack.pop()
    } else if (token.type === "inline" && token.children) {
      current.push(...renderTokens(token.children, names, baseUrl))
    } else if (token.type === "softbreak" || token.type === "hardbreak") {
      current.push(h("br"))
    } else if (token.type === "code_inline") {
      current.push(h("code", token.content))
    } else if (token.type === "code_block" || token.type === "fence") {
      current.push(h("pre", [h("code", token.content)]))
    } else if (token.type === "hr") {
      current.push(h("hr"))
    } else if (token.content) {
      current.push(...mentionText(token.content, names))
    }
  }
  return children
}

export const QuestionMarkdown = (props: { body: string; names?: readonly MentionedName[]; baseUrl?: string }) =>
  h("div", { class: "reply-markdown" }, renderTokens(markdown.parse(props.body), props.names, props.baseUrl))
QuestionMarkdown.props = ["body", "names", "baseUrl"]
