import { eq, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import { hex, sha256 } from "#shared/utils/bytes"
import { dropTexts } from "../databases/default/index"
import type { DropKind } from "#shared/types"
import { markdownBodyText, SEARCH_KINDS } from "./search"
import type { DropRow } from "./drops/types"
import { escapeUTF8 as escapeHtml } from "entities"
import { splitFrontmatter } from "#shared/frontmatter"
import { defaultTreeAdapter, parse, type DefaultTreeAdapterTypes } from "parse5"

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
    return docLead(row.kind, source).excerpt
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

const NON_CONTENT_TAGS = new Set(["head", "script", "style", "template", "svg", "title", "textarea"])

const plainLine = (text: string) => text.replace(/\s+/g, " ").trim()

function htmlLead(source: string) {
  type Node = DefaultTreeAdapterTypes.Node
  const pending: (Node | null)[] = [parse(source)]
  const rest: string[] = []
  let heading: string[] | undefined
  let current = rest
  while (pending.length) {
    const node = pending.pop()
    if (!node) current = rest
    else if (defaultTreeAdapter.isTextNode(node)) current.push(node.value)
    else if ("childNodes" in node) {
      if (defaultTreeAdapter.isElementNode(node)) {
        if (NON_CONTENT_TAGS.has(node.tagName)) continue
        if (node.tagName === "h1" && !heading) {
          rest.length = 0
          heading = []
          current = heading
          pending.push(null)
        }
      }
      for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push(node.childNodes[index]!)
    }
  }
  return { headline: heading && plainLine(heading.join(" ")), rest: rest.join(" ") }
}

function markdownLead(source: string) {
  const { body } = splitFrontmatter(source.replace(/^\uFEFF/, ""))
  const heading = /^(?:[ \t]*(?:\r\n?|\n))* {0,3}#(?=[ \t\r\n]|$)([^\r\n]*)(?:\r\n?|\n|$)/.exec(body)
  return {
    headline: heading && plainLine(markdownBodyText(heading[1]!.replace(/[ \t]+#+[ \t]*$/, ""))),
    rest: markdownBodyText(heading ? body.slice(heading[0].length) : body),
  }
}

export function docLead(kind: "markdown" | "html", source: string) {
  const { headline, rest } = kind === "html" ? htmlLead(source) : markdownLead(source)
  return { headline: headline || undefined, excerpt: clip(rest, EXCERPT_LENGTH) || undefined }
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

const OG_FONT_FACES = [
  [
    "geist-latin-wght-normal.woff2",
    "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  ],
  [
    "geist-latin-ext-wght-normal.woff2",
    "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
  ],
  ["geist-cyrillic-wght-normal.woff2", "U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116"],
  ["geist-cyrillic-ext-wght-normal.woff2", "U+0460-052F,U+1C80-1C8A,U+20B4,U+2DE0-2DFF,U+A640-A69F,U+FE2E-FE2F"],
  [
    "geist-vietnamese-wght-normal.woff2",
    "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB",
  ],
] as const

export function ogCardHtml(card: OgCard, origin: string) {
  const headline = clip(card.headline ?? card.title, 160)
  const size = headline.length <= 40 ? 76 : headline.length <= 90 ? 60 : 48
  const date = new Date(card.date).toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" })
  const meta = [CARD_KINDS[card.kind], card.version > 1 ? `v${card.version}` : "", date].filter(Boolean)
  const fontFaces = OG_FONT_FACES.map(
    ([file, range]) =>
      `@font-face{font-family:Geist;font-style:normal;font-weight:100 900;font-display:block;src:url("${escapeHtml(new URL(`/vendor/fonts/geist/${file}`, origin).href)}") format("woff2");unicode-range:${range}}`,
  ).join("\n")
  return `<!doctype html><html><head><meta charset="utf-8">
<style>
${fontFaces}
*{box-sizing:border-box;margin:0}
html,body{width:${OG_WIDTH}px;height:${OG_HEIGHT}px}
body{background:#0a0a0a radial-gradient(#ffffff14 1px,transparent 1px) 0 0/24px 24px;color:#fafafa;font-family:Geist,ui-sans-serif,system-ui,sans-serif;padding:72px 80px;display:flex;flex-direction:column}
.brand{display:flex;align-items:center;gap:14px;font-size:30px;font-weight:600;letter-spacing:-.01em}
.brand img{width:44px;height:44px}
.brand span{color:#71717a;font-weight:400}
main{margin-top:auto;margin-bottom:auto;display:flex;flex-direction:column;gap:24px}
h1{font-size:${size}px;line-height:1.08;font-weight:600;letter-spacing:-.025em;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
p{font-size:28px;line-height:1.4;color:#a1a1aa;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
footer{display:flex;gap:12px;font-size:22px;color:#a1a1aa}
footer span{border:1px solid #27272a;background:#18181b;border-radius:999px;padding:6px 16px}
</style></head><body>
<div class="brand"><img src="${escapeHtml(new URL("/favicon.svg", origin).href)}" alt="">Drop <span>/ ViteHub</span></div>
<main><h1>${escapeHtml(headline)}</h1>${card.excerpt ? `<p>${escapeHtml(card.excerpt)}</p>` : ""}</main>
<footer>${meta.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</footer>
</body></html>`
}

const CARD_VERSION = 1

export async function ogCardKey(id: string, card: OgCard & { blobKey?: string }) {
  return `og:${id}:${hex((await sha256(new TextEncoder().encode(JSON.stringify([CARD_VERSION, card])))).slice(0, 8))}`
}
