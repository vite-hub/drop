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
  return {
    rawHeadline: heading?.[1]?.trim(),
    headline: heading && plainLine(markdownBodyText(heading[1]!.replace(/[ \t]+#+[ \t]*$/, ""))),
    body,
    rest: heading ? body.slice(heading[0].length) : body,
  }
}
