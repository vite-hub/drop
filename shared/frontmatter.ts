import { parseYAML, stringifyYAML } from "confbox"

const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?\r?\n)??---[ \t]*(?:\r?\n|$)/

export function frontmatterYaml(markdown: string) {
  return markdown.match(FRONTMATTER)?.[1] ?? ""
}

export function splitFrontmatter(markdown: string) {
  const frontmatter = markdown.match(FRONTMATTER)?.[0] ?? ""
  return { frontmatter, body: markdown.slice(frontmatter.length).replace(/^(?:\r?\n)+/, "") }
}

export function publishedFrontmatter(frontmatter: string) {
  const yaml = frontmatterYaml(frontmatter)
  if (!yaml) return ""
  const original = frontmatter.replace(/(?:\r?\n)*$/, "\n\n")
  try {
    const data = parseYAML<Record<string, unknown>>(yaml)
    if (data && Object.hasOwn(data, "supersedes")) {
      delete data.supersedes
      if (!Object.keys(data).length) return ""
      return `---\n${stringifyYAML({ ...data })}\n---\n\n`
    }
  } catch {
    return original.replace(/^(["']?)supersedes\1[ \t]*:.*\r?\n/m, "")
  }
  return original
}

export function joinFrontmatter(frontmatter: string, body: string) {
  return publishedFrontmatter(frontmatter) + body.replace(/^(?:\r?\n)+/, "")
}
