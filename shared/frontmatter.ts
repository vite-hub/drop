const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?\r?\n)??---[ \t]*(?:\r?\n|$)/

export function frontmatterYaml(markdown: string) {
  return markdown.match(FRONTMATTER)?.[1] ?? ""
}

export function splitFrontmatter(markdown: string) {
  const frontmatter = markdown.match(FRONTMATTER)?.[0] ?? ""
  return { frontmatter, body: markdown.slice(frontmatter.length).replace(/^(?:\r?\n)+/, "") }
}

export function publishedFrontmatter(frontmatter: string) {
  const kept = frontmatter.replace(
    /^(?:supersedes|"supersedes"|'supersedes')[ \t]*:.*\r?\n(?:(?:[ \t]+.*|- .*)?\r?\n)*/m,
    "",
  )
  const meta = /^---[ \t]*\r?\n---[ \t]*(?:\r?\n|$)/.test(kept) ? "" : kept
  return meta ? `${meta.replace(/(?:\r?\n)*$/, "\n")}\n` : ""
}

export function joinFrontmatter(frontmatter: string, body: string) {
  return publishedFrontmatter(frontmatter) + body.replace(/^(?:\r?\n)+/, "")
}
