import { escapeUTF8 as escapeHtml } from "entities"
import COPY_ICON_CSS from "./copy-icon.css?raw"
import { labelLetter, labelTones } from "./label-tones"
import { siteTile } from "./site-tile"

type DocHeaderAction = { id: "markdown" | "download" | "pdf"; label: string; kbd?: string }
export type DocHeaderWho = {
  name: string
  image: string | null
  agent?: { label: string; logo: string }
  tip?: string
}
export type DocHeaderFact = {
  icon: "views" | "file" | "person" | "folder"
  label: string
  value: string
  detail?: string
  parts?: { icon: "person" | "anonymous" | "agent"; n: number; tip: string }[]
  who?: DocHeaderWho
  folder?: string
}
export type DocHeaderLabel = {
  id: string
  name: string
  color: string
  icon: string | null
  description: string | null
}
export type DocHeader = {
  inbox?: boolean
  actions: DocHeaderAction[]
  includeComments?: boolean
  label?: DocHeaderLabel | null
  facts: DocHeaderFact[]
  related: { id: string; title: string; href: string; icon: string }[]
}
type DocHeaderFolderItem = {
  id: string
  title: string
  icon: DocHeaderKindIcon
  at: string
  tip: string
  current: boolean
}
export type DocHeaderFolder = { id: string; title: string; items: DocHeaderFolderItem[] }
export type DocHeaderKindIcon = "doc" | "code" | "image" | "file" | "folder" | "link"

const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`

const ICONS = {
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  check: '<path d="M20 6L9 17l-5-5" pathLength="1"/>',
  chevron: '<path d="m6 9l6 6l6-6"/>',
  markdown: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 15V9l2.5 3L11 9v6m5-6v6m-2-2l2 2l2-2"/>',
  download: '<path d="M12 15V3m9 12v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10l5 5l5-5"/>',
  pdf: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M10 13H8m8 4H8m8-8H8"/>',
  comments: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  views:
    '<path d="M2.062 12.348a1 1 0 0 1 0-.696a10.75 10.75 0 0 1 19.876 0a1 1 0 0 1 0 .696a10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  doc: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M10 9H8m8 4H8m8 4H8"/>',
  code: '<path d="m16 18l6-6l-6-6M8 6l-6 6l6 6"/>',
  image:
    '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15l-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  person: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  anonymous:
    '<circle cx="6" cy="15" r="4"/><circle cx="18" cy="15" r="4"/><path d="M14 15a2 2 0 0 0-4 0M2.5 13L5 7c.7-1.3 1.4-2 3-2m13.5 8L19 7c-.7-1.3-1.5-2-3-2"/>',
  agent:
    '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
  folder:
    '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  open: '<path d="M15 3h6v6m-11 5L21 3m-3 10v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
}
const SVGS = Object.fromEntries(Object.entries(ICONS).map(([name, body]) => [name, svg(body)]))
const MASKS = Object.fromEntries(
  (["views", "file", "person", "folder"] as const).map((name) => [
    name,
    `url("data:image/svg+xml,${encodeURIComponent(svg(ICONS[name]).replace("currentColor", "#000"))}")`,
  ]),
)

export function docHeaderLabelHtml(label: DocHeaderLabel): string {
  const hex = /^#[0-9a-f]{6}$/i.test(label.color) ? label.color : "#737373"
  const style = Object.entries(labelTones(hex))
    .map(([key, value]) => `${key}:${value}`)
    .join(";")
  const tile = `<span class="drop-tile">${escapeHtml(labelLetter(label.name))}</span>`
  const mark = label.icon ? `<img src="${escapeHtml(label.icon)}" alt="" referrerpolicy="no-referrer">` : tile
  const tip = label.description ? `${label.name} \u2014 ${label.description}` : label.name
  const key = JSON.stringify({
    id: label.id,
    name: label.name,
    color: label.color,
    icon: label.icon,
    description: label.description,
  })
  return `<drop-doc-label data-label-key="${escapeHtml(key)}" data-label-letter="${escapeHtml(labelLetter(label.name))}"><dt>Label</dt><dd><span class="drop-label" style="${escapeHtml(style)}">${mark}${escapeHtml(label.id)}<span class="drop-label-tip" role="tooltip">${escapeHtml(tip)}</span></span></dd></drop-doc-label>`
}

export const DOC_HEADER_CSS = `
article > dl.cfm, .drop-head { position: relative; grid-template-columns: max-content minmax(0, 1fr); column-gap: 1rem; }
article > dl.cfm > div, .drop-head > div, drop-doc-label, drop-doc-facts, drop-doc-facts > div, drop-doc-facts > div > div { grid-column: 1 / -1; grid-template-columns: subgrid; column-gap: 1rem; }
.drop-head.drop-acts > div:first-of-type > dd { padding-right: 7.5rem; }
article > dl.drop-head.drop-inbox:not(.drop-revealed):not(:has(> div:not([data-key="links"], [data-key="updated"]))) { float: right; display: block; container-type: normal; margin: 0 0 .5rem .75rem; padding: 0; border: 0; width: max-content; }
.drop-head.drop-inbox > :is(drop-doc-label, drop-doc-more, drop-doc-facts, [data-key="updated"], [data-key="links"]):not(.drop-target) { display: none; }
.drop-head.drop-inbox > drop-doc-actions { position: static; }
article > dl.drop-inbox + h1 { margin-top: 0; }
drop-doc-actions { position: absolute; top: 0; right: 0; display: flex; align-items: center; height: 2rem; user-select: none; }
drop-doc-actions[hidden], drop-doc-more[hidden], drop-doc-facts[hidden] { display: none; }
.drop-split { display: inline-flex; }
.drop-btn { display: inline-flex; align-items: center; gap: .375rem; height: 1.75rem; padding: 0 .625rem; border: 1px solid var(--border); background: var(--background); color: var(--foreground); font: 500 .8125rem/1 var(--font-sans); cursor: pointer; white-space: nowrap; transition: background-color .12s, color .12s, transform .12s; }
@media (hover: hover) { .drop-btn:hover { background: var(--accent); } }
.drop-btn:active { transform: scale(.97); }
.drop-btn svg { width: .9375rem; height: .9375rem; }
.drop-btn [data-slot="copy-button-label"] { display: inline-block; position: relative; white-space: pre; overflow-x: clip; }
.drop-btn [data-slot="copy-button-label"] > span { display: inline-block; }
.drop-btn[data-pending] { cursor: progress; }
.drop-btn[data-pending] [data-icon="copy"] { opacity: .5; }
.drop-btn:focus-visible, .drop-more:focus-visible, .drop-pop button:focus-visible, .drop-folder:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.drop-split > .drop-btn:first-child { border-radius: calc(var(--radius) - 2px) 0 0 calc(var(--radius) - 2px); }
.drop-split > .drop-btn:only-child { border-radius: calc(var(--radius) - 2px); }
.drop-split > .drop-arrow { width: 1.75rem; padding: 0; justify-content: center; border-left: 0; border-radius: 0 calc(var(--radius) - 2px) calc(var(--radius) - 2px) 0; color: var(--muted-foreground); anchor-name: --drop-doc-arrow; }
.drop-split > .drop-arrow:hover { color: var(--foreground); }
.drop-split > .drop-arrow svg { width: .875rem; height: .875rem; }
.drop-note { position: absolute; top: 2.25rem; right: 0; padding: .25rem .5rem; border-radius: calc(var(--radius) - 2px); background: var(--popover); color: var(--destructive, #dc2626); box-shadow: 0 0 0 1px var(--border), 0 4px 16px -4px rgb(0 0 0/.12); font: 500 .75rem/1.25 var(--font-sans); white-space: nowrap; }
.drop-note:empty { display: none; }
.drop-note.drop-sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); box-shadow: none; }
.drop-pop { inset: auto; margin: 0; min-width: 13.5rem; padding: .25rem; border: 1px solid color-mix(in oklab, var(--border) 60%, transparent); border-radius: calc(var(--radius) + 2px); background: var(--popover); color: var(--popover-foreground); box-shadow: 0 4px 16px -4px rgb(0 0 0/.12), 0 1px 3px rgb(0 0 0/.06); opacity: 0; transform: translateY(-4px) scale(.98); transition: opacity .14s cubic-bezier(.23,1,.32,1), transform .14s cubic-bezier(.23,1,.32,1), overlay .14s allow-discrete, display .14s allow-discrete; }
.drop-pop:popover-open { opacity: 1; transform: none; }
@starting-style { .drop-pop:popover-open { opacity: 0; transform: translateY(-4px) scale(.98); } }
.drop-menu { position-anchor: --drop-doc-arrow; position-area: bottom span-left; margin-top: .25rem; position-try-fallbacks: flip-block; transform-origin: top right; }
.drop-pop button { display: flex; width: 100%; align-items: center; gap: .5rem; height: 2rem; padding: 0 .5rem; border: 0; border-radius: calc(var(--radius) - 4px); background: none; color: inherit; font: 400 .8125rem/1 var(--font-sans); text-align: left; cursor: pointer; }
.drop-pop button:hover, .drop-pop button:focus-visible { background: var(--accent); outline: none; }
.drop-pop svg { flex: none; width: 1rem; height: 1rem; color: var(--muted-foreground); }
.drop-pop hr { margin: .25rem -.25rem; border: 0; border-top: 1px solid var(--border); }
.drop-switch { display: flex; flex: none; width: 1.75rem; height: 1rem; margin-left: auto; padding: .125rem; border-radius: 1rem; background: var(--border); transition: background-color .14s; }
.drop-switch::before { content: ""; width: .75rem; height: .75rem; border-radius: 50%; background: var(--background); transition: transform .14s cubic-bezier(.23,1,.32,1); }
[aria-checked="true"] > .drop-switch { background: var(--foreground); }
[aria-checked="true"] > .drop-switch::before { transform: translateX(.75rem); }
.drop-pop kbd { margin-left: auto; padding: 0 .3rem; border-radius: .25rem; background: color-mix(in oklab, var(--foreground) 7%, transparent); font: 400 .6875rem/1.25rem var(--font-sans); }
drop-folder-menu { position-anchor: --drop-folder; position-area: bottom span-right; margin-top: .25rem; position-try-fallbacks: flip-block, flip-inline; transform-origin: top left; width: min(22rem, calc(100vw - 2rem)); }
drop-folder-menu button > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
drop-folder-menu button > time { flex: none; color: var(--muted-foreground); font-size: .75rem; font-variant-numeric: tabular-nums; }
drop-folder-menu button[aria-current] > span { font-weight: 600; }
drop-folder-menu p { margin: 0; padding: .5rem; color: var(--muted-foreground); font: 400 .8125rem/1.25 var(--font-sans); }
.drop-folder { display: inline-flex; align-items: center; gap: .25rem; max-width: 100%; margin: 0 -.375rem; padding: 0 .375rem; line-height: inherit; border: 0; border-radius: calc(var(--radius) - 4px); background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; anchor-name: --drop-folder; }
.drop-folder:hover, .drop-folder[aria-expanded="true"] { background: var(--accent); }
.drop-folder svg { flex: none; width: .875rem; height: .875rem; color: var(--muted-foreground); }
.drop-who { display: inline-flex; align-items: center; gap: .375rem; max-width: 100%; vertical-align: top; }
.drop-who img { display: block; flex: none; width: 1rem; height: 1rem; margin: 0; border-radius: 50%; object-fit: cover; }
.drop-who .drop-logo { border-radius: .25rem; }
.drop-who .drop-initial { display: inline-grid; flex: none; place-items: center; width: 1rem; height: 1rem; border-radius: 50%; background: var(--muted); color: var(--muted-foreground); font: 600 .5625rem/1 var(--font-sans); }
.drop-who .drop-dot { color: var(--muted-foreground); }
drop-doc-more { position: absolute; right: 0; display: flex; align-items: center; height: 2rem; user-select: none; }
.drop-more { display: inline-flex; align-items: center; gap: .25rem; height: 1.75rem; padding: 0 .375rem 0 .5rem; border: 0; border-radius: calc(var(--radius) - 4px); background: none; color: var(--muted-foreground); font: 400 .8125rem/1 var(--font-sans); cursor: pointer; transition: background-color .12s, color .12s; }
@media (hover: hover) { .drop-more:hover { background: var(--accent); color: var(--foreground); } }
.drop-more svg { width: .875rem; height: .875rem; transition: transform .24s cubic-bezier(.23,1,.32,1); }
.drop-open .drop-more svg { transform: rotate(180deg); }
.drop-more-word { display: inline-grid; justify-items: start; }
.drop-more-word > span { grid-area: 1 / 1; transition: opacity .2s cubic-bezier(.23,1,.32,1), filter .2s cubic-bezier(.23,1,.32,1), transform .2s cubic-bezier(.23,1,.32,1); }
.drop-more-word > span[aria-hidden="true"] { opacity: 0; filter: blur(2px); transform: translateY(4px); }
.drop-more-word > span:first-child[aria-hidden="true"] { transform: translateY(-4px); }
drop-doc-facts { display: grid; grid-template-rows: 0fr; opacity: 0; transition: grid-template-rows .24s cubic-bezier(.23,1,.32,1), opacity .18s cubic-bezier(.23,1,.32,1); }
.drop-head:not(.drop-open):has(> drop-doc-facts:not([hidden])) { padding-bottom: .625rem; }
.drop-open > drop-doc-facts { grid-template-rows: 1fr; opacity: 1; }
drop-doc-facts > div { display: grid; row-gap: .125rem; min-height: 0; overflow: hidden; }
drop-doc-facts > div > div, drop-doc-label { display: grid; align-items: start; }
drop-doc-label dd { display: flex; align-items: center; margin: 0; }
.drop-label { position: relative; display: inline-flex; align-items: center; gap: .3125rem; height: 1.375rem; padding: 0 .4375rem 0 .25rem; border-radius: .375rem; background: var(--c-bg); box-shadow: inset 0 0 0 1px var(--c-line); color: var(--c-fg); font: 600 .75rem/1 ui-monospace, "SF Mono", Menlo, monospace; letter-spacing: -.01em; cursor: default; }
.drop-label img, .drop-label .drop-tile { display: block; width: .875rem; height: .875rem; margin: 0; flex: none; border-radius: .1875rem; object-fit: cover; }
.drop-label .drop-tile { display: grid; place-items: center; background: var(--c-ic); color: #fff; font: 700 .5625rem/1 var(--font-sans); }
.drop-label-tip { position: absolute; z-index: 5; left: 0; top: calc(100% + .375rem); width: max-content; max-width: 18rem; padding: .375rem .5rem; border-radius: .375rem; background: var(--foreground); color: var(--background); font: 400 .75rem/1.35 var(--font-sans); letter-spacing: 0; opacity: 0; pointer-events: none; transform: translateY(-2px); transition: opacity .12s, transform .12s; }
.drop-label:hover .drop-label-tip { opacity: 1; transform: none; }
:root.dark .drop-label { background: var(--c-dbg); box-shadow: inset 0 0 0 1px var(--c-dline); color: var(--c-dfg); }
.drop-fact-detail { color: var(--muted-foreground); }
.drop-fact-part { display: inline-flex; align-items: center; gap: .25rem; color: var(--muted-foreground); font-variant-numeric: tabular-nums; cursor: default; }
.drop-fact-part:first-of-type { margin-left: .375rem; }
.drop-fact-part + .drop-fact-part { margin-left: .5rem; }
.drop-fact-part svg { width: .875rem; height: .875rem; }
@container cfm (max-width: 22rem) {
  article > dl.cfm > div, .drop-head > div, drop-doc-label, drop-doc-facts, drop-doc-facts > div, drop-doc-facts > div > div { grid-template-columns: minmax(0, 1fr); }
  .drop-head.drop-acts > div:first-of-type > dd { padding-right: 0; }
}
.drop-head .cp.drop-folded { display: none; }
.drop-links-toggle { display: inline-flex; align-items: center; gap: .25rem; height: 1.5rem; padding: 0 .375rem 0 .5rem; border: 0; border-radius: calc(var(--radius) - 4px); background: none; color: var(--muted-foreground); font: 400 .8125rem/1 var(--font-sans); font-variant-numeric: tabular-nums; vertical-align: middle; cursor: pointer; user-select: none; transition: background-color .12s, color .12s, transform .12s; }
.drop-links-toggle::before { content: attr(data-label); }
@media (hover: hover) { .drop-links-toggle:hover { background: var(--accent); color: var(--foreground); } }
.drop-links-toggle:active { transform: scale(.97); }
.drop-links-toggle:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.drop-links-toggle svg { width: .875rem; height: .875rem; transition: transform .24s cubic-bezier(.23,1,.32,1); }
.drop-links-toggle[aria-expanded="true"] svg { transform: rotate(180deg); }
@media (prefers-reduced-motion: reduce) { drop-doc-facts, .drop-more svg, .drop-pop, .drop-links-toggle svg, .drop-switch, .drop-switch::before { transition: none; } .drop-more-word > span { transition: opacity .15s ease; filter: none !important; transform: none !important; } }
@media print { drop-doc-actions, drop-doc-more, drop-doc-facts, .drop-pop, .drop-links-toggle { display: none !important; } .drop-head .cp.drop-folded { display: inline-flex; } .drop-head.drop-acts > div:first-of-type > dd { padding-right: 0; } }
${COPY_ICON_CSS}
`

const COPIED_MS = 1400
const LINKS_ALL = 8
const LINKS_SHOWN = 6

export const DOC_HEADER_SCRIPT = String.raw`(() => {
  const box = document.querySelector("article > dl.cfm");
  if (!box) return;
  const SVGS = ${JSON.stringify(SVGS)}, MASKS = ${JSON.stringify(MASKS)}, COPIED_MS = ${COPIED_MS}, LINKS_ALL = ${LINKS_ALL}, LINKS_SHOWN = ${LINKS_SHOWN};
  box.classList.add("drop-head");
  const post = (message) => parent.postMessage(Object.assign({ __drop: true }, message), "*");
  const el = (tag, props, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };
  const icon = (name) => { const span = document.createElement("span"); span.innerHTML = SVGS[name]; return span.firstChild; };

  // A chip as comark-chips draws one (chipNode): the site's icon, then the words.
  function chip(href, text, src) {
    const a = el("a", { className: "cp", href }, el("img", { className: "cp-img", src, alt: "" }), text);
    a.dataset.kind = "favicon";
    a.dataset.dropAdded = "";
    return a;
  }

  // A chip's icon that doesn't load (a sign-in proxy in front of Drop's /api/favicons/, a host that's down) takes its
  // site's letter tile, as the server draws one for a site without an icon, instead of an empty space before the
  // words. The server supplies the canonical name for favicon chips; other chips fall back to a hostname guess.
  // An agent's logo that fails goes, leaving its name. Images that
  // failed before this script ran are caught up at once.
  const siteTile = ${siteTile.toString()};
  const labelTones = ${labelTones.toString()};
  const labelLetter = ${labelLetter.toString()};
  function siteName(href) {
    const labels = new URL(href, location.href).hostname.replace(/^www\./, "").split(".");
    if (labels.length < 2) return labels[0] || "?";
    const at = labels.length > 2 && /^[a-z]{2}$/.test(labels[labels.length - 1]) && /^(?:co|com|org|net|gov|ac|edu)$/.test(labels[labels.length - 2]) ? 3 : 2;
    return labels[labels.length - at];
  }
  function brokenImage(img) {
    const chip = img.matches("img.cp-img") && img.closest("a[href]");
    if (chip && !img.src.startsWith("data:")) img.src = "data:image/svg+xml," + encodeURIComponent(siteTile(img.dataset.dropSite || siteName(chip.href)));
    else if (img.matches(".drop-who img")) img.remove();
    else if (img.matches(".drop-label img")) {
      const letter = img.closest("drop-doc-label")?.dataset.labelLetter || "?";
      img.replaceWith(el("span", { className: "drop-tile" }, letter));
    }
  }
  document.addEventListener("error", (e) => { if (e.target instanceof HTMLImageElement) brokenImage(e.target); }, true);
  document.querySelectorAll("img.cp-img, .drop-label img").forEach((img) => { if (img.complete && !img.naturalWidth) brokenImage(img); });

  const rows = () => Array.from(box.children).filter((child) => child.localName === "div");
  const actions = el("drop-doc-actions", { hidden: true });
  const more = el("drop-doc-more", { hidden: true });
  const facts = el("drop-doc-facts", { hidden: true, id: "drop-doc-facts" });
  // Custom elements, not divs: comment anchors count the box's divs. The list sits outside the facts, which clip.
  const folderMenu = el("drop-folder-menu", { className: "drop-pop", id: "drop-folder-menu" });
  folderMenu.popover = "auto";
  box.append(actions, more, facts, folderMenu);

  // Up and Down move through a popover's buttons, Home and End to its ends.
  function arrowKeys(pop) {
    pop.addEventListener("keydown", (e) => {
      const items = Array.from(pop.querySelectorAll("button"));
      const at = items.indexOf(document.activeElement);
      const to = e.key === "ArrowDown" ? at + 1 : e.key === "ArrowUp" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? -1 : null;
      if (to === null || !items.length) return;
      e.preventDefault();
      items[(to + items.length) % items.length].focus();
    });
  }
  arrowKeys(folderMenu);

  // Copy: its Markdown, which the viewer sends once it's asked (doc-intent), so a click writes it at once.
  let markdown = null, asked = false, waiting = [], copiedTimer = 0, noteTimer = 0;
  const intent = () => { if (!asked) { asked = true; post({ type: "doc-intent" }); } };
  const markdownText = () => markdown !== null ? Promise.resolve(markdown) : new Promise((resolve, reject) => { waiting.push({ resolve, reject }); intent(); });
  document.addEventListener("drop:morphed", () => { markdown = null; asked = false; });
  function gotMarkdown(text) {
    const list = waiting;
    waiting = [];
    if (typeof text === "string") { markdown = text; for (const w of list) w.resolve(text); }
    else { asked = false; for (const w of list) w.reject(new Error("The Markdown didn't load")); }
  }
  const note = el("span", { className: "drop-note drop-sr" });
  note.setAttribute("role", "status");
  function say(text, failed) {
    clearTimeout(noteTimer);
    note.classList.toggle("drop-sr", !failed);
    note.textContent = text;
    noteTimer = setTimeout(() => { note.textContent = ""; }, failed ? 3000 : COPIED_MS);
  }
  // The Copy label morphs as the shared CopyButton's does (its MorphText): the letters two words share stay, the other
  // old letters blur out one after another, the new ones type in with a short blur, and the button's width follows
  // the word, so at rest it fits "Copy" with no room kept for "Copied". Under reduced motion the words crossfade in
  // 150 ms and the width changes at once.
  const EASE_IN = "cubic-bezier(.42,0,1,1)", EASE_OUT = "cubic-bezier(0,0,.58,1)", EASE_WIDTH = "cubic-bezier(.32,.72,0,1)";
  const gap = (step, spread, count) => count > 1 ? Math.min(step, spread / (count - 1)) : step;
  function copyLabel(first) {
    const node = el("span", {});
    node.dataset.slot = "copy-button-label";
    node.setAttribute("aria-hidden", "true");
    let letters = [...first].map((char) => ({ char, node: el("span", {}, char) }));
    node.append(...letters.map((letter) => letter.node));
    let resize = null;
    function set(text) {
      if (text === letters.map((letter) => letter.char).join("")) return;
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      // The width on screen, mid-resize included; a press's scale doesn't count.
      const from = parseFloat(getComputedStyle(node).width);
      const next = [...text];
      let keep = 0;
      if (!reduced) while (keep < letters.length && keep < next.length && letters[keep].char === next[keep]) keep++;
      const gone = letters.slice(keep).map((letter) => ({ letter, left: letter.node.offsetLeft, top: letter.node.offsetTop, opacity: getComputedStyle(letter.node).opacity }));
      const typed = next.slice(keep).map((char) => ({ char, node: el("span", {}, char) }));
      const out = gap(30, 120, gone.length), inn = gap(55, 240, typed.length);
      gone.forEach(({ letter, left, top, opacity }, index) => {
        if (!Number(opacity)) return letter.node.remove();
        Object.assign(letter.node.style, { position: "absolute", left: left + "px", top: top + "px" });
        const fade = letter.node.animate(
          reduced ? [{ opacity }, { opacity: 0 }] : [{ opacity, filter: "blur(0px)" }, { opacity: 0, filter: "blur(6px)" }],
          { duration: reduced ? 150 : 200, delay: reduced ? 0 : index * out, easing: reduced ? EASE_OUT : EASE_IN, fill: "both" },
        );
        fade.onfinish = () => letter.node.remove();
      });
      node.append(...typed.map((letter) => letter.node));
      typed.forEach((letter, index) => letter.node.animate(
        reduced ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, filter: "blur(6px)" }, { opacity: 1, filter: "blur(0px)" }],
        { duration: reduced ? 150 : 240, delay: reduced ? 0 : 30 + index * inn, easing: EASE_OUT, fill: "backwards" },
      ));
      letters = letters.slice(0, keep).concat(typed);
      // The leaving letters are out of the flow now, so this is the new word's width. A longer word pushes the button
      // open as its letters type in; a shorter one closes over the letters as they blur out.
      if (resize) resize.cancel();
      const to = parseFloat(getComputedStyle(node).width);
      resize = reduced || from === to ? null : node.animate([{ width: from + "px" }, { width: to + "px" }], { duration: 280, easing: EASE_WIDTH });
    }
    return { node, set };
  }
  let copyButton = null, copyText = null;
  function showCopied() {
    if (!copyButton) return;
    clearTimeout(copiedTimer);
    const button = copyButton, text = copyText;
    button.setAttribute("data-copied", "");
    text.set("Copied");
    copiedTimer = setTimeout(() => { button.removeAttribute("data-copied"); text.set("Copy"); }, COPIED_MS);
  }
  async function copy() {
    if (!navigator.clipboard) return post({ type: "doc-action", action: "markdown" });
    const button = copyButton;
    // Pending only while the Markdown is still on its way; a write of text the frame has isn't waited on.
    if (button && markdown === null) { button.setAttribute("data-pending", ""); button.setAttribute("aria-busy", "true"); }
    try {
      if (markdown !== null) await navigator.clipboard.writeText(markdown);
      else if (typeof ClipboardItem === "function" && navigator.clipboard.write)
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": markdownText().then((text) => new Blob([text], { type: "text/plain" })) })]);
      else await navigator.clipboard.writeText(await markdownText());
      showCopied();
      say("Markdown copied", false);
      post({ type: "doc-copied", ok: true });
    } catch (error) {
      say("Couldn't copy", true);
      post({ type: "doc-copied", ok: false, error: String((error && error.name) || "Error") + ": " + String((error && error.message) || error).slice(0, 200) });
    } finally {
      if (button) { button.removeAttribute("data-pending"); button.removeAttribute("aria-busy"); }
    }
  }

  // The buttons are built again only when the actions change, so a press is never lost to a rebuild and focus stays.
  const ACTION_ICONS = { markdown: "markdown", download: "download", pdf: "pdf" };
  let shownActions = "", includeRule = null, includeItem = null, downloadText = null;
  function act(id) { if (id === "markdown") copy(); else post({ type: "doc-action", action: id }); }
  function renderActions(list) {
    const key = JSON.stringify(list);
    if (key === shownActions) return;
    shownActions = key;
    actions.replaceChildren();
    clearTimeout(copiedTimer);
    copyButton = copyText = includeRule = includeItem = downloadText = null;
    actions.hidden = !list.length;
    box.classList.toggle("drop-acts", list.length > 0);
    if (!list.length) return;
    const first = list[0];
    const copies = first.id === "markdown";
    const label = copies ? copyLabel("Copy") : null;
    const main = el("button", { type: "button", className: "drop-btn", title: first.label + (first.kbd ? " (" + first.kbd + ")" : "") },
      copies ? el("span", {}, el("span", {}, icon("copy")), el("span", {}, icon("check"))) : icon(ACTION_ICONS[first.id]),
      copies ? label.node : el("span", {}, first.id === "download" ? "Download" : "PDF"));
    main.setAttribute("aria-label", first.label);
    if (copies) {
      copyButton = main;
      copyText = label;
      main.dataset.slot = "copy-button";
      const swap = main.firstChild;
      swap.dataset.slot = "copy-button-icon";
      swap.setAttribute("aria-hidden", "true");
      swap.firstChild.dataset.icon = "copy";
      swap.lastChild.dataset.icon = "check";
      main.addEventListener("pointerenter", intent);
      main.addEventListener("focus", intent);
      // Asked for as soon as the page is idle, so even a click that comes with the pointer (a touch, a keyboard
      // shortcut's menu item) finds the text. The viewer fetches one version's Markdown once, and the frame is that version's.
      (window.requestIdleCallback || setTimeout)(intent);
    }
    main.addEventListener("click", () => act(first.id));
    const split = el("div", { className: "drop-split" }, main);
    actions.append(split, note);
    if (list.length < 2) return;
    const menu = el("div", { className: "drop-pop drop-menu", id: "drop-doc-menu" });
    menu.popover = "auto";
    menu.setAttribute("role", "menu");
    const arrow = el("button", { type: "button", className: "drop-btn drop-arrow" }, icon("chevron"));
    arrow.setAttribute("aria-label", "More ways to save this doc");
    arrow.setAttribute("aria-haspopup", "menu");
    arrow.setAttribute("aria-expanded", "false");
    arrow.popoverTargetElement = menu;
    for (const action of list) {
      const text = document.createTextNode(action.label);
      if (action.id === "download") downloadText = text;
      const item = el("button", { type: "button" }, icon(ACTION_ICONS[action.id]), text);
      item.setAttribute("role", "menuitem");
      if (action.kbd) item.append(el("kbd", {}, action.kbd));
      if (action.id === "markdown") { item.addEventListener("pointerenter", intent); item.addEventListener("focus", intent); }
      item.addEventListener("click", () => { menu.hidePopover(); arrow.focus(); act(action.id); });
      menu.append(item);
    }
    includeRule = el("hr", {});
    includeItem = el("button", { type: "button" }, icon("comments"), "Include comments", el("span", { className: "drop-switch" }));
    includeItem.setAttribute("role", "menuitemcheckbox");
    includeItem.addEventListener("click", () => post({ type: "doc-action", action: "comments" }));
    menu.addEventListener("toggle", (e) => {
      arrow.setAttribute("aria-expanded", String(e.newState === "open"));
      if (e.newState === "open") menu.querySelector("button").focus({ preventScroll: true });
    });
    arrowKeys(menu);
    split.append(arrow);
    actions.append(menu);
  }

  function renderInclude(on, list) {
    if (!includeItem) return;
    if (typeof on !== "boolean") { includeRule.remove(); includeItem.remove(); }
    else {
      if (!includeItem.isConnected) actions.querySelector(".drop-menu").append(includeRule, includeItem);
      includeItem.setAttribute("aria-checked", String(on));
    }
    if (downloadText) downloadText.data = on ? "Download Markdown" : list.find((action) => action.id === "download").label;
  }

  // See more sits at the right of the box's last row, beside the buttons when that row is also the first, and moves
  // with them when the Copy button opens for "Copied".
  function place() {
    const all = rows();
    const last = all[all.length - 1];
    if (!last || more.hidden) return;
    const beside = last === all[0] && !actions.hidden;
    more.style.top = (beside ? actions.offsetTop : last.offsetTop) + "px";
    more.style.right = beside ? actions.offsetWidth + 8 + "px" : "0px";
  }
  const placing = new ResizeObserver(place);
  placing.observe(box);
  placing.observe(actions);

  // The folder's drops, asked for when the pointer or focus reaches the folder, and again after they've changed.
  // The list belongs to one folder: when the doc moves, what was loaded for the old one is dropped, and a late answer
  // for it is ignored.
  let folderAsked = false, folderTrigger = null, folderData = null, folderId = null;
  const askFolder = () => { if (!folderAsked) { folderAsked = true; post({ type: "doc-folder" }); } };
  function renderFolder() {
    const data = folderData;
    folderMenu.replaceChildren();
    if (!data) return folderMenu.append(el("p", {}, "Loading\u2026"));
    if (!data.items.length) folderMenu.append(el("p", {}, "Nothing else is in this folder."));
    for (const item of data.items) {
      const time = el("time", { title: item.tip }, item.at);
      const row = el("button", { type: "button" }, icon(SVGS[item.icon] ? item.icon : "file"), el("span", {}, item.title), time);
      if (item.current) row.setAttribute("aria-current", "page");
      row.addEventListener("click", () => { folderMenu.hidePopover(); if (!item.current) post({ type: "doc-open", id: item.id }); });
      folderMenu.append(row);
    }
    folderMenu.append(el("hr"));
    const open = el("button", { type: "button" }, icon("open"), el("span", {}, "Open folder"));
    open.addEventListener("click", () => { folderMenu.hidePopover(); post({ type: "doc-open", id: data.id }); });
    folderMenu.append(open);
  }
  folderMenu.addEventListener("toggle", (e) => {
    if (folderTrigger) folderTrigger.setAttribute("aria-expanded", String(e.newState === "open"));
    if (e.newState !== "open") return;
    askFolder();
    const focus = folderMenu.querySelector("button[aria-current]") || folderMenu.querySelector("button");
    if (focus) focus.focus({ preventScroll: true });
  });

  // Who: the agent that wrote it, then the person whose account it used, with the rest on hover.
  function whoNode(who) {
    const face = who.image
      ? el("img", { src: who.image, alt: "", referrerPolicy: "no-referrer" })
      : el("span", { className: "drop-initial" }, (who.name.trim()[0] || "?").toUpperCase());
    const node = el("span", { className: "drop-who" });
    if (who.agent) node.append(el("img", { className: "drop-logo", src: who.agent.logo, alt: "" }), el("span", {}, who.agent.label), el("span", { className: "drop-dot" }, "\u00b7"));
    node.append(face, el("span", {}, who.name));
    if (who.tip) node.title = who.tip;
    return node;
  }

  // The drop's label ahead of the box's rows: the project's mark and the ID in its one color, its description on hover.
  let shownLabel = box.querySelector(":scope > drop-doc-label")?.dataset.labelKey || "";
  function renderLabel(label) {
    for (const old of box.querySelectorAll(":scope > drop-doc-label")) old.remove();
    if (!label || typeof label.id !== "string") return;
    const hex = /^#[0-9a-f]{6}$/i.test(label.color) ? label.color : "#737373";
    const node = el("span", { className: "drop-label" });
    for (const [key, value] of Object.entries(labelTones(hex))) node.style.setProperty(key, value);
    const letter = labelLetter(label.name);
    const tile = () => el("span", { className: "drop-tile" }, letter);
    node.append(label.icon ? el("img", { src: label.icon, alt: "", referrerPolicy: "no-referrer" }) : tile(), label.id);
    node.append(el("span", { className: "drop-label-tip", role: "tooltip" }, label.description ? label.name + " \u2014 " + label.description : label.name));
    // Not a div: the front matter's rows are told apart by their place among the divs, which a new one would shift.
    const row = el("drop-doc-label", {}, el("dt", {}, "Label"), el("dd", {}, node));
    row.dataset.labelLetter = letter;
    box.prepend(row);
    place();
  }

  let open = false;
  function renderFacts(list) {
    const wasOpen = open;
    facts.replaceChildren();
    more.replaceChildren();
    folderTrigger = null;
    more.hidden = facts.hidden = !list.length;
    if (!list.length) return;
    const inner = el("div");
    for (const fact of list) {
      const dd = el("dd");
      if (fact.who && typeof fact.who.name === "string") dd.append(whoNode(fact.who));
      else if (typeof fact.folder === "string") {
        if (fact.folder !== folderId) {
          folderId = fact.folder; folderData = null; folderAsked = false; renderFolder();
          if (folderMenu.matches(":popover-open")) askFolder();
        }
        folderTrigger = el("button", { type: "button", className: "drop-folder" }, el("span", {}, fact.value), icon("chevron"));
        folderTrigger.setAttribute("aria-haspopup", "true");
        folderTrigger.setAttribute("aria-expanded", "false");
        folderTrigger.popoverTargetElement = folderMenu;
        folderTrigger.addEventListener("pointerenter", askFolder);
        folderTrigger.addEventListener("focus", askFolder);
        dd.append(folderTrigger);
      } else dd.append(fact.value);
      if (fact.detail) dd.append(el("span", { className: "drop-fact-detail" }, "\u00b7 " + fact.detail));
      for (const part of Array.isArray(fact.parts) ? fact.parts : []) {
        if (!SVGS[part.icon]) continue;
        const pair = el("span", { className: "drop-fact-part", title: part.tip }, icon(part.icon), String(part.n));
        pair.setAttribute("aria-label", part.tip);
        dd.append(pair);
      }
      // The space after the icon, as the box's own labels get from comark's markup.
      const row = el("div", {}, el("dt", {}, " " + fact.label), dd);
      if (MASKS[fact.icon]) row.style.setProperty("--cfm-icon", MASKS[fact.icon]);
      inner.append(row);
    }
    facts.append(inner);
    if (!folderTrigger && folderMenu.matches(":popover-open")) folderMenu.hidePopover();
    const moreWord = el("span", {}, "more");
    const lessWord = el("span", {}, "less");
    const button = el("button", { type: "button", className: "drop-more" }, el("span", {}, "See ", el("span", { className: "drop-more-word" }, moreWord, lessWord)), icon("chevron"));
    button.setAttribute("aria-controls", "drop-doc-facts");
    const set = (value) => {
      open = value;
      box.classList.toggle("drop-open", open);
      button.setAttribute("aria-expanded", String(open));
      moreWord.ariaHidden = String(open);
      lessWord.ariaHidden = String(!open);
      facts.inert = !open;
    };
    button.addEventListener("click", () => set(!open));
    more.append(button);
    set(wasOpen);
    place();
  }

  box.addEventListener("drop:reveal-anchor", (event) => {
    if (!box.classList.contains("drop-inbox") || !(event.target instanceof Element)) return;
    const row = event.target.closest('[data-key="links"], [data-key="updated"]');
    if (row?.parentElement !== box) return;
    box.classList.add("drop-revealed");
    row.classList.add("drop-target");
    row.querySelector('.drop-links-toggle[aria-expanded="false"]')?.click();
    linksLayout();
  });

  // A long Links row: its first LINKS_SHOWN chips, the doc's own ahead of related drops, then "N more", which opens the
  // rest. The row grows to its new height and the chips it reveals fade in; it stays open when the related drops change.
  let linksOpen = false;
  const linksMotion = [];
  const stopLinksMotion = () => { for (const animation of linksMotion.splice(0)) animation.cancel(); };
  const linksLayout = () => box.dispatchEvent(new Event("drop-links-layout", { bubbles: true }));
  const ease = "cubic-bezier(.23,1,.32,1)";
  function foldLinks() {
    stopLinksMotion();
    box.querySelectorAll(".drop-links-toggle").forEach((node) => node.remove());
    const dd = box.querySelector(':scope > div[data-key="links"] > dd');
    if (!dd) return linksLayout();
    const chips = Array.from(dd.querySelectorAll("a.cp"));
    const extra = chips.length > LINKS_ALL ? chips.slice(LINKS_SHOWN) : [];
    for (const a of chips) a.classList.remove("drop-folded");
    if (!extra.length) return linksLayout();
    const toggle = el("button", { type: "button", className: "drop-links-toggle" }, icon("chevron"));
    const show = () => {
      for (const a of extra) a.classList.toggle("drop-folded", !linksOpen);
      toggle.dataset.label = linksOpen ? "Show less" : extra.length + " more";
      toggle.setAttribute("aria-expanded", String(linksOpen));
      toggle.setAttribute("aria-label", linksOpen ? "Show fewer links" : "Show " + extra.length + " more links");
      linksLayout();
    };
    toggle.addEventListener("click", () => {
      const from = dd.offsetHeight;
      stopLinksMotion();
      linksOpen = !linksOpen;
      show();
      place();
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const to = dd.offsetHeight;
      if (from !== to) linksMotion.push(dd.animate([{ height: from + "px", overflow: "clip" }, { height: to + "px", overflow: "clip" }], { duration: 240, easing: ease }));
      if (linksOpen) extra.forEach((chip, i) => linksMotion.push(chip.animate([{ opacity: 0, transform: "translateY(-2px)" }, { opacity: 1, transform: "none" }], { duration: 180, delay: Math.min(i, 8) * 15, easing: ease, fill: "backwards" })));
    });
    extra[0].before(toggle);
    show();
  }

  // Related drops open in the viewer; with a modifier key, in a new tab as any link.
  function renderRelated(related) {
    box.querySelectorAll("[data-drop-added]").forEach((node) => node.remove());
    const tags = [];
    for (const drop of related) {
      const a = chip(drop.href, drop.title, drop.icon);
      a.addEventListener("click", (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        post({ type: "doc-open", id: drop.id });
      });
      tags.push(a);
    }
    if (!tags.length) return foldLinks();
    let dd = box.querySelector(':scope > div[data-key="links"] > dd');
    // One link the box showed becomes several.
    if (dd && /^\s*Link\s*$/.test(dd.previousElementSibling.textContent)) dd.previousElementSibling.textContent = " Links";
    if (!dd) {
      dd = el("dd");
      const row = el("div", {}, el("dt", {}, " Related"), dd);
      row.dataset.key = "links";
      row.dataset.kind = "tags";
      row.dataset.dropAdded = "";
      box.insertBefore(row, actions);
    }
    dd.append(...tags);
    foldLinks();
    place();
  }

  let shownRelated = "", shownFacts = "";
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || !m.__drop || e.source !== parent) return;
    if (m.type === "doc-markdown") return gotMarkdown(m.text);
    // A copy the viewer made, by its shortcut or its menu.
    if (m.type === "doc-copied") return showCopied();
    if (m.type === "doc-folder-items") {
      if (m.folder && m.folder.id !== folderId) return;
      folderData = m.folder && Array.isArray(m.folder.items) ? m.folder : null;
      if (!folderData) folderAsked = false;
      return renderFolder();
    }
    if (m.type !== "doc-header") return;
    box.classList.toggle("drop-inbox", !!m.inbox);
    const list = Array.isArray(m.actions) ? m.actions.filter((a) => ACTION_ICONS[a.id]) : [];
    renderActions(list);
    renderInclude(m.includeComments, list);
    const related = JSON.stringify(m.related);
    if (related !== shownRelated) {
      shownRelated = related;
      renderRelated(Array.isArray(m.related) ? m.related : []);
    }
    const labelKey = JSON.stringify(m.label || null);
    if (labelKey !== shownLabel) {
      shownLabel = labelKey;
      renderLabel(m.label || null);
    }
    const factsKey = JSON.stringify(m.facts);
    if (factsKey !== shownFacts) {
      shownFacts = factsKey;
      renderFacts(Array.isArray(m.facts) ? m.facts : []);
    }
  });
  renderFolder();
  foldLinks();
})()`
