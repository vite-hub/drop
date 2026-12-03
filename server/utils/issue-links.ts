type Node = string | [string | null, Record<string, unknown>, ...Node[]]

const GITHUB_LINK = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(pull|issues)\/(\d+))?(?:[/?#].*)?$/
const ISSUE_NUMBER = /(^|[^\w&#/-])#(\d+)(?![\w-])/g
const NOT_OWNERS = new Set(["apps", "features", "marketplace", "orgs", "settings", "sponsors", "topics", "users"])
const SKIPPED = new Set(["a", "chip", "code", "pre", "script", "style", "kbd", "math"])

interface Repos {
  numbered: Map<string, { repo: string; href: string } | null>
  repos: Set<string>
}

function collect(nodes: Node[], found: Repos) {
  for (const node of nodes) {
    if (!Array.isArray(node)) continue
    const [, attrs, ...children] = node
    const match = typeof attrs.href === "string" ? GITHUB_LINK.exec(attrs.href) : null
    if (match && !NOT_OWNERS.has(match[1]!)) {
      const [, owner, repo, kind, number] = match
      found.repos.add(`${owner}/${repo}`)
      if (kind && number) {
        const seen = found.numbered.get(number)
        if (seen === undefined)
          found.numbered.set(number, {
            repo: `${owner}/${repo}`,
            href: `https://github.com/${owner}/${repo}/${kind}/${number}`,
          })
        else if (seen && seen.repo !== `${owner}/${repo}`) found.numbered.set(number, null)
      }
    }
    collect(children, found)
  }
}

function link(text: string, hrefOf: (number: string) => string | undefined): Node[] | undefined {
  const parts: Node[] = []
  let last = 0
  for (const match of text.matchAll(ISSUE_NUMBER)) {
    const [whole, before, number] = match
    const href = hrefOf(number!)
    if (!href) continue
    const start = match.index + before!.length
    if (start > last) parts.push(text.slice(last, start))
    parts.push(["a", { href }, `#${number}`])
    last = match.index + whole.length
  }
  if (!parts.length) return
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

function rewrite(nodes: Node[], hrefOf: (number: string) => string | undefined, from = 0) {
  for (let index = from; index < nodes.length; index++) {
    const node = nodes[index]!
    if (typeof node === "string") {
      const parts = link(node, hrefOf)
      if (!parts) continue
      nodes.splice(index, 1, ...parts)
      index += parts.length - 1
      continue
    }
    if (node[0] === null || SKIPPED.has(node[0])) continue
    // SAFETY: an element node is [tag, attributes, ...children], so from index 2 on it holds nodes.
    rewrite(node as unknown as Node[], hrefOf, 2)
  }
}

export function linkIssueNumbers(nodes: Node[]): void {
  const found: Repos = { numbered: new Map(), repos: new Set() }
  collect(nodes, found)
  if (!found.repos.size) return
  const [only] = found.repos.size === 1 ? found.repos : []
  rewrite(nodes, (number) => {
    const named = found.numbered.get(number)
    if (named === null) return undefined
    return named?.href ?? (only && `https://github.com/${only}/issues/${number}`)
  })
}
