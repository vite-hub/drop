import { markdownBodyText, splitMarkdownLead } from "#shared/markdown-lead"

export { markdownBodyText, plainLine } from "#shared/markdown-lead"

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

export function markdownLead(source: string) {
  const { headline, rest } = splitMarkdownLead(source)
  return { headline, rest: markdownBodyText(rest) }
}
