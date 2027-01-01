import { splitFrontmatter } from "./frontmatter"

export const markdownBodyText = (body: string) =>
  body
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}|>+|[-*+]|\d+[.)]|`{3,}\w*|~{3,}\w*)\s?/gm, "")
    .replace(/[*_~`|]+/g, " ")

export const plainLine = (text: string) => text.replace(/\s+/g, " ").trim()

export function splitMarkdownLead(source: string) {
  const { body } = splitFrontmatter(source.replace(/^\uFEFF/, ""))
  const heading = /^(?:[ \t]*(?:\r\n?|\n))* {0,3}#(?=[ \t\r\n]|$)([^\r\n]*)(?:\r\n?|\n|$)/.exec(body)
  const rawHeadline = heading?.[1]?.replace(/[ \t]+#+[ \t]*$/, "").trim()
  return {
    rawHeadline,
    headline: heading && plainLine(markdownBodyText(rawHeadline!)),
    body,
    rest: heading ? body.slice(heading[0].length) : body,
  }
}
