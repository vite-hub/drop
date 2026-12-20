import { splitFrontmatter } from "#shared/frontmatter"

export const markdownBodyText = (body: string) =>
  body
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}|>+|[-*+]|\d+[.)]|`{3,}\w*|~{3,}\w*)\s?/gm, "")
    .replace(/[*_~`|]+/g, " ")

export const EXCERPT_LENGTH = 200

export const clip = (text: string, length: number) => {
  const line = text
    .replace(/\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/ ([,.;:!?)])/g, "$1")
    .trim()
  if (line.length <= length) return line
  const space = line.lastIndexOf(" ", length)
  const prefix = space < 0 ? line.slice(0, length).replace(/[\uD800-\uDBFF]$/, "") : line.slice(0, space)
  return `${prefix}…`
}

export const excerptOf = (text: string) => clip(text, EXCERPT_LENGTH) || undefined

export const plainLine = (text: string) => text.replace(/\s+/g, " ").trim()

export function markdownLead(source: string) {
  const { body } = splitFrontmatter(source.replace(/^\uFEFF/, ""))
  const heading = /^(?:[ \t]*(?:\r\n?|\n))* {0,3}#(?=[ \t\r\n]|$)([^\r\n]*)(?:\r\n?|\n|$)/.exec(body)
  return {
    headline: heading && plainLine(markdownBodyText(heading[1]!.replace(/[ \t]+#+[ \t]*$/, ""))),
    rest: markdownBodyText(heading ? body.slice(heading[0].length) : body),
  }
}
