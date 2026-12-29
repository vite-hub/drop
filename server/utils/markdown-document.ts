import { type H3Event, HTTPError } from "vite-hub/server"
import { docHeaderLabelHtml, type DocHeaderLabel } from "#shared/doc-header"
import { draftRanges } from "#shared/draft-blocks"
import { splitFrontmatter } from "#shared/frontmatter"
import type { ComarkPlugin, Node } from "@comark/html/parse"
import { visit } from "@comark/html/utils"
import type { NodeHandler } from "@comark/html/render"
import { renderHtmlFromDocument } from "@comark/html"
import { createMarkdownParser } from "@comark/html/parse"
import attributes from "@comark/html/plugins/attributes"
import components from "@comark/html/plugins/components"
import frontmatter from "@comark/html/plugins/frontmatter"
import linkify from "@comark/html/plugins/linkify"
import security from "@comark/html/plugins/security"
import taskList from "@comark/html/plugins/task-list"
import { scripts as annotateScripts } from "comark-annotate/html"
import { scripts as diffScripts } from "comark-diff/html"
import { lint } from "comark-linter"
import comarkUi, { calendarScript, mermaidScript } from "comark-ui/html"
import { escapeUTF8 as escapeHtml } from "entities"
import * as v from "valibot"
import { TYPESET_CSS } from "#shared/typeset"
import { textValue } from "#shared/utils/text"
import { loadHighlighter } from "#shared/highlighter"
import { logError } from "./logs"
import { readBeforeAfter, tourStep, type TourStep } from "./before-after"
import { cachedMarkdown } from "./markdown-cache"
import { FAVICON_PATH, faviconUrl, linkText } from "#shared/resources"
import { TALL_IMAGES_SCRIPT } from "#shared/tall-images"
import { chipNode } from "comark-chips"
import outline, { scripts as outlineScripts } from "comark-outline/html"
import { scripts as propertiesScripts } from "comark-properties/html"
import { describeTime } from "comark-time"
import type { DropResource } from "#shared/types"
import { pdfFile } from "#shared/embedded-images"
import { linkIssueNumbers } from "./issue-links"
import { withPullRequestStates } from "./pull-request-state"

const DROP_LINK = /^(?:(?:https?:\/\/[^/]+)?\/d\/)?([0-9a-hjkmnp-tv-z]{12})(?:[/?#].*)?$/

const dropPlayer = (url: URL) => {
  const link = url.pathname.match(DROP_LINK)?.[1]
  return link ? { provider: "drop", src: `/d/${link}`, label: "Embedded drop", size: "app" as const } : undefined
}

const preset = comarkUi({
  chips: { download: false, favicon: (host) => `${FAVICON_PATH}${host}` },
  diagrams: true,
  embed: { player: dropPlayer },
  figure: { lineCaptions: true },
  mermaid: { maxDiagrams: 4, maxSource: 8_000 },
  shiki: {
    highlighter: async (language) => {
      const { shiki, lang } = await loadHighlighter(language, ["github-light", "github-dark"])
      return lang === "text" ? undefined : shiki
    },
    themes: { light: "github-light", dark: "github-dark" },
    maxSource: 200_000,
  },
  time: false,
  motion: false,
  typeset: false,
  zoom: { images: false },
})

function scriptsOf(html: string): string[] {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, script]) => script!)
}

export const COMPONENT_TAGS =
  "alert annotation before-after callout caution compare draft important info note screenshot tip warning".split(" ")
const LEGACY_TAGS = ["drop", "template"]
const ALLOWED_TAGS = [...preset.tags, ...Object.keys(preset.components), ...COMPONENT_TAGS, ...LEGACY_TAGS]

const LEGACY_TASK_SLOTS = new Set(["default", "options", "context"])
const markdownSecurity = (readLegacyTasks = false) =>
  security({
    allowedProtocols: ["http", "https", "mailto", "data"],
    allowedTags: ALLOWED_TAGS,
    tagFallback: ([tag, , ...children]) => [
      "aside",
      { class: "unsupported-component" },
      `Unsupported component: ${tag}. `,
      ...(readLegacyTasks && tag === "task"
        ? children.flatMap((child): Node[] => {
            if (!Array.isArray(child) || child[0] !== "template") return [child]
            const [, props, ...content] = child
            return LEGACY_TASK_SLOTS.has(textValue(props.name) ?? "") ? content : [child]
          })
        : children),
    ],
  })

export const renderPlugins = [
  linkify(),
  frontmatter(),
  taskList(),
  components(),
  attributes(),
  ...preset.plugins,
  markdownSecurity(),
]

const parse = createMarkdownParser({ plugins: renderPlugins, registerDefaultPlugins: false })

const QUIZ_POLL = "::poll\nA question\n\n- [ ] One\n- [ ] Two\n::\n"
const FILE_BROWSER = "::files\n```text [example.txt]\nExample\n```\n::\n"

let cachedRendererScripts: Promise<readonly string[]> | undefined

export function rendererScripts(): Promise<readonly string[]> {
  return (cachedRendererScripts ??= (async () => {
    const [zoomHtml, pollDoc, filesDoc] = await Promise.all([
      renderHtmlFromDocument({ nodes: [["zoom-runtime", {}]] }, { components: preset.components }),
      parse(QUIZ_POLL),
      parse(FILE_BROWSER),
    ])
    const [pollHtml, filesHtml] = await Promise.all([
      renderHtmlFromDocument(pollDoc, { components: preset.components }),
      renderHtmlFromDocument(filesDoc, { components: preset.components }),
    ])
    return [
      ...new Set([
        calendarScript,
        mermaidScript,
        ...scriptsOf(zoomHtml),
        ...scriptsOf(pollHtml),
        ...scriptsOf(filesHtml),
        ...annotateScripts,
        ...diffScripts,
        ...propertiesScripts,
        ...outlineScripts,
        TALL_IMAGES_SCRIPT,
      ]),
    ]
  })().catch((error) => {
    cachedRendererScripts = undefined
    throw error
  }))
}

const LEGACY_BLOCK = /^(\s*:{2,}(screenshot|compare)\{)(.*)$/gm
const renameLegacyProps = (markdown: string) =>
  markdown.replace(LEGACY_BLOCK, (_, open: string, block: string, props: string) => {
    const legacy = block === "screenshot" ? /(^|\s)(url|label)=/g : /(^|\s)(label)=/g
    return (
      open +
      props.replace(legacy, (_prop, space: string, name: string) => `${space}${name === "url" ? "href" : "title"}=`)
    )
  })

export const parseMarkdown = (markdown: string) => parse(renameLegacyProps(markdown))

const readerSecurity = markdownSecurity(true)
const readerPlugins = renderPlugins.map((plugin) =>
  plugin.name === "comark-outline" ? outline({ rail: true }) : plugin,
)
const parseForReaders = createMarkdownParser({
  plugins: readerPlugins.map((plugin) => (plugin.name === "security" ? readerSecurity : plugin)),
  registerDefaultPlugins: false,
})
type ReaderDocument = Awaited<ReturnType<typeof parseForReaders>>

type MarkdownNode = Awaited<ReturnType<typeof parseMarkdown>>["nodes"][number]

function textContent(node: MarkdownNode): string {
  if (!Array.isArray(node)) return node
  const [tag, , ...children] = node
  return tag === null ? "" : children.map((child) => textContent(child)).join("")
}

function tableChipCount(node: MarkdownNode): number {
  if (!Array.isArray(node) || node[0] === null) return 0
  const [tag, , ...children] = node
  return tag === "chip" ? 1 : children.reduce((count, child) => count + tableChipCount(child), 0)
}

function capProseImageWidths(nodes: MarkdownNode[]): void {
  for (const node of nodes) {
    if (!Array.isArray(node) || node[0] === null) continue
    const [tag, attrs, ...children] = node
    if (tag === "img") {
      const width = attrs.width
      const pixels = typeof width === "string" && /^[0-9]+$/.test(width) ? Number(width) : width
      if (typeof pixels === "number" && Number.isSafeInteger(pixels) && pixels >= 0) {
        attrs.style = `${typeof attrs.style === "string" ? `${attrs.style};` : ""}--drop-image-width:${pixels}px`
      }
    }
    capProseImageWidths(children)
  }
}

const isWideImage = (node: unknown): boolean =>
  Array.isArray(node) &&
  node[0] === "img" &&
  typeof node[1]?.class === "string" &&
  node[1].class.split(/\s+/).includes("wide")

const hasContent = (node: MarkdownNode): boolean => typeof node !== "string" || node.trim().length > 0

function widenImages(nodes: MarkdownNode[]): void {
  for (const node of nodes) {
    if (!Array.isArray(node) || node[0] === null) continue
    const [tag, attrs, ...children] = node
    if (tag === "comments" || tag === "comments-render") widenImages(children)
    if (tag !== "p") continue
    const content = children.filter(hasContent)
    if (content.length !== 1) continue
    const [only] = content
    let image = only
    if (Array.isArray(only) && only[0] === "a") {
      const [, , ...linkChildren] = only
      const linked = linkChildren.filter(hasContent)
      if (linked.length !== 1) continue
      image = linked[0]
    }
    if (!Array.isArray(image) || !isWideImage(image)) continue
    attrs["data-wide"] = ""
    const width = Number(image[1].width)
    if (Number.isSafeInteger(width) && width > 0)
      attrs.style = `${typeof attrs.style === "string" ? `${attrs.style};` : ""}--comark-wide-width:${width}px`
  }
}

function markScrollableTables(nodes: MarkdownNode[]): void {
  for (const node of nodes) {
    if (!Array.isArray(node) || node[0] === null) continue
    const [tag, attrs, ...children] = node
    if (tag === "comments" || tag === "comments-render") markScrollableTables(children)
    if (tag !== "div" || !("data-cols" in attrs) || !("data-wide" in attrs) || "data-fold" in attrs) continue
    const [table] = children
    if (!Array.isArray(table) || table[0] !== "table" || table[1].role !== "table") continue

    const totals: { length: number; count: number }[] = []
    const [, , ...parts] = table
    for (const part of parts) {
      if (!Array.isArray(part) || part[0] !== "tbody") continue
      const [, , ...rows] = part
      for (const row of rows) {
        if (!Array.isArray(row) || row[0] !== "tr") continue
        const [, , ...cells] = row
        cells.forEach((cell, index) => {
          const total = (totals[index] ??= { length: 0, count: 0 })
          total.length += textContent(cell).trim().length + 3 * tableChipCount(cell)
          total.count++
        })
      }
    }
    if (totals.length && !totals.some((total) => total.length >= 32 * total.count)) {
      table[1]["data-drop-scroll-table"] = ""
    }
  }
}

function documentTitle(document: Awaited<ReturnType<typeof parseMarkdown>>): string {
  const title = textValue(document.frontmatter.title)?.trim()
  if (title) return title

  const nodes = document.nodes.flatMap((node) => {
    if (!Array.isArray(node) || node[0] !== "comments") return [node]
    const [, , ...children] = node
    return children
  })
  const heading = nodes.find((node) => Array.isArray(node) && node[0] === "h1")
  return (heading && textContent(heading).trim()) || "Untitled document"
}

function supersedesHref(input: unknown): string | undefined {
  const value = textValue(input)
  if (value === undefined) return
  if (/^\/[fi]\/[0-9a-f-]+\.(?:md|markdown)$/i.test(value)) return value

  try {
    const url = new URL(value)
    if (["http:", "https:"].includes(url.protocol)) return url.href
  } catch {}
}

const renderCallout: NodeHandler = async ([tag, attrs, ...children], { render }) => {
  const kind = textValue(attrs.type) ?? tag
  return `<aside class="callout" data-kind="${escapeHtml(kind)}">${await render(children)}</aside>`
}

const DRAFT_ID = /^[\w-]{1,40}$/
const DRAFT_COPY_ICON =
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>'
const DRAFT_SPARK =
  '<svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0l1.6 5.2L15 7l-5.4 1.8L8 14l-1.6-5.2L1 7l5.4-1.8z"/></svg>'

const DRAFT_TRASH_ICON =
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18m-2 0v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6m3 0V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2m-6 5v6m4-6v6"/></svg>'
const DRAFT_ACT_ICONS: Record<string, string> = {
  "use-reply":
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  "edit-reply":
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/></svg>',
  "use-notes":
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18H3M17 6H3M21 12H3"/></svg>',
}

const draftAct = (name: string, label: string, title: string) =>
  `<button type="button" class="drop-draft-act" data-draft-act="${name}" title="${title}">${DRAFT_ACT_ICONS[name] ?? ""}<span>${label}</span></button>`

const isReplySlot = (node: Node) => Array.isArray(node) && node[0] === "template" && textValue(node[1].name) === "reply"
const draftId = (attrs: Record<string, unknown>) => {
  const id = textValue(attrs.id)?.trim() ?? ""
  return DRAFT_ID.test(id) ? id : undefined
}

function countDraftIds(nodes: MarkdownNode[], counts = new Map<string, number>()) {
  for (const node of nodes) {
    if (!Array.isArray(node) || node[0] === null) continue
    const [tag, attrs, ...children] = node
    if (tag === "draft") {
      const id = draftId(attrs)
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    countDraftIds(children, counts)
  }
  return counts
}

const draftRenderer =
  (counts: Map<string, number>, ranges: ReturnType<typeof draftRanges>): NodeHandler =>
  async ([, attrs, ...children], state) => {
    async function renderDraftChildren(nodes: Node[]) {
      let html = ""
      for (const node of nodes) html += await state.one(node, state)
      return html
    }
    const id = draftId(attrs)
    const target = id && counts.get(id) === 1 ? escapeHtml(id) : undefined
    const source = target && id ? ranges.get(id)?.source : undefined
    const editable = source === undefined ? "" : ` data-draft-source="${escapeHtml(source)}"`
    const slot = children.find(isReplySlot)
    const notes = await renderDraftChildren(children.filter((child) => !isReplySlot(child)))
    const [, , ...replyNodes] = Array.isArray(slot) ? slot : []
    const reply = (await renderDraftChildren(replyNodes)).trim()
    const author = textValue(attrs.author)?.trim()
    const agent = textValue(attrs.agent)?.trim()
    const edited = textValue(attrs.edited)?.trim()
    const stale = [attrs.stale, attrs[":stale"]].some((value) => value === true || value === "true" || value === "")
    const replySource = target && id ? ranges.get(id)?.reply?.source : undefined
    const head =
      `${DRAFT_SPARK}${stale ? "Written from earlier notes" : "Written from the draft"}` +
      (agent ? `<span>· ${escapeHtml(agent)}</span>` : "") +
      (edited ? `<span>· edited by ${escapeHtml(edited)}</span>` : "")
    const useNotes = draftAct(
      "use-notes",
      "Use notes",
      "Put the notes in the doc as normal text, in place of the draft",
    )
    const actions = target
      ? `<div class="drop-draft-actions"><button type="button" class="drop-draft-copy" data-draft-prompt="${target}">${DRAFT_COPY_ICON}<span>Copy prompt</span></button>` +
        `${reply ? "" : useNotes}</div>`
      : `<aside class="callout drop-draft-warning" data-kind="warning"><p><code>::draft</code> needs ${id ? "a unique id" : "an id"} so a prompt can point at it, for example <code>::draft{#d1}</code>.</p></aside>`
    const trash = target
      ? `<button type="button" class="drop-draft-delete" data-draft-act="delete" aria-label="Delete draft #${target}" title="Delete this draft, notes and reply">${DRAFT_TRASH_ICON}</button>`
      : ""
    const replyHtml = reply
      ? `<div class="drop-draft-reply"${replySource === undefined ? "" : ` data-draft-reply-source="${escapeHtml(replySource)}"`}${stale ? " data-draft-stale" : ""}>` +
        `<p class="drop-draft-reply-head">${head}</p><div class="drop-draft-reply-text">${reply}</div></div>` +
        (target
          ? `<div class="drop-draft-reply-actions">${draftAct("use-reply", "Use", "Put this reply in the doc as normal text, in place of the draft")}` +
            `${replySource === undefined ? "" : draftAct("edit-reply", "Edit", "Edit this reply")}${useNotes}</div>`
          : "")
      : ""
    return (
      `<section class="drop-draft"${target ? ` id="draft-${target}" data-draft="${target}"` : ""}>` +
      `<span class="drop-draft-lead">${trash}<span class="drop-draft-tag"${author ? ` title="Notes by ${escapeHtml(author)}"` : ""}>Draft</span></span>` +
      `<div class="drop-draft-body"${editable}><div class="drop-draft-notes">${notes}</div></div>` +
      `${actions}${replyHtml}</section>`
    )
  }

const EMBED_HEIGHT = { min: 120, max: 1600, default: 480 }

function dropBox(link: string, height: unknown, title: string) {
  const pixels = Math.round(Number(height ?? Number.NaN))
  const clamped = Number.isFinite(pixels)
    ? Math.min(EMBED_HEIGHT.max, Math.max(EMBED_HEIGHT.min, pixels))
    : EMBED_HEIGHT.default
  return (
    `<figure class="drop-embed" data-drop-embed="${link}" data-title="${escapeHtml(title)}" style="--drop-embed-height: ${clamped}px">` +
    `<a class="drop-embed-link" href="/d/${link}">${escapeHtml(title)}</a></figure>`
  )
}

const EMBED_BOX = /<figure class="drop-embed" data-drop-embed="([0-9a-hjkmnp-tv-z]{12})"/g

export const embeddedLinks = (html: string) => [...new Set(Array.from(html.matchAll(EMBED_BOX), ([, link]) => link!))]

function boxLonePdfs(nodes: MarkdownNode[], inLink = false): void {
  nodes.forEach((node, index) => {
    if (!Array.isArray(node) || node[0] === null) return
    const [tag, attrs, ...children] = node
    if (tag === "img") {
      const src = textValue(attrs.src)
      if (src && pdfFile(src)) {
        const label = textValue(attrs.alt)?.trim() || "PDF"
        nodes[index] = inLink ? label : ["media", { kind: "pdf", src, label }]
      }
      return
    }
    boxLonePdfs(children, inLink || tag === "a")
    const content = children.filter((child) => typeof child !== "string" || child.trim())
    const [media] = content
    const pdf =
      !inLink &&
      tag === "p" &&
      content.length === 1 &&
      Array.isArray(media) &&
      media[0] === "media" &&
      media[1].kind === "pdf"
    if (pdf && pdfFile(textValue(media[1].src) ?? "")) nodes[index] = ["media", { ...media[1], box: true }]
    else node.splice(2, children.length, ...children)
  })
}

const renderPull: NodeHandler = async (node, state) =>
  (await preset.components.pull!(node, state)).replace('<details class="cd-pull"', '<details class="cd-pull" data-wide')

const renderFiles: NodeHandler = async (node, state) => {
  const html = await preset.components.files!(node, state)
  return html.replace(/<div class="cfs"([^>]*)>/, (opening, attrs: string) =>
    /\sdata-wide(?=[\s=]|$)/.test(attrs) ? opening : `<div class="cfs" data-wide${attrs}>`,
  )
}

const renderMedia: NodeHandler = (node, state) => {
  const [, attrs] = node
  const source = textValue(attrs.src)
  if (attrs.kind !== "pdf" || attrs.box !== true || !source || !pdfFile(source))
    return preset.components.media?.(node, state) ?? ""
  const src = escapeHtml(source)
  const title = escapeHtml(textValue(attrs.label)?.trim() || "PDF")
  return (
    `<figure class="drop-embed" data-drop-src="${src}" data-kind="pdf" data-title="${title}">` +
    `<a class="drop-embed-link" href="${src}">${title}</a></figure>`
  )
}

const renderEmbed: NodeHandler = (node, state) => {
  const [, attrs] = node
  const link = attrs.provider === "drop" ? textValue(attrs.src)?.match(DROP_LINK)?.[1] : undefined
  if (link) return dropBox(link, attrs.height, textValue(attrs.label) ?? "Embedded drop")
  return preset.components.embed?.(node, state) ?? ""
}

const renderDropEmbed: NodeHandler = ([, attrs]) => {
  const link = textValue(attrs.link)?.trim().match(DROP_LINK)?.[1]
  if (!link)
    return `<aside class="callout" data-kind="warning"><p><code>::drop</code> needs the link of the drop to show: <code>::drop{link=k7f2q9m4x8wd}</code>.</p></aside>`
  return dropBox(link, attrs.height, textValue(attrs.title)?.trim() || "Embedded drop")
}

const PROBLEM_ICON =
  '<svg aria-hidden="true" class="render-error-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>'
const FOLD_ICON =
  '<svg aria-hidden="true" class="render-error-fold" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>'

function problemsHtml(issues: string[]) {
  const title = issues.length === 1 ? "This doc has a problem" : `This doc has ${issues.length} problems`
  const items = issues.map(
    (issue) =>
      `<li>${escapeHtml(issue)
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/^(<code>::[\w-]+<\/code>) (\d+) /, "$1 #$2 ")}</li>`,
  )
  return (
    `<details class="render-error" open><summary>${PROBLEM_ICON}<span>${title}</span>${FOLD_ICON}</summary>` +
    `<p class="render-error-hint">Fix ${issues.length === 1 ? "it" : "them"} in the Markdown and publish again. Readers see this box until then.</p>` +
    `<ul>${items.join("")}</ul></details>`
  )
}

const HIGHLIGHT_LIMIT_RULE = "comark/shiki/source-too-long"
const RETRIED_RULE = /\/(?:download-failed|server-unreachable)$/

type DocumentMeta = Awaited<ReturnType<typeof parseMarkdown>>["meta"]

const Issues = v.fallback(v.array(v.string()), [])
const IssueRules = v.fallback(v.record(v.string(), v.string()), {})

const DOC_POLL_DECIDE = /^`::poll` \d+ \(`#([^`]+)`\): `decide` isn't a prop/

function issuesOf(meta: DocumentMeta, docPollIds: Set<string>) {
  const rules = v.parse(IssueRules, meta.issueRules)
  const all = v
    .parse(Issues, meta.issues)
    .filter(
      (issue) =>
        rules[issue] !== HIGHLIGHT_LIMIT_RULE &&
        !(rules[issue] === "comark/quiz/unknown-prop" && docPollIds.has(DOC_POLL_DECIDE.exec(issue)?.[1] ?? "")),
    )
  return { all, retry: all.some((issue) => RETRIED_RULE.test(rules[issue] ?? "")) }
}

interface MarkdownProblem {
  rule: string
  severity: "error" | "warning"
  line: number
  column?: number
  message: string
  fix: string
}

const DROP_ERROR_RULE = /^comark\/(?:unclosed-block|malformed-attributes|unknown-component|annotate\/.+)$/

const LINT_COMPONENTS = [...ALLOWED_TAGS, ...preset.blocks]

const DECIDE_WARNING = /^`::poll`.*`decide` isn't a prop/
const TOP_LEVEL_POLL = /^::poll\{/

const checkTours: ComarkPlugin<{ issues?: string[] }> = {
  name: "drop-before-after",
  post({ tree }) {
    const roots = new Set(rootsOf(tree.nodes))
    let index = 0
    visit(
      tree,
      (node) => Array.isArray(node) && node[0] === "before-after",
      (node) => {
        if (!Array.isArray(node) || node[0] !== "before-after") return
        index++
        const issues = (tree.meta.issues ??= [])
        const block = `\`::before-after\` ${index}`
        if (!roots.has(node)) issues.push(`${block} is inside another block. Move it to the top level of the doc.`)
        for (const { message } of readBeforeAfter(node).issues) issues.push(message.replace("before-after", block))
        const [, { title }, ...shots] = node
        return ["compare", { title }, ...shots]
      },
    )
  },
}

async function lintDocument(markdown: string, event?: H3Event) {
  const source = renameLegacyProps(markdown)
  const tours = source.includes("::before-after")
  let state: Parameters<NonNullable<ComarkPlugin["post"]>>[0] | undefined
  const capture: ComarkPlugin = { name: "drop-parsed", post: (parsed) => void (state = parsed) }
  const plugins = tours ? [checkTours, ...renderPlugins] : [...readerPlugins, capture]
  const found = await lint(source, { plugins, components: LINT_COMPONENTS })
  const document: ReaderDocument | undefined = state && (await readerSecurity.post?.(state), state.tree)
  const lines = source.split("\n")
  const problems = found.flatMap(({ rule, severity, line, column, message, fix, cause }): MarkdownProblem[] => {
    if (cause !== undefined && !(rule === "comark/invalid-frontmatter" || message.startsWith("Comark could not"))) {
      logError(event, cause, { action: "markdown_lint", rule, message })
      return []
    }
    if (rule === "comark/plugin-issue" && message.startsWith("`::before-after` "))
      return [{ rule: "drop/before-after", severity: "error", line, message, fix }]
    if (rule === HIGHLIGHT_LIMIT_RULE) return []
    if (
      rule === "comark/quiz/unknown-prop" &&
      DECIDE_WARNING.test(message) &&
      TOP_LEVEL_POLL.test(lines[line - 1] ?? "")
    )
      return []
    const error = cause !== undefined || severity === "error" || DROP_ERROR_RULE.test(rule)
    return [{ rule, severity: error ? "error" : "warning", line, ...(column && { column }), message, fix }]
  })
  return { problems, document }
}

export const lintMarkdown = async (markdown: string, event?: H3Event) => (await lintDocument(markdown, event)).problems

export const problemLine = ({ line, column, rule, message, fix }: MarkdownProblem) =>
  `${line}${column ? `:${column}` : ""} ${rule} ${message}${fix ? ` ${fix}` : ""}`

// A gateway may pass on only the first line of a refusal and mask what it quotes, so that line names where to
// start without the doc's words. The rule here is the one whose name alone doesn't say what to write.
const PLAIN_FIX: Record<string, string> = { "comark/quiz/no-options": ": start each option with - [ ]" }

export async function requirePublishableMarkdown(markdown: string, event?: H3Event) {
  const { problems, document } = await lintDocument(markdown, event)
  const errors = problems.filter((problem) => problem.severity === "error")
  if (!errors.length) return { problems, document }
  const [first] = errors
  throw new HTTPError({
    status: 400,
    statusText:
      errors.length === 1
        ? `Line ${first!.line}: ${first!.message}`
        : `This doc has ${errors.length} errors. Line ${first!.line}: ${first!.message}`,
    message: `Drop didn't publish this doc. Fix ${errors.length === 1 ? "this error" : `these ${errors.length} errors`} and publish again, from line ${first!.line} (${first!.rule}${PLAIN_FIX[first!.rule] ?? ""}):\n${errors.map((error) => `- ${problemLine(error)}`).join("\n")}`,
    data: { problems },
  })
}

const DOC_POLL_RUNTIME = "<style data-comark-quiz>"
const AFTER_POLLS = (node: MarkdownNode) =>
  typeof node === "string"
    ? !node.trim()
    : Array.isArray(node) &&
      typeof node[0] === "string" &&
      (node[0] === "poll" || node[0] === "toc-rail" || node[0].endsWith("-runtime") || node[0].endsWith("-styles"))

const rootsOf = (nodes: MarkdownNode[]) =>
  nodes.flatMap((node): MarkdownNode[] => {
    if (!Array.isArray(node) || node[0] !== "comments") return [node]
    const [, , ...children] = node
    return children
  })

function docPollsOf(nodes: MarkdownNode[]) {
  const roots = rootsOf(nodes)
  const polls = new Map<MarkdownNode, { id: string; trailing: boolean }>()
  roots.forEach((node, index) => {
    if (!Array.isArray(node) || node[0] !== "poll") return
    const id = textValue(node[1]["quiz-id"])?.trim() ?? ""
    polls.set(node, { id, trailing: roots.slice(index + 1).every(AFTER_POLLS) })
  })
  return polls
}

export async function docQuestionIds(markdown: string, parsed?: ReaderDocument) {
  if (!/poll/i.test(markdown)) return []
  const { nodes } = parsed ?? (await parseForReaders(renameLegacyProps(markdown)))
  return [...docPollsOf(nodes).values()].map((poll) => poll.id)
}

export async function renderMarkdownBody(
  markdown: string,
  blobKey: string,
  event?: H3Event,
  parsed?: ReaderDocument,
): Promise<{ title: string; html: string; tour?: TourStep[]; retry?: true; failed?: true }> {
  try {
    const document = parsed ?? (await parseForReaders(renameLegacyProps(markdown)))
    boxLonePdfs(document.nodes)
    capProseImageWidths(document.nodes)
    widenImages(document.nodes)
    markScrollableTables(document.nodes)
    linkIssueNumbers(document.nodes)
    const supersedes = supersedesHref(document.frontmatter.supersedes)
    const revision = supersedes
      ? `<p class="revision-note">Revision of <a href="${escapeHtml(supersedes)}">a previous document</a>.</p>`
      : ""
    const docPolls = docPollsOf(document.nodes)
    const { all: issues, retry } = issuesOf(document.meta, new Set([...docPolls.values()].map((poll) => poll.id)))
    const problems = issues.length ? problemsHtml(issues) : ""
    const renderPoll: NodeHandler = async (node, state) => {
      const html = await preset.components.poll!(node, state)
      const poll = docPolls.get(node)
      if (!poll?.id) return html
      const at = html.indexOf(DOC_POLL_RUNTIME)
      return (
        `<div class="drop-doc-poll" data-drop-poll="${escapeHtml(poll.id)}"${poll.trailing ? " data-trailing" : ""}>` +
        `${at < 0 ? html : html.slice(0, at)}</div><!--/drop-doc-poll-->${at < 0 ? "" : html.slice(at)}`
      )
    }
    const changes = new Map<Node, TourStep>()
    for (const node of rootsOf(document.nodes)) {
      const step = tourStep(node)
      if (step) changes.set(node, step)
    }
    const tour = [...changes.values()].sort((a, b) => b.priority - a.priority)
    const links = new Map<string, string>()
    if (tour.length && /^[\da-f-]{36}\.(?:md|markdown|txt)$/i.test(blobKey)) {
      const { seal } = await import("./review")
      for (const step of tour) {
        const link = new URL(step.after)
        if (links.has(link.origin)) continue
        link.hash = "drop-tour=" + (await seal(event, "tour", { key: blobKey, origin: link.origin })) + "&step=0"
        links.set(link.origin, link.href)
      }
    }
    const renderBeforeAfter: NodeHandler = async (node, state) => {
      const [, { title }, ...shots] = node
      const compare = await preset.components.compare!(["compare", { title }, ...shots], state)
      const step = changes.get(node)
      const link = step && links.get(new URL(step.after).origin)
      if (!link) return compare
      return compare + `<p><a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">Start Tour</a></p>`
    }
    let renderDraft: NodeHandler | undefined
    const content = await renderHtmlFromDocument(document, {
      components: {
        ...preset.components,
        "before-after": renderBeforeAfter,
        poll: renderPoll,
        pull: renderPull,
        files: renderFiles,
        alert: renderCallout,
        callout: renderCallout,
        caution: renderCallout,
        draft: (node, state) => {
          renderDraft ??= draftRenderer(countDraftIds(document.nodes), draftRanges(splitFrontmatter(markdown).body))
          return renderDraft(node, state)
        },
        drop: renderDropEmbed,
        embed: renderEmbed,
        important: renderCallout,
        info: renderCallout,
        media: renderMedia,
        note: renderCallout,
        tip: renderCallout,
        warning: renderCallout,
      },
    })
    return {
      title: documentTitle(document),
      ...(tour.length && { tour }),
      html: revision + problems + (content || '<p class="empty-document">This document is empty.</p>'),
      ...(retry && { retry: true as const }),
    }
  } catch (error) {
    logError(event, error, { action: "markdown_render", blobKey })
    return {
      title: "Untitled document",
      html: `<p class="render-error">Drop could not render this document. Its immutable source is still available below.</p><pre><code>${escapeHtml(markdown)}</code></pre>`,
      failed: true,
    }
  }
}

export const renderMarkdownCached = (
  key: string,
  markdown: () => Promise<string>,
  event?: H3Event,
  parsed?: ReaderDocument,
) => cachedMarkdown(key, markdown, (text) => renderMarkdownBody(text, key, event, parsed), event)

export async function renderMarkdownDocument(
  markdown: () => Promise<string>,
  pathname: string,
  key: string,
  event?: H3Event,
): Promise<string> {
  const { title, html: body } = await renderMarkdownCached(key, markdown, event)
  return `<!doctype html>
<html lang="en" class="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="theme-color" content="#ffffff">
  <title>${escapeHtml(title)} · Drop</title>
  <style>${TYPESET_CSS}</style>
</head>
<body>
  <main>
    <article class="typeset typeset-compact">${await withPullRequestStates(body, event)}</article>
  </main>
  <footer class="document-footer">
    <a href="https://drop.vitehub.dev">Built with drop.vitehub.dev</a>
    <span aria-hidden="true">·</span>
    <a href="${escapeHtml(pathname)}?raw">Source</a>
    <span aria-hidden="true">·</span>
    <a href="/report?target=${encodeURIComponent(pathname)}">Report</a>
  </footer>
  <script>${TALL_IMAGES_SCRIPT}</script>
  <script src="/vendor/medium-zoom/medium-zoom.min.js" defer></script>
  <script src="/document-zoom.js" defer></script>
</body>
</html>`
}

type PropertyNode = [string, Record<string, string>, ...(PropertyNode | string)[]]

function timeNode(at: number): PropertyNode {
  const time = describeTime(new Date(at).toISOString(), { timeZone: "UTC", threshold: "none" })!
  const label = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(at)
  const id = `cfm-updated-${at}`
  return [
    "time",
    { class: "ctm", datetime: time.datetime, "data-mode": "absolute", tabindex: "0", "aria-describedby": id },
    label,
    ["span", { class: "ctm-tip", role: "tooltip", id }, ["span", { class: "ctm-pill" }, time.tip]],
  ]
}

const PROPERTIES_BOX = /<dl class="cfm"[^>]*>/
const CHIP_STYLES = /<style data-comark-chips[^>]*>[\s\S]*?<\/style>/
const PROPERTIES_STYLES = /<style data-comark-properties[^>]*>[\s\S]*?<\/style>/

export async function withDocProperties(
  html: string,
  doc: { resources: DropResource[]; updatedAt: number; label?: DocHeaderLabel | null },
) {
  const open = html.search(PROPERTIES_BOX)
  const close = open === -1 ? -1 : html.indexOf("</dl>", open)
  const box = open === -1 ? "" : html.slice(open, close)
  const labelHtml = doc.label ? docHeaderLabelHtml(doc.label) : ""
  const links = doc.resources.filter((resource) => !box.includes(`href="${escapeHtml(resource.url)}"`))
  // SAFETY: chipNode builds an element node, [tag, attributes, ...children], as PropertyNode describes.
  const chips = links.map(
    (resource) => chipNode(resource.url, linkText(resource), faviconUrl(resource.url)) as PropertyNode,
  )
  const rows: PropertyNode[] = [
    ...(links.length
      ? [
          [
            "div",
            { "data-key": "links", "data-kind": links.length === 1 ? "link" : "tags" },
            ["dt", {}, links.length === 1 ? "Link" : "Links"],
            ["dd", {}, ...chips],
          ] satisfies PropertyNode,
        ]
      : []),
    ["div", { "data-key": "updated", "data-kind": "date" }, ["dt", {}, "Updated"], ["dd", {}, timeNode(doc.updatedAt)]],
  ]
  const rendered = await renderHtmlFromDocument(
    // SAFETY: the rows are Drop's own nodes, with hrefs resources.ts already checked (https, or http on localhost).
    { nodes: [["properties", {}, ...rows]] } as Parameters<typeof renderHtmlFromDocument>[0],
    { components: preset.components },
  )
  const own = CHIP_STYLES.test(html)
  if (open === -1) {
    const withLabel = labelHtml ? rendered.replace(PROPERTIES_BOX, (match) => match + labelHtml) : rendered
    return (own ? withLabel.replace(CHIP_STYLES, "") : withLabel) + html
  }
  const opening = PROPERTIES_BOX.exec(rendered)!
  const start = opening.index + opening[0].length
  const end = rendered.lastIndexOf("</dl>")
  const added = rendered.slice(start, end)
  const dated = box.includes("<time")
  const runtime = dated ? "" : rendered.slice(0, opening.index).replace(PROPERTIES_STYLES, "")
  const after = dated ? "" : rendered.slice(end + "</dl>".length)
  const existingBox = labelHtml ? box.replace(PROPERTIES_BOX, (match) => match + labelHtml) : box
  return (
    html.slice(0, open) +
    runtime +
    existingBox +
    (own ? added.replace(CHIP_STYLES, "") : added) +
    "</dl>" +
    after +
    html.slice(close + "</dl>".length)
  )
}
