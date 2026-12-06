import { eq, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import { hex, sha256 } from "#shared/utils/bytes"
import { dropTexts } from "../databases/default/index"
import type { DropKind } from "#shared/types"
import { SEARCH_KINDS, searchableText } from "./search"
import type { DropRow } from "./drops/types"
import { escapeUTF8 as escapeHtml } from "entities"
import { splitFrontmatter } from "#shared/frontmatter"

const EXCERPT_LENGTH = 200

const clip = (text: string, length: number) => {
  const line = text
    .replace(/\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/ ([,.;:!?)])/g, "$1")
    .trim()
  if (line.length <= length) return line
  return `${line.slice(0, length).replace(/\s+\S*$/, "")}…`
}

export async function dropExcerpt(row: DropRow, source?: string) {
  let text: string | null | undefined
  if (row.kind === "folder") text = row.note
  else if (row.kind === "site") text = row.siteUrl
  else if (row.kind === "link") text = row.note ?? row.siteUrl
  else if (source !== undefined && (row.kind === "markdown" || row.kind === "html"))
    text = docLead(row.kind, source).rest
  else if (SEARCH_KINDS.some((kind) => kind === row.kind)) {
    const [found] = await db
      .select({ text: sql<string>`substr(${dropTexts.text}, 1, ${EXCERPT_LENGTH * 2})` })
      .from(dropTexts)
      .where(eq(dropTexts.dropId, row.id))
      .limit(1)
    text = found?.text
  }
  return text ? clip(text, EXCERPT_LENGTH) || undefined : undefined
}

/**
 * A doc's headline, its first <h1> or a Markdown doc's leading `# ` line, and the words after it. A drop's title is
 * whatever its publisher named it, often a file path; the headline is what the doc says first.
 */
export function docLead(kind: "markdown" | "html", source: string) {
  if (kind === "html") {
    const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(source)
    const rest = h1 && searchableText(kind, source.slice(h1.index + h1[0].length))
    return {
      headline: h1 ? searchableText(kind, h1[1]!) || undefined : undefined,
      rest: rest || searchableText(kind, source),
    }
  }
  const h1 = /^\s*#\s([^\n]*)\n/.exec(splitFrontmatter(source).body)
  return { headline: h1 ? searchableText(kind, h1[1]!) || undefined : undefined, rest: searchableText(kind, source) }
}

const CARD_KINDS: Record<DropKind, string> = {
  markdown: "Doc",
  html: "Page",
  image: "Image",
  file: "File",
  app: "App",
  folder: "Folder",
  site: "Site review",
  board: "Board",
  link: "Link",
}

interface OgCard {
  title: string
  headline?: string
  excerpt?: string
  kind: DropKind
  version: number
  date: number
}

export const OG_WIDTH = 1200
export const OG_HEIGHT = 630

export function ogCardHtml(card: OgCard, origin: string) {
  const headline = clip(card.headline ?? card.title, 160)
  // The title names the drop above a headline that says something else, like a path above a landing page's hero.
  const named = headline.toLowerCase() !== card.title.trim().toLowerCase()
  const size = headline.length <= 40 ? 76 : headline.length <= 90 ? 60 : 48
  const date = new Date(card.date).toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" })
  const meta = [CARD_KINDS[card.kind], card.version > 1 ? `v${card.version}` : "", date].filter(Boolean)
  return `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=block">
<style>
*{box-sizing:border-box;margin:0}
html,body{width:${OG_WIDTH}px;height:${OG_HEIGHT}px}
body{background:#0a0a0a radial-gradient(#ffffff14 1px,transparent 1px) 0 0/24px 24px;color:#fafafa;font-family:Geist,ui-sans-serif,system-ui,sans-serif;padding:72px 80px;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:14px;font-size:30px;font-weight:600;letter-spacing:-.01em}
.brand img{width:44px;height:44px}
.brand span{color:#71717a;font-weight:400}
main{margin-top:auto;margin-bottom:auto;display:flex;flex-direction:column;gap:24px}
.title{font-size:26px;color:#71717a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:-8px}
h1{font-size:${size}px;line-height:1.08;font-weight:600;letter-spacing:-.025em;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
p{font-size:28px;line-height:1.4;color:#a1a1aa;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
footer{display:flex;gap:12px;font-size:22px;color:#a1a1aa}
footer span{border:1px solid #27272a;background:#18181b;border-radius:999px;padding:6px 16px}
</style></head><body>
<div class="brand"><img src="${escapeHtml(new URL("/favicon.svg", origin).href)}" alt="">Drop <span>/ ViteHub</span></div>
<main>${named ? `<div class="title">${escapeHtml(card.title)}</div>` : ""}<h1>${escapeHtml(headline)}</h1>${card.excerpt ? `<p>${escapeHtml(card.excerpt)}</p>` : ""}</main>
<footer>${meta.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</footer>
</body></html>`
}

const CARD_VERSION = 1

export async function ogCardKey(id: string, card: OgCard) {
  return `og:${id}:${hex((await sha256(new TextEncoder().encode(JSON.stringify([CARD_VERSION, card])))).slice(0, 8))}`
}
