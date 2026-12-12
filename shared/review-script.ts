import PAGE_PILL from "vite-hub/page/pill.js?raw"
import DROP_MARK from "./drop-mark.svg?raw"
import { ELEMENT_NAMING, INK, KEY_SCROLL, PALETTE_KEY } from "./plan-runtime"
import { MEASURE, MEASURE_CSS, measureColors } from "./measure"
import { COMMENT_ICON_PATHS } from "./comment-icon"
import { REPLY_FACES, replyFacesCss } from "./reply-faces"
import { MARK_COLORS, MARK_TIPS } from "./utils/marker"
import { REVIEW_HOST_VERSION } from "./review-host"
import { CAPTURE, DESCRIBE_PINNED } from "./viewport-capture"
import { PRESENCE_CURSOR_STYLE, PRESENCE_CURSORS } from "./presence-cursors"
import { HAS_LINK } from "./links"

const STYLE =
  `
:host { all: initial; --mark: oklch(0.62 0.18 255); --bg: #fff; --fg: #0a0a0a; --muted: #737373; --border: #e5e5e5; --primary: #171717; --primary-fg: #fafafa; --ring: #a3a3a3; --error: #dc2626; --soft: color-mix(in oklab, var(--fg) 6%, var(--bg)); }
@media (prefers-color-scheme: dark) { :host { --bg: #171717; --fg: #fafafa; --muted: #a3a3a3; --border: rgb(255 255 255 / .12); --primary: #e5e5e5; --primary-fg: #171717; --ring: #737373; --error: #f87171; } }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.ui { font: 14px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg); -webkit-font-smoothing: antialiased; }
.btn { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--fg); font: inherit; font-weight: 500; cursor: pointer; }
.btn:hover, .icon:hover { background: var(--soft); }
.btn:focus-visible, .icon:focus-visible, textarea:focus-visible, .pin:focus-visible, .row-item:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.btn.primary { border-color: var(--primary); background: var(--primary); color: var(--primary-fg); }
.btn.primary:hover { opacity: .9; }
.btn:disabled, .icon:disabled { opacity: .6; cursor: default; }
.btn svg, .icon svg, .seg svg { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 18; stroke-linecap: round; stroke-linejoin: round; }
.btn.ghost { border-color: transparent; padding: 0 8px; }
.btn.on { background: var(--soft); }
.icon { display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted); cursor: pointer; }
.icon:hover { color: var(--fg); }
.count { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--soft); font: 500 11px/18px ui-monospace, SFMono-Regular, Menlo, monospace; text-align: center; }
.draw { position: fixed; inset: 0; cursor: crosshair; touch-action: none; background: rgb(0 0 0 / .04); }
.gauge { position: fixed; inset: 0; cursor: default; touch-action: none; }
.hint { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); padding: 6px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); box-shadow: 0 4px 16px rgb(0 0 0 / .12); white-space: nowrap; }
.box { position: fixed; border: 2px solid var(--mark); border-radius: 4px; background: color-mix(in oklab, var(--mark) 16%, transparent); pointer-events: none; }
.mark { position: fixed; border: 1.5px dashed var(--mark); border-radius: 4px; pointer-events: none; }
.card { position: fixed; display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: 12px; background: var(--bg); box-shadow: 0 8px 28px rgb(0 0 0 / .16); overflow: hidden; }
/* As Drop's cards: the corner nearest the pin is the tight one. The new-comment bubble is its own frame, an edge drawn
   as a ring, with the field inside it edgeless. */
.pop { width: 288px; max-height: calc(100dvh - 16px); overflow-y: auto; border: 0; border-radius: 6px 18px 18px 18px; box-shadow: 0 0 0 1px var(--border), 0 2px 4px rgb(0 0 0 / .06), 0 10px 24px -6px rgb(0 0 0 / .18); }
.pop.above { border-radius: 18px 18px 18px 6px; }
.pop:has(textarea:focus-visible) { box-shadow: 0 0 0 1px var(--ring), 0 2px 4px rgb(0 0 0 / .06), 0 10px 24px -6px rgb(0 0 0 / .18); }
.pop .field { border: 0; background: none; }
.thread { width: 340px; max-height: min(480px, calc(100vh - 32px)); border-radius: 6px 16px 16px 16px; }
.thread.left { border-radius: 16px 6px 16px 16px; }
.list { width: 360px; max-height: min(520px, calc(100vh - 96px)); }
.head { display: flex; align-items: center; gap: 4px; height: 40px; flex: none; padding: 0 6px 0 12px; border-bottom: 1px solid var(--border); }
.head .title { margin-right: auto; font: 500 12px/1 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .02em; }
.head label { display: flex; align-items: center; gap: 4px; color: var(--muted); font-size: 12px; white-space: nowrap; cursor: pointer; }
.head a { color: var(--muted); font-size: 12px; text-decoration: none; padding: 0 6px; white-space: nowrap; }
.head a:hover { color: var(--fg); }
.items { flex: 1; min-height: 0; overflow-y: auto; }
.item { padding: 10px 12px; border-bottom: 1px solid var(--border); }
.item:last-child { border-bottom: 0; }
.meta { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.meta b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meta time { color: var(--muted); font-size: 12px; white-space: nowrap; }
.text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.where { margin: 0 0 6px; color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.avatar { display: inline-grid; place-items: center; width: 22px; height: 22px; flex: none; overflow: hidden; border-radius: 11px; background: var(--primary); color: var(--primary-fg); font: 600 10px/1 ui-sans-serif, system-ui, sans-serif; }
.avatar img { width: 100%; height: 100%; object-fit: cover; }
.shots { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.shots a { display: block; border: 1px solid var(--border); border-radius: 6px; overflow: hidden; background: var(--soft); cursor: zoom-in; }
.shots img { display: block; max-width: 144px; max-height: 108px; }
.shots .wide img { max-width: 100%; max-height: 180px; }
.compose { flex: none; padding: 8px; border-top: 1px solid var(--border); }
.pop .compose { padding: 0; border: 0; }
/* One rounded row, as Drop's comment box: images, the note, and a round send button. */
.field { display: flex; align-items: flex-end; gap: 2px; padding: 3px; border: 1px solid var(--border); border-radius: 18px; background: var(--bg); }
.field:focus-within { border-color: var(--ring); }
.field textarea:focus-visible { outline: none; }
@media (forced-colors: active) {
  .field textarea:focus-visible { outline: 2px solid Highlight; outline-offset: -2px; }
}
.field .icon { flex: none; width: 28px; height: 28px; border-radius: 14px; }
textarea { display: block; flex: 1; min-width: 0; height: 28px; max-height: 160px; resize: none; padding: 5px 4px; border: 0; background: none; color: var(--fg); font: inherit; line-height: 18px; outline: none; }
textarea[readonly] { cursor: progress; opacity: .7; }
.send { display: inline-grid; place-items: center; flex: none; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 14px; background: var(--primary); color: var(--primary-fg); cursor: pointer; }
.send:hover { opacity: .9; }
.send:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.send:disabled { opacity: .6; cursor: progress; }
.send svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 24; stroke-linecap: round; stroke-linejoin: round; }
.field:has(textarea:placeholder-shown) .send:not(:disabled) { background: var(--soft); color: var(--muted); }
.files { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
.files:empty { display: none; }
.file { position: relative; width: 52px; height: 52px; border: 1px solid var(--border); border-radius: 6px; overflow: hidden; background: var(--soft); }
.file img { width: 100%; height: 100%; object-fit: cover; }
.file .view { display: block; width: 100%; height: 100%; padding: 0; border: 0; background: none; cursor: zoom-in; }
.file .view:focus-visible { outline: 2px solid var(--ring); outline-offset: -2px; }
.zoom { position: fixed; inset: 0; width: auto; height: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: none; color: var(--fg); overflow: hidden; cursor: zoom-out; }
.zoom[open] { display: grid; grid-template-rows: auto minmax(0, 1fr); }
.zoom::backdrop { background: none; }
.zoom-bg { position: absolute; inset: 0; background: color-mix(in srgb, var(--bg) 96%, transparent); }
.zoom-head { position: relative; display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 0 8px 0 16px; font: 500 13px/1.4 ui-sans-serif, system-ui, sans-serif; }
.zoom-head span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zoom-stage { position: relative; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; min-height: 0; padding: 0 24px 24px; }
.zoom-stage img { display: block; max-width: 100%; max-height: 100%; border-radius: 6px; object-fit: contain; }
.file .remove { position: absolute; top: 2px; right: 2px; display: grid; place-items: center; width: 18px; height: 18px; padding: 0; border: 0; border-radius: 9px; background: rgb(0 0 0 / .6); color: #fff; cursor: pointer; }
.file svg { width: 10px; height: 10px; fill: none; stroke: currentColor; stroke-width: 28; stroke-linecap: round; }
.target { display: block; width: fit-content; max-width: 100%; margin: 0 0 8px; padding: 2px 8px; overflow: hidden; border-radius: 10px; background: var(--soft); color: var(--muted); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.actions { width: 180px; padding: 4px; border-radius: 10px; }
.actions button { display: flex; align-items: center; gap: 8px; width: 100%; height: 30px; padding: 0 8px; border: 0; border-radius: 6px; background: none; color: var(--fg); font: inherit; text-align: left; cursor: pointer; }
.actions button:is(:hover, :focus-visible) { background: var(--soft); outline: none; }
@media (forced-colors: active) { .actions button:focus-visible { outline: 2px solid Highlight; outline-offset: -2px; } }
.actions svg { width: 15px; height: 15px; flex: none; fill: none; stroke: var(--muted); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.capture-note { margin: 0 0 8px; color: var(--muted); font-size: 12px; }
.head select { min-width: 0; max-width: 160px; margin-right: auto; text-overflow: ellipsis; height: 26px; padding: 0 4px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--fg); font: inherit; font-size: 12px; }
.head:has(select:not([hidden])) .title { display: none; }
.msg { margin: 6px 0 0; color: var(--error); font-size: 13px; }
.empty { padding: 16px 12px; color: var(--muted); }
.row-item { display: flex; gap: 10px; width: 100%; padding: 10px 12px; border: 0; border-bottom: 1px solid var(--border); background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.row-item:hover { background: var(--soft); }
.row-item > span:last-child { min-width: 0; flex: 1; }
.row-item .text { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.row-item.done { opacity: .6; }
.away { color: var(--muted); font-size: 12px; }
.pins { position: fixed; inset: 0; pointer-events: none; }
.pin { position: fixed; left: 0; top: 0; display: grid; place-items: center; width: 28px; height: 28px; margin: -28px 0 0 0; padding: 0; overflow: hidden; border: 0; border-radius: 14px 14px 14px 3px; background: var(--primary); color: var(--primary-fg); font: 600 11px/1 ui-sans-serif, system-ui, sans-serif; cursor: pointer; pointer-events: auto; box-shadow: 0 1px 4px rgb(0 0 0 / .3), 0 0 0 2px var(--bg); transition: scale 120ms; transform-origin: bottom left; }
.pin:has(.drop-dots, .drop-unread) { overflow: visible; }
.pin > img { border-radius: inherit; }
.pin img { width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
.pin:hover, .pin.open { scale: 1.12; }
.pin.done { opacity: .6; filter: grayscale(1); }
.pin.replied { display: inline-flex; align-items: center; width: var(--pin-width); padding: 0 5px 0 4px; overflow: visible; }
.pin.many { background: var(--primary); color: var(--primary-fg); font-size: 12px; }
.head .away-toggle[hidden] { display: none; }
.pin.sending { opacity: .7; cursor: progress; }
.toast { position: fixed; display: flex; gap: 8px; max-width: 360px; padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); box-shadow: 0 4px 16px rgb(0 0 0 / .12); }
.toast a { color: var(--fg); font-weight: 500; }
.icon[aria-pressed=true] { background: var(--soft); color: var(--fg); }
.dot { display: block; border-radius: 50%; }
.swatch { width: 14px; height: 14px; box-shadow: inset 0 0 0 1px rgb(255 255 255 / .2); }
/* The toolbar's segments, in the pill: its buttons, a separator across the flow, and Done as the one filled button. */
.seg .sep { width: 1px; height: 16px; margin: 0 3px; flex: none; background: var(--vitehub-pill-line); }
drop-review-pill:is([edge=left], [edge=right]) .seg .sep { width: 16px; height: 1px; margin: 3px 0; }
/* The comments track, as in Drop's viewer: Comments with its open count and what's new, the eye, and Copy prompt while
   a comment waits for an answer. */
.track { display: flex; align-items: center; gap: 2px; border-radius: 8px; background: rgb(255 255 255 / 7%); }
drop-review-pill:is([edge=left], [edge=right]) .track { flex-direction: column; }
.track .count, .track .fresh { padding: 0 4px; border-radius: 4px; background: var(--vitehub-pill-hover); font: 500 10px/17px ui-sans-serif, system-ui, sans-serif; font-variant-numeric: tabular-nums; }
.track .fresh { background: var(--vitehub-pill-on); color: var(--vitehub-pill-on-text); }
.track :is(.count, .fresh)[hidden] { display: none; }
.track .eye { padding: 0; aspect-ratio: 1; justify-content: center; }
@media (max-width: 380px) {
  drop-review-pill:is([edge=top], [edge=bottom]) .track .caption { display: none; }
  drop-review-pill:is([edge=top], [edge=bottom]) .track [data-act=prompt] { justify-content: center; }
}
.seg .go { background: var(--vitehub-pill-on); color: var(--vitehub-pill-on-text); }
.seg .go:disabled { opacity: .5; cursor: default; }
/* Its menu, in the pill's dark glass, opens beside the pill like the cards. */
.links { position: fixed; width: min(320px, calc(100vw - 16px)); max-height: min(420px, calc(100dvh - 96px)); overflow-y: auto; overscroll-behavior: contain; padding: 4px; border: 1px solid rgb(255 255 255 / .12); border-radius: 12px; background: rgb(17 17 17 / .96); box-shadow: 0 8px 24px rgb(0 0 0 / .25); color-scheme: dark; color: #d4d4d4; font: 500 13px/18px ui-sans-serif, system-ui, sans-serif; }
.links p { margin: 0; padding: 6px 8px 4px; color: #a3a3a3; font-size: 12px; }
.links p[role=status] { padding: 6px 8px; color: #d4d4d4; font-size: 13px; }
.links ul { margin: 0; padding: 0; list-style: none; }
.links a { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 6px 8px; border-radius: 8px; color: #d4d4d4; font-weight: 400; text-decoration: none; outline: none; }
@media (hover: hover) { .links a:hover { background: rgb(255 255 255 / .08); color: #fafafa; } }
.links a:focus-visible { background: rgb(255 255 255 / .08); box-shadow: inset 0 0 0 2px #fafafa; }
@media (any-pointer: coarse) { .links a { min-height: 44px; } }
.links .name { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.links svg { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 18; stroke-linecap: round; stroke-linejoin: round; color: #a3a3a3; }
.paint { position: fixed; inset: 0; cursor: crosshair; touch-action: none; }
.inked, .ink { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; overflow: visible; pointer-events: none; }
.ink path { fill: none; stroke-linecap: round; stroke-linejoin: round; }
.ink .mk { stroke-opacity: .4; stroke-linecap: butt; }
/* Who else is on the review now (the people button): their faces, ringed in their cursor's color. */
.seg .people { display: flex; align-items: center; gap: 2px; }
.seg .people [data-act=people] { gap: 0; padding: 0 6px; }
.people .face { position: relative; display: grid; place-items: center; width: 20px; height: 20px; margin-left: 2px; overflow: visible; border-radius: 50%; background: var(--vitehub-pill-hover); color: inherit; font: 600 9px/1 ui-sans-serif, system-ui, sans-serif; box-shadow: 0 0 0 1.5px var(--face, transparent); transition: opacity 200ms ease, filter 200ms ease; }
.seg .people button.face { width: 20px; height: 20px; padding: 0; }
.people .face:first-child { margin-left: 0; }
.people .face.agent { box-shadow: none; }
.people .face img { border-radius: 50%; width: 100%; height: 100%; object-fit: cover; }
.people .more { margin-left: 4px; font: 500 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace; }
/* Not a mode the pill has on: pressed only says the cursors show, which the faces' rings already say. */
.seg .people [data-act=people][aria-pressed] { background: none; color: inherit; }
.seg .people [data-act=people]:hover { background: var(--vitehub-pill-hover); }
.people[data-cursors-hidden] .face:not(.agent) { box-shadow: 0 0 0 1.5px var(--vitehub-pill-line); }
@media (prefers-reduced-motion: reduce) { .people .face { transition: none; } }
.folder:has(~ .bar[hidden]) { display: none !important; }
.folder .spot { padding: 0 6px; min-width: 5ch; color: var(--vitehub-pill-strong); font-variant-numeric: tabular-nums; }
.folder .spot .of { margin-left: 3px; color: var(--vitehub-pill-muted); }
.folder .spot[aria-expanded=true] { background: var(--vitehub-pill-hover); color: var(--vitehub-pill-strong); box-shadow: inset 0 0 0 1px var(--vitehub-pill-line); }
.folder .step { min-width: 24px; padding: 0; }
.folder .step:disabled { opacity: .35; cursor: default; }
.folder .approve { padding: 0; background: var(--vitehub-pill-on); color: var(--vitehub-pill-on-text); }
.folder .approve[aria-pressed=true] { background: #16a34a; color: #fff; }
.folder .approve:disabled { cursor: default; }
@media (hover: hover) {
  .folder .approve:not(:disabled):hover { background: #e5e5e5; color: #0a0a0a; }
  .folder .approve[aria-pressed=true]:not(:disabled):hover { background: #15803d; color: #fff; }
}
.folder .approve svg { stroke-width: 26; }
.links .num { min-width: 2ch; color: #a3a3a3; font: 500 11px/18px ui-monospace, SFMono-Regular, Menlo, monospace; text-align: right; font-variant-numeric: tabular-nums; }
.links a[aria-current=page] { background: rgb(255 255 255 / .08); color: #fafafa; }
.links svg.ok { color: #22c55e; stroke-width: 26; }
.links .new { background: var(--primary); color: var(--primary-fg); }
.links .new { min-width: 16px; height: 16px; margin-left: auto; padding: 0 4px; border-radius: 8px; font: 500 11px/16px ui-monospace, SFMono-Regular, Menlo, monospace; text-align: center; }
` +
  PRESENCE_CURSOR_STYLE +
  replyFacesCss(".pin", 20, "var(--primary)", 9)

const svg = (path: string) => `<svg viewBox="0 0 256 256" aria-hidden="true">${path}</svg>`
const ICONS = {
  comment: svg(COMMENT_ICON_PATHS),
  eye: svg(
    `<path d="M24 128s40-72 104-72 104 72 104 72-40 72-104 72S24 128 24 128z"/><circle cx="128" cy="128" r="28"/>`,
  ),
  cursor: svg(`<path d="M56 32l144 104-64 8-32 56z"/>`),
  image: svg(
    `<rect x="36" y="52" width="184" height="152" rx="16"/><circle cx="96" cy="108" r="16"/><path d="M36 172l52-52 48 48 32-32 52 52"/>`,
  ),
  check: svg(`<path d="M52 136l44 44 108-108"/>`),
  reopen: svg(`<path d="M88 152 40 104l48-48"/><path d="M40 104h112a64 64 0 0 1 0 128h-40"/>`),
  close: svg(`<path d="M68 68l120 120M188 68 68 188"/>`),
  marker: svg(`<path d="M164 44l48 48-96 96-56 8 8-56z"/><path d="M140 68l48 48"/><path d="M40 220h88"/>`),
  pen: svg(`<path d="M180 36l40 40L92 204l-52 12 12-52z"/>`),
  arrow: svg(`<path d="M60 196 192 64"/><path d="M96 64h96v96"/>`),
  text: svg(`<path d="M56 72V56h144v16"/><path d="M128 56v144"/><path d="M100 200h56"/>`),
  prompt: svg(
    `<path d="M96 40h64v40H96z"/><path d="M160 60h24a16 16 0 0 1 16 16v132a16 16 0 0 1-16 16H72a16 16 0 0 1-16-16V76a16 16 0 0 1 16-16h24"/><path d="M96 136h64M96 176h40"/>`,
  ),
  down: svg(`<path d="M128 40v176M56 144l72 72 72-72"/>`),
  up: svg(`<path d="M128 216V40M56 112l72-72 72 72"/>`),
  plus: svg(`<path d="M40 128h176M128 40v176"/>`),
  more: svg(`<circle cx="60" cy="128" r="6"/><circle cx="128" cy="128" r="6"/><circle cx="196" cy="128" r="6"/>`),
}
const COMPOSE = (label: string, placeholder: string, send: string, cancel = false) =>
  `<div class="compose"><div class="files"></div><div class="field">` +
  `<button class="icon" type="button" data-act="attach" title="Add images (or paste them)" aria-label="Add images">${ICONS.plus}</button>` +
  `<textarea rows="1" aria-label="${label}" maxlength="4000" placeholder="${placeholder}"></textarea>` +
  `<button class="send" type="submit" aria-label="${send}" aria-keyshortcuts="Enter">${ICONS.up}</button>` +
  (cancel
    ? `<button class="icon" type="button" data-act="cancel" title="Cancel comment (Esc)" aria-label="Cancel comment">${ICONS.close}</button>`
    : "") +
  `</div><p class="msg" role="alert" hidden></p><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden></div>`

const SEPARATOR = `<span class="sep" aria-hidden="true"></span>`
const TOOLS =
  `<div class="seg tools" slot="highlight" role="group" aria-label="Highlight" hidden>` +
  Object.entries(MARK_TIPS)
    .map(([id, tip]) => {
      // SAFETY: id is an own key of the local MARK_TIPS literal, and ICONS defines an icon for every tip.
      return `<button class="icon" type="button" data-tip="${id}" aria-keyshortcuts="${tip.key}" aria-label="${tip.label}" title="${tip.label} (${tip.key})">${ICONS[id as keyof typeof MARK_TIPS]}</button>`
    })
    .join("") +
  SEPARATOR +
  [0, 1, 2, 3]
    .map((index) => `<button class="icon" type="button" data-size="${index}"><span class="dot"></span></button>`)
    .join("") +
  SEPARATOR +
  Object.keys(MARK_COLORS)
    .map((name) => {
      const label = `${name[0]!.toUpperCase()}${name.slice(1)} ink`
      return `<button class="icon" type="button" data-color="${name}" aria-label="${label}" title="${label}"><span class="dot swatch"></span></button>`
    })
    .join("") +
  SEPARATOR +
  `<button class="icon" type="button" data-act="undo" aria-keyshortcuts="Meta+Z Control+Z" aria-label="Undo" title="Undo" disabled>${ICONS.reopen}</button>` +
  `<button type="button" data-act="cancel">Cancel</button><button class="go" type="button" data-act="done" aria-keyshortcuts="Enter" disabled>Done</button></div>`

const FOLDER =
  `<div class="seg folder" slot="folder" role="group" aria-label="Folder" hidden>` +
  `<button type="button" class="spot" data-act="items" aria-haspopup="true" aria-expanded="false" aria-controls="folder-items" aria-keyshortcuts="["></button>` +
  `<button type="button" class="step" data-act="next" aria-keyshortcuts="J" aria-label="Next" title="Next (J)">${ICONS.down}</button>` +
  `<button type="button" class="step" data-act="prev" aria-keyshortcuts="K" aria-label="Previous" title="Previous (K)">${ICONS.up}</button>` +
  SEPARATOR +
  `<button type="button" class="approve" data-act="approve" aria-keyshortcuts="A" aria-pressed="false" hidden>${ICONS.check}</button>` +
  `<span class="sep approve-sep" aria-hidden="true" hidden></span></div>`

const MARKUP = `<div class="ui">
<div class="pins"></div>
<div class="gauge" hidden></div>
<div class="mark" hidden></div>
<div class="inked" hidden><svg class="ink"></svg></div>
${FOLDER}
<div class="seg bar" slot="review"><div class="track" role="group" aria-label="Comments"><button type="button" data-act="comment" aria-label="Comments" title="Comment on the page">${ICONS.comment}<span class="caption">Comments</span><span class="count" hidden></span><span class="fresh" hidden></span></button><button type="button" class="eye" data-act="pins" hidden aria-pressed="false" title="Hide comments" aria-label="Hide comments">${ICONS.eye}</button><button type="button" data-act="prompt" aria-label="Copy prompt" hidden title="Copy a prompt for your agent to answer the open comments">${ICONS.prompt}<span class="caption">Copy prompt</span></button></div><div class="people" role="group" aria-label="People here" hidden><button type="button" data-act="people" aria-pressed="true"></button></div><span class="more"></span></div>
<div class="draw" hidden><div class="hint">Click a spot or drag over an area. Esc cancels.</div></div>
<div class="box" hidden></div>
<div class="paint" hidden><div class="hint">Draw on what should change. Shift draws straight, Enter when done, Esc cancels.</div></div>
${TOOLS}
<form class="card pop" hidden><p class="target" hidden></p>${COMPOSE("Comment", "Comment, ↵ to send", "Send", true)}</form>
<div class="card thread" role="dialog" hidden><div class="head"><span class="title"></span><button class="icon" type="button" data-act="thread-more" aria-label="More actions" title="More actions" aria-haspopup="menu" aria-controls="thread-actions" aria-expanded="false">${ICONS.more}</button><button class="icon" type="button" data-act="resolve"></button><button class="icon" type="button" data-act="close" aria-label="Close">${ICONS.close}</button></div><div class="items"></div><form class="reply">${COMPOSE("Reply", "Reply", "Reply")}</form></div>
<div class="card list" role="dialog" aria-label="Comments on this page" hidden><div class="head"><span class="title">Comments</span><select data-act="target" aria-label="Where comments go" hidden></select><label class="away-toggle" hidden><input type="checkbox" data-act="outdated"><span></span></label><label><input type="checkbox" data-act="resolved">Resolved</label><a target="_blank" rel="noopener">Open in Drop</a><button class="icon" type="button" data-act="close" aria-label="Close">${ICONS.close}</button></div><div class="items"></div></div>
<div class="card actions" id="thread-actions" role="menu" aria-label="More actions" hidden><button type="button" role="menuitem" data-act="copy-link"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>Copy link</button><button type="button" role="menuitem" data-act="open-drop"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>Open in Drop</button></div>
<nav class="links" id="folder-items" aria-label="Items in this folder" hidden></nav>
<div class="toast" role="status" hidden></div>
<dialog class="zoom" aria-label="Image"><div class="zoom-bg"></div><div class="zoom-head"><span></span><button class="icon" type="button" aria-label="Close image">${ICONS.close}</button></div><div class="zoom-stage"><img alt=""></div></dialog>
</div>`

const GAUGE_STYLE =
  `:host { --measure-card: 240px; ${measureColors(false)} }
@media (prefers-color-scheme: dark) { :host { ${measureColors(true)} } }
` + MEASURE_CSS

const PAGE_HEADER = String.raw`// A bookmarklet adds this script with a plain script element, where currentScript works too.
  const script = document.currentScript || Array.from(document.scripts).find((s) => /\/review\.js(?:[?#]|$)/.test(s.src));
  if (!script || window.__dropReview || document.querySelector("drop-review")) return;
  window.__dropReview = true;
  const drop = new URL(script.src).origin;
  const stored = "drop-review:" + drop;
  let session = null, targetId = "";
  try {
    const saved = JSON.parse(sessionStorage.getItem(stored) || "null");
    if (saved && saved.token && saved.expiresAt > Date.now()) session = saved;
  } catch (e) {}
  const startDock = { edge: script.dataset.edge || "bottom", at: Number(script.dataset.at || 50) }, startCollapsed = script.hasAttribute("data-collapsed");
  const trustedOnly = false;`

const PAGE_TRANSPORT = String.raw`// Every request to Drop: the token, never cookies.
  const fromDrop = (path, init) => fetch(drop + path, Object.assign({ credentials: "omit", signal }, init, { headers: Object.assign({ authorization: "Bearer " + (session && session.token) }, (init && init.headers) || {}) }));
  const hostList = (page, fresh) => fromDrop(api + (fresh ? "/refresh" : "") + "?page=" + encodeURIComponent(page), fresh ? { method: "POST" } : undefined);
  const hostCall = (path, method, json) => fromDrop(path, json === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(json) });
  function hostUpload(path, data, files) {
    const form = new FormData();
    form.append("data", JSON.stringify(data));
    files.forEach((file) => form.append(file.field, file.blob, file.name));
    return fromDrop(path, { method: "POST", body: form });
  }
  const hostPresence = () => fromDrop("/api/review/presence", { method: "POST" });
  const presenceClient = () => import(drop + "/review-presence.js?v=3");
  function store(value) {
    try { value ? sessionStorage.setItem(stored, JSON.stringify(value)) : sessionStorage.removeItem(stored); } catch (e) {}
  }
  const resume = async () => session;
  const targets = () => [];
  const targetName = () => (session && session.title) || "";

  // Drop's popup runs on Drop's origin, with Drop's session, and posts the token to this origin only.
  function connect() {
    return new Promise((resolve, reject) => {
      const url = drop + "/review/connect?origin=" + encodeURIComponent(location.origin);
      const popup = window.open(url, "drop-review", "popup,width=480,height=640");
      if (!popup) return reject(new Error("Allow pop-ups from this page to sign in to Drop."));
      let settled = false;
      const done = (error, value) => {
        if (settled) return;
        settled = true;
        removeEventListener("message", onMessage);
        clearInterval(timer);
        error ? reject(error) : resolve(value);
      };
      const onMessage = (e) => {
        if (e.origin !== drop || e.source !== popup || !e.data || e.data.__dropReview !== true) return;
        if (typeof e.data.token !== "string") return done(new Error(String(e.data.error || "Drop didn't connect.")));
        save({ token: e.data.token, expiresAt: Number(e.data.expiresAt) || 0, name: String(e.data.name || ""), title: String(e.data.title || "") });
        done(null, e.data.token);
      };
      addEventListener("message", onMessage);
      // Closing the popup without connecting cancels quietly. The wait lets a token posted just before closing arrive.
      const timer = setInterval(() => { if (popup.closed) setTimeout(() => done(new Error("")), 300); }, 500);
    });
  }

  // Drop opens the review from the token, for people it's shared with. The page never learns the review's link.
  const reviewUrl = () => drop + "/review/open#" + encodeURIComponent((session && session.token) || "");
  const linkReview = (a) => { a.href = reviewUrl(); };
  const openReview = () => { window.open(reviewUrl(), "_blank", "noopener"); };
  // Copy link and Copy prompt go through Drop the same way: a small Drop window copies there and closes. Each request
  // gets a fresh document: an earlier window may still be waiting for a manual copy of another review.
  function dropWindow(query, blocked) {
    const url = drop + "/review/open?" + query + "#" + encodeURIComponent((session && session.token) || "");
    if (!window.open(url, "_blank", "popup,width=420,height=360")) say(blocked);
  }
  const copyReviewLink = () => dropWindow("copy", "Allow pop-ups from this page to copy the review's link.");
  const copyPrompt = () => dropWindow("prompt", "Allow pop-ups from this page to copy the prompt.");`

const PAGE_CAPTURE = String.raw`${CAPTURE}
  // Loaded when someone presses Comment, so the box's screenshot can start the moment it's drawn.
  const warmCapture = () => { loadScreenshot().catch(() => { screenshotModule = null; }); };`

const EXTENSION_HEADER = String.raw`// The extension's content script sets the host before it runs this (review-host.ts). A pill already on the page,
  // the page's own or this one, keeps it: the content script asks it to yield first.
  const bridge = globalThis.__dropReviewHost;
  if (!bridge || bridge.version !== ${REVIEW_HOST_VERSION} || window.__dropReview || document.querySelector("drop-review")) return;
  window.__dropReview = true;
  let drop = new URL(bridge.drop).origin;
  const targets = () => (Array.isArray(bridge.targets) ? bridge.targets : []);
  let session = null, targetId = bridge.target || (targets()[0] && targets()[0].id) || "";
  // Shown by itself the hand starts folded; a press on the toolbar button opens the tools.
  const startDock = { edge: "bottom", at: 50 }, startCollapsed = bridge.collapsed === true;
  const trustedOnly = true;`

const EXTENSION_TRANSPORT = String.raw`// One message to the extension's background for the current target. Nothing goes once the toolbar is gone.
  async function hostSend(type, fields) {
    if (signal.aborted) throw new Error("");
    const answer = await bridge.send(Object.assign({ v: ${REVIEW_HOST_VERSION}, type, target: targetId }, fields));
    if (signal.aborted) throw new Error("");
    return answer;
  }
  const bytesOf = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  // Firefox hands a content script page-made Blobs whose bytes it may not slice ("Permission denied to access property
  // constructor"), so the bytes go as the data URL's text.
  const base64Of = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => { const url = String(reader.result); resolve(url.slice(url.indexOf(",") + 1)); };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  // The background's answer, as the Response a fetch would give.
  async function answered(pending) {
    const answer = await pending;
    if (!answer || !(answer.status >= 200 && answer.status <= 599)) throw new Error("Couldn't reach Drop.");
    const empty = answer.status === 204 || answer.status === 205 || answer.status === 304;
    const body = empty ? null : typeof answer.base64 === "string" ? bytesOf(answer.base64) : answer.text || "";
    return new Response(body, { status: answer.status, headers: answer.type ? { "content-type": answer.type } : {} });
  }
  const hostList = (page, fresh) => answered(hostSend("list", fresh ? { page, refresh: true } : { page }));
  const hostCall = (path, method, json) => answered(hostSend("call", json === undefined ? { path, method } : { path, method, json }));
  async function hostUpload(path, data, files) {
    const sent = await Promise.all(files.map(async (file) => ({ field: file.field, name: file.name, type: file.blob.type, base64: await base64Of(file.blob) })));
    return answered(hostSend("upload", { path, data, files: sent }));
  }
  const hostPresence = () => answered(hostSend("presence", {}));
  // The extension bundles the Realtime client; without it there are no faces or cursors.
  async function presenceClient() {
    if (!bridge.realtime) throw new Error("No Realtime client");
    return bridge.realtime;
  }
  // The background keeps the token. A session that ended is forgotten there too.
  function store(value) {
    if (!value) hostSend("session", { clear: true }).catch(() => {});
  }
  // chosen: the person picked this target, so the extension remembers it for the site.
  let resumes = 0;
  async function resume(chosen) {
    const read = ++resumes;
    try {
      const found = await hostSend("session", chosen ? { chosen: true } : {});
      if (read === resumes && found && found.expiresAt > Date.now()) session = found;
    } catch (e) {}
    return session;
  }
  async function connect(changeDestination) {
    const found = await hostSend("connect", { origin: location.origin, ...(changeDestination ? { changeDestination: true } : {}) });
    if (!found) throw new Error("Drop didn't connect.");
    if (found.destination) {
      const next = found.destination;
      drop = bridge.drop = next.drop;
      bridge.targets = next.targets;
      targetId = next.target || next.targets[0].id;
      resumes++; reads++;
      if (!found.session) {
        save(null);
        paintTarget();
        throw new Error("Your Drop connection changed. Press Send again to send to " + next.drop + " · " + targetName() + ".");
      }
      paintTarget();
      save(found.session);
      return;
    }
    save(found);
  }
  const targetName = () => {
    const found = targets().find((target) => target.id === targetId);
    return found ? found.name + " · " + found.access : "";
  };
  // Drop's windows open from the background, which holds the review's link.
  const openInDrop = (what) => hostSend("open", { what }).then((answer) => {
    if (!answer.opened) { save(null); say("Your review session ended. Connect again to comment."); }
  }).catch((error) => { if (error.message) say(error.message); });
  const linkReview = (a) => {
    a.href = drop + "/";
    a.onclick = (e) => { e.preventDefault(); void openInDrop("review"); };
  };
  const openReview = () => openInDrop("review");
  const copyReviewLink = () => openInDrop("copy-link");
  // Copy prompt copies in the press. A Drop that doesn't give the extension the prompt yet, or a clipboard that says
  // no, gets Drop's window instead.
  async function copyPrompt() {
    const target = targetId, origin = drop;
    const current = () => !signal.aborted && targetId === target && drop === origin;
    try {
      const response = await hostCall("/api/review/prompt", "GET");
      if (response.ok) {
        const { prompt } = await response.json();
        if (!current()) return;
        if (!prompt) return say("No comment is waiting for an answer.");
        await navigator.clipboard.writeText(prompt);
        if (current()) say("Prompt copied.");
        return;
      }
    } catch (e) {}
    if (current()) void openInDrop("copy-prompt");
  }`

const EXTENSION_CAPTURE = String.raw`${DESCRIBE_PINNED}
  const MAX_BYTES = 4 * 1024 * 1024;
  const painted = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  const warmCapture = () => {};
  // The background takes the visible tab while the toolbar hides, and the shot is cut to the viewport and scaled here
  // as a page's is: at most two pixels per CSS pixel as WebP, or one as JPEG when that's too big.
  let hiding = 0, shownOpacity = "";
  async function captureViewport(skip, stale) {
    const width = innerWidth, height = innerHeight;
    if (!hiding++) shownOpacity = skip.style.opacity;
    skip.style.setProperty("opacity", "0", "important");
    let taken;
    try {
      await painted();
      await painted();
      taken = (await hostSend("capture", {})).dataUrl;
    } finally {
      if (!--hiding) skip.style.setProperty("opacity", shownOpacity);
    }
    if (stale && stale()) return null;
    const type = (/^data:([^;,]+)/.exec(taken) || [])[1] || "image/png";
    const image = await createImageBitmap(new Blob([bytesOf(taken.slice(taken.indexOf(",") + 1))], { type }));
    const encode = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    const draw = (scale) => {
      const canvas = document.createElement("canvas"), k = image.width / width;
      canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
      canvas.getContext("2d").drawImage(image, 0, 0, image.width, Math.min(image.height, height * k), 0, 0, canvas.width, canvas.height);
      return canvas;
    };
    let canvas = draw(Math.min(window.devicePixelRatio || 1, 2));
    try {
      let shot = await encode(canvas, "image/webp", 0.85);
      if (!shot || shot.size > MAX_BYTES) {
        canvas.width = canvas.height = 0;
        canvas = draw(1);
        shot = await encode(canvas, "image/jpeg", 0.75);
      }
      return shot && shot.size <= MAX_BYTES ? shot : null;
    } finally {
      canvas.width = canvas.height = 0;
      image.close();
    }
  }`

const EXTENSION_UNFOLD = String.raw`// The toolbar button on a folded hand opens it, as a press on the hand does.
  bridge.unfold = () => {
    if (!pill.hasAttribute("collapsed")) return false;
    pill.shadowRoot.querySelector("button.mark").click();
    return true;
  };`

const SIGN_IN_FIRST = String.raw`try { await ensureToken(); }
    catch (error) { if (error.message) say(error.message); return; }`

export function reviewScript({ host }: { host: "page" | "extension" }) {
  const page = host === "page"
  const signInFirst = page ? SIGN_IN_FIRST : ""
  return String.raw`(() => {
  ${page ? PAGE_HEADER : EXTENSION_HEADER}
  // The toolbar's listeners, timers and requests stop with this signal, when the toolbar comes off the page (below).
  const life = new AbortController(), signal = life.signal;
  const addEventListener = (type, listener, options) =>
    window.addEventListener(type, listener, Object.assign(typeof options === "object" ? {} : { capture: Boolean(options) }, options, { signal }));
  const every = (run, ms) => { const id = setInterval(run, ms); signal.addEventListener("abort", () => clearInterval(id)); };
  const api = "/api/review/comments";
  const MAX_IMAGES = 4, MAX_IMAGE_BYTES = 4 * 1024 * 1024;

  ${page ? PAGE_TRANSPORT : EXTENSION_TRANSPORT}

  ${ELEMENT_NAMING}

  ${PRESENCE_CURSORS}

  ${PAGE_PILL}

  const host = document.createElement("drop-review");
  host.style.cssText = "all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  // The segments' buttons look like the pill's own, from the same styles.
  root.innerHTML = "<style>" + ${JSON.stringify(STYLE)} + ".seg{" + ViteHubPagePill.viteHubPillButtonStyles + "}</style>" + ${JSON.stringify(MARKUP)};
  const $ = (selector, from) => (from || root).querySelector(selector);
  const bar = $(".bar"), draw = $(".draw"), box = $(".box"), pop = $(".pop"), toast = $(".toast"), mark = $(".mark");
  const pinLayer = $(".pins"), thread = $(".thread"), list = $(".list"), listItems = $(".items", list);
  const commentButton = $("[data-act=comment]", bar), pinsButton = $("[data-act=pins]", bar), count = $(".count", bar), freshChip = $(".fresh", bar);
  const peopleGroup = $(".people", bar), peopleButton = $("[data-act=people]", peopleGroup);
  const showResolved = $("[data-act=resolved]", list), showOutdated = $("[data-act=outdated]", list), awayToggle = $(".away-toggle", list);
  const tools = $(".tools"), paint = $(".paint"), inked = $(".inked"), ink = $(".ink", inked);
  const gauge = $(".gauge");

  const folderSeg = $(".folder"), folderList = $("#folder-items"), spot = $("[data-act=items]", folderSeg);
  const nextButton = $("[data-act=next]", folderSeg), prevButton = $("[data-act=prev]", folderSeg);
  const approveButton = $("[data-act=approve]", folderSeg), approveSep = $(".approve-sep", folderSeg);

  // The comment list and the notes open beside the pill, on its edge, at the end of the edge it is nearer to.
  function dockCards(place) {
    const side = place.edge === "left" || place.edge === "right";
    const off = (place.collapsed ? 2 : 16) + place.thickness + 8 + "px";
    for (const card of [list, folderList, toast]) {
      const style = card.style;
      style.left = style.right = style.top = style.bottom = style.translate = "";
      style[place.edge] = off;
      const start = side ? "top" : "left", end = side ? "bottom" : "right";
      if (place.at === 50) { style[start] = "50%"; style.translate = side ? "0 -50%" : "-50% 0"; }
      else style[place.at < 50 ? start : end] = "16px";
    }
  }
  // The pill sits in this shadow root with the rest of the toolbar, so the page reaches none of it, screenshots leave
  // it out, and a press on it stays here. The tag's place is where it starts until the reviewer moves it.
  const dropMark = new DOMParser().parseFromString(${JSON.stringify(DROP_MARK.replace(/<title>[^<]*<\/title>|<metadata>[^<]*<\/metadata>/g, ""))}, "image/svg+xml").documentElement;
  dropMark.setAttribute("aria-hidden", "true");
  const pill = ViteHubPagePill.mountViteHubPagePill({
    name: "drop-review-pill",
    label: "Drop review tools",
    mark: document.importNode(dropMark, true),
    slots: ["folder", "review", "highlight"],
    storage: { collapsed: ${JSON.stringify(page ? "drop-review-collapsed" : "drop-review-extension-collapsed")}, dock: "drop-review-dock" },
    initial: {
      dock: ViteHubPagePill.readViteHubPageDock(startDock),
      collapsed: startCollapsed,
    },
    onPlace: dockCards,
    parent: $(".ui"),
    signal,
  });
  pill.append(folderSeg, bar, tools);
  ${page ? "" : EXTENSION_UNFOLD}
  let area = null, start = null, busy = false, toastTimer = 0;
  // The comment on its way to Drop. Its pin shows at once while the composer waits hidden, so a failed send can open
  // it again with the note.
  let sending = null, sendingBox = false;
  let threads = [], waitingAll = 0, unseen = null, openN = null, hoverN = null, listOnly = null, pinsShown = true, here = "", counted = "";
  let strokes = [], forgetStroke = () => {}, still = null, inkAt = { x: 0, y: 0 };
  const pinFor = new Map(), elementFor = new Map(), imageUrls = new Map(), shownImages = new Set();
  // The tools past the comments are in the More menu, as in Drop's viewer. Its icons are Lucide's, in a 24 box.
  // The list shows once the page has threads, and with more than one place to send to it stays reachable for its switch.
  const listShown = () => threads.length > 0 || targets().length > 1;
  const moreBar = $(".more", bar);
  const menu = ViteHubPagePill.mountViteHubPageAccount({
    bar: moreBar,
    pill,
    items: () => [
      [
        { id: "mark", label: "Marker", icon: "m9 11-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4", press: () => void markFromMenu() },
        { id: "measure", label: "Measure", icon: "M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0ZM14.5 12.5l2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2", keys: "S", checked: !gauge.hidden, press: () => measure(gauge.hidden) },
        ...(threads.length ? [{ id: "pins", label: "Hide pins", icon: "M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49M14.084 14.158a3 3 0 0 1-4.242-4.242M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143M2 2l20 20", checked: !pinsShown, press: () => pinsButton.click() }] : []),
      ],
      listShown() ? [{ id: "comments", label: "All comments", icon: "M3 12h.01M3 18h.01M3 6h.01M8 12h13M8 18h13M8 6h13", press: toggleList }] : [],
      threads.length ? [
        { id: "copy", label: "Copy link", icon: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71", press: copyReviewLink },
        { id: "open", label: "Open in Drop", icon: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6", press: openReview },
      ] : [],
    ],
    signal,
  });
  const moreMenu = $("[popover]", moreBar.shadowRoot), moreButton = $("button", moreBar.shadowRoot);
  moreMenu.popover = "manual";
  const moreOpen = () => moreMenu.matches(":popover-open");
  for (const type of ["click", "auxclick"]) {
    document.addEventListener(type, (event) => {
      if (!moreOpen()) return;
      const path = event.composedPath();
      if (!path.includes(host) && !path.includes(moreBar)) moreMenu.hidePopover();
    }, { capture: true, signal });
    root.addEventListener(type, (event) => {
      if (moreOpen() && !event.composedPath().includes(moreBar)) moreMenu.hidePopover();
    }, { capture: true, signal });
  }

  function save(value) {
    session = value || null;
    store(session);
    if (!session) { threads = []; waitingAll = 0; forgetFolder(); leavePresence(); render(); }
  }

  function say(text, link) {
    toast.textContent = text;
    if (link) {
      const a = document.createElement("a");
      a.target = "_blank"; a.rel = "noopener"; a.textContent = "Open in Drop";
      linkReview(a);
      toast.appendChild(a);
    }
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 5000);
  }

  const authorName = () => (session && session.name) || "";

  // Every answer from Drop: a 401 means the session ended.
  async function checked(pending) {
    const current = session, target = targetId;
    const response = await pending;
    if (response.status === 401) {
      if (session === current && targetId === target) save(null);
      throw new Error("Your review session ended. Connect again to comment.");
    }
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).message || "Drop didn't take that.");
    return response;
  }
  const imageFile = (file) => ({ field: "image", blob: file, name: file.name || "image" });

  // Where comments go: the review this session is for, or in the extension, the target picked in the list.
  const targetChip = $(".target", pop), targetSwitch = $("[data-act=target]", list), promptButton = $("[data-act=prompt]", bar);
  function paintTarget() {
    const name = targetName();
    targetChip.textContent = name;
    targetChip.title = name ? "Your comment goes to " + name : "";
    const all = targets(), picked = all.find((target) => target.id === targetId);
    // Only a shared review is worth naming above the box: private notes are where comments go by default.
    targetChip.hidden = !name || all.length < 2 || !picked || picked.id === "notes";
    targetSwitch.hidden = all.length < 2;
    if (targetSwitch.hidden) return;
    targetSwitch.replaceChildren(...all.map((target) => {
      const option = document.createElement("option");
      option.value = target.id;
      option.textContent = target.name + " · " + target.access;
      return option;
    }));
    targetSwitch.value = targetId;
  }
  // Another target has its own session, threads and people. A comment on its way finishes first.
  async function switchTarget(id) {
    if (id === targetId) return;
    if (busy || sending) { targetSwitch.value = targetId; return say("Sending your comment…"); }
    targetId = id;
    session = null; reads++;
    closeThread(); forgetFolder(); leavePresence();
    elementFor.clear(); hoverN = listOnly = null;
    threads = []; waitingAll = 0; render();
    await resume(true);
    if (targetId !== id) return;
    if (session) await refresh();
    paintTarget();
  }
  targetSwitch.addEventListener("change", () => void switchTarget(targetSwitch.value));

  // ---- Threads on the page ----

  const pageKey = () => location.pathname + location.search;

  // Each read takes a number, and only the latest one may draw: a read that started before a sent comment was saved
  // would erase its pin.
  let reads = 0;
  let listedPage = "", listedSession = null;
  let primaryComments = false;
  async function refresh() {
    if (!session) return;
    const active = session;
    here = pageKey();
    const read = ++reads;
    try {
      const response = await checked(hostList(here, primaryComments));
      const answer = await response.json();
      if (read !== reads || session !== active || here !== pageKey()) return;
      listedPage = here;
      listedSession = session;
      threads = Array.isArray(answer.threads) ? answer.threads : [];
      waitingAll = Number(answer.waiting) || 0;
      unseen = answer.unseen && answer.unseen.count > 0 ? answer.unseen : null;
      // The pending pin belongs to the page it was sent from.
      if (sending && sending.page === here && !threads.some((item) => item.requestId === sending.requestId)) threads.unshift(sending);
      if (presence) onPresence();
      render();
      const opened = threads.find((item) => item.n === openN);
      if (opened && unreadReply(opened)) markSeen(opened);
      void joinPresence();
      void loadFolder();
    } catch (e) {}
  }

  const visible = () => threads.filter((item) => (item !== sending || item.page === pageKey()) && (!item.resolved || showResolved.checked));
  // Outdated: left on an element the page no longer has, or has with other words. It gets no pin, since any place for
  // it would be a guess on top of the page, and the list shows it only when asked, with the screenshot it came with.
  const away = (item) => Boolean(item.element) && !elementOf(item);

  // An agent's logo comes as a path on Drop.
  function imageOf(person) {
    const url = person.image ? URL.parse(person.image, person.agent ? drop : undefined) : null;
    return url?.protocol === "https:" ? url.href : null;
  }
  function avatar(person, into) {
    const fallback = document.createTextNode(initials(person.name));
    into.replaceChildren(fallback);
    const src = imageOf(person);
    if (!src) return into;
    const img = document.createElement("img");
    img.alt = ""; img.referrerPolicy = "no-referrer";
    img.onload = () => fallback.replaceWith(img);
    img.src = src;
    return into;
  }
  // A pin shows its author's picture, like the thread does, on their initials in a colour of their own: those show
  // while it loads, and stay when there's no picture or it fails.
  ${REPLY_FACES}
  // Once someone besides the author has answered, the pin shows who, as a stack of their faces: three, or two and the
  // count of the rest, like the people button. An agent answering through the author's account counts, as itself.
  const participantKey = (person) => person.participant || person.name;
  const busyThreads = new Map();
  const unreadReply = (item) => item.replies.some((reply) => unseen?.messages?.includes(reply.id));
  function repliers(item) {
    const seen = new Set([participantKey(item.author)]), people = [];
    for (const { author } of item.replies) {
      const key = participantKey(author);
      if (!seen.has(key)) { seen.add(key); people.push({ ...author, name: author.agent || author.name }); }
    }
    const busy = busyThreads.get(item.n);
    if (busy) {
      const known = people.find((person) => person.name === busy.name);
      if (known) known.label = busy.label;
      else people.unshift(busy);
    }
    return people;
  }
  function stackWidth(count) {
    const chips = count > 3 ? 2 : count;
    return 9 + 20 + (chips - 1) * 17 + (count > 3 ? 4 + 8 * (1 + String(count - 2).length) : 0);
  }
  function stack(pin, people) {
    pin.textContent = "";
    pin.style.background = pin.style.color = "";
    faceStack(pin, people, people.length, (person) => {
      const chip = avatar(person, el("span", "chip"));
      if (person.label) chip.dataset.busy = "";
      chip.style.background = faceTint(person.name);
      return chip;
    }, (n) => el("span", "more", "+" + n));
  }
  function face(pin, person) {
    const fallback = document.createTextNode(initials(person.name));
    pin.replaceChildren(fallback);
    pin.style.background = faceTint(person.name);
    pin.style.color = "#fff";
    const src = imageOf(person);
    if (!src) return;
    const img = document.createElement("img");
    img.alt = ""; img.referrerPolicy = "no-referrer";
    img.onload = () => { if (fallback.parentNode === pin) fallback.replaceWith(img); };
    img.src = src;
  }
  // "now", "5m ago", "3h ago", "yesterday", "2d ago" for a week, then the date, in English like the rest of Drop.
  const relative = new Intl.RelativeTimeFormat("en", { style: "narrow", numeric: "auto" });
  function ago(at) {
    const s = Math.max(0, (Date.now() - at) / 1000);
    if (s < 60) return relative.format(0, "second");
    if (s < 3600) return relative.format(-Math.floor(s / 60), "minute");
    if (s < 86400) return relative.format(-Math.floor(s / 3600), "hour");
    if (s < 604800) return relative.format(-Math.floor(s / 86400), "day");
    return new Date(at).toLocaleDateString();
  }
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // The element a thread was left on, found again by its CSS path, as long as it still has the tag and the words the
  // comment was left on; otherwise the one element with those words. A path counts children by position, so once the
  // page changes it can name another element, and the pin went there: into the middle of a table, onto a button. Null
  // when the page has no such element. A found element stays the thread's while it's on the page with the same words.
  // Changes to its text or alt label invalidate it without discarding anchors elsewhere on a busy page. One that isn't there
  // is looked for again once the page has changed, at most every MISS_MS: on a large page each lookup costs up to half
  // a millisecond, and a page that re-renders every frame paid it for every thread on every frame (drop#163).
  const MISS_MS = 500;
  let changedAt = 0;
  function elementOf(item) {
    if (!item.element) return null;
    const known = elementFor.get(item.n), now = performance.now();
    if (known && known.el && known.el.isConnected) return known.el;
    if (known && !known.el && (known.at > changedAt || now - known.at < MISS_MS)) return null;
    const label = item.element.label || "";
    let found = null;
    try { found = document.querySelector(item.element.selector); } catch (e) {}
    if (found && !isSame(found, label)) found = null;
    if (!found) found = byWords(label);
    elementFor.set(item.n, { el: found, at: now });
    return found;
  }
  // A label is the tag, then the first words in quotes (labelOf). Without words, the tag has to match.
  const tagOf = (label) => label.split(" ", 1)[0];
  const wordsOf = (label) => { const m = /^\S+ "([\s\S]*)"$/.exec(label); return m ? m[1].replace(/…$/, "") : ""; };
  function isSame(el, label) {
    if (!label) return true;
    return wordsOf(label) ? labelOf(el) === label : el.tagName.toLowerCase() === tagOf(label);
  }
  // The one element of the label's tag with its words, or null when none or several have them.
  function byWords(label) {
    const words = wordsOf(label);
    if (!words) return null;
    const all = document.getElementsByTagName(tagOf(label)), first = words.split(" ", 1)[0];
    if (all.length > 5000) return null;
    let found = null;
    for (const el of all) {
      if (!(el.textContent || el.getAttribute("alt") || "").includes(first) || labelOf(el) !== label) continue;
      if (found) return null;
      found = el;
    }
    return found;
  }
  // A pin on a control would cover it, so it sits outside the control's top right corner, pointing at it.
  const CONTROL = "a[href], button, input, select, textarea, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=combobox]";
  function pointOf(item) {
    const target = elementOf(item);
    if (!target) return null;
    const r = target.getBoundingClientRect();
    if (r.width < 1 && r.height < 1) return null;
    const control = target.closest(CONTROL);
    const c = control && control.getBoundingClientRect();
    if (c && c.width <= 480 && c.height <= 120) return { x: c.right - 4, y: Math.floor(c.top) - 2, rect: c };
    const spot = item.spot || { x: 0, y: 0 };
    return { x: r.left + (spot.x / 1000) * r.width, y: r.top + (spot.y / 1000) * r.height, rect: r };
  }

  function render() {
    const shown = session ? visible() : [];
    pinsButton.hidden = !threads.length;
    // Copy prompt shows while a thread anywhere on the site waits for an answer, as Drop's prompt counts them, not only
    // this page's: an agent's reply ends the wait.
    promptButton.hidden = !waitingAll && !threads.some((item) => item.waiting);
    if (!listShown()) list.hidden = true;
    menu.update();
    for (const [n, pin] of pinFor) if (!shown.some((item) => item.n === n && item.element)) { pin.remove(); pinFor.delete(n); }
    for (const item of shown) {
      if (!item.element) continue;
      let pin = pinFor.get(item.n);
      if (!pin) {
        pin = el("button", "pin");
        pin.type = "button";
        pin.addEventListener("click", (e) => {
          e.stopPropagation();
          if (pin.dataset.many) openList(pin.dataset.many.split(",").map(Number));
          else openThread(item.n);
        });
        // Pointing at a pin outlines the element it belongs to.
        pin.addEventListener("pointerenter", () => { hoverN = item.n; layout(); });
        pin.addEventListener("pointerleave", () => { if (hoverN === item.n) { hoverN = null; layout(); } });
        pinLayer.appendChild(pin);
        pinFor.set(item.n, pin);
      }
      pin.classList.toggle("done", item.resolved);
      pin.dataset.title = (item === sending ? "Sending: " : "#" + item.n + " " + item.author.name + ": ") + item.body.slice(0, 80);
      pin.dataset.label = item === sending ? "Sending your comment" : "Comment #" + item.n + " by " + item.author.name;
    }
    if (!list.hidden) renderList();
    if (openN !== null) {
      const item = threads.find((t) => t.n === openN);
      if (item) renderThread(item); else closeThread();
    }
    layout();
  }

  // The count on the toolbar is of the open threads that are still on the page; outdated ones wait behind the list's toggle.
  function paintCount() {
    const outdated = threads.filter((item) => !item.resolved && away(item)).length;
    const open = threads.filter((item) => !item.resolved).length - outdated;
    const news = unseen ? unseen.count : 0;
    const key = open + "/" + outdated + "/" + news;
    if (key === counted) return;
    counted = key;
    count.textContent = String(open);
    count.hidden = !open;
    freshChip.textContent = news + " new";
    freshChip.hidden = !news;
    commentButton.title = "Comment on the page" + (open ? ". " + open + " open comment" + (open === 1 ? "" : "s") + " on this page" : "") +
      (outdated ? ", " + outdated + " outdated" : "") + (news ? ", " + news + " new on this review since you last looked, latest from " + unseen.by : "");
    commentButton.setAttribute("aria-label", ["Comments", open ? open + " open" : "", news ? news + " new since you last looked" : ""].filter(Boolean).join(", "));
    awayToggle.hidden = !outdated;
    $("span", awayToggle).textContent = outdated + " outdated";
    if (!list.hidden) renderList();
  }

  let frame = 0;
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; layout(); }); };
  // Pins closer than this to each other become one pin with their count, so none hides another or what's under it.
  const NEAR = 24;
  function layout() {
    // Every element is measured before any pin moves: a move between two measurements made the browser recompute
    // styles once per pin, on every frame the page changed.
    const placed = [];
    for (const item of threads) if (item !== sending && pinFor.has(item.n)) placed.push([item, pointOf(item)]);
    if (sending && pinFor.has(sending.n)) placed.push([sending, pointOf(sending)]);
    const focusN = openN !== null ? openN : hoverN;
    const item = focusN !== null && threads.find((t) => t.n === focusN);
    const focused = item && placed.find(([shown]) => shown === item);
    const at = focused ? focused[1] : item && pointOf(item);
    pinLayer.hidden = !pinsShown || !draw.hidden || !paint.hidden || !gauge.hidden;
    if (!inked.hidden) inked.style.translate = inkAt.x - scrollX + "px " + (inkAt.y - scrollY) + "px";
    const groups = [];
    for (const [shown, at] of placed) {
      const inView = at && at.x >= -4 && at.y >= 0 && at.x <= innerWidth + 4 && at.y <= innerHeight + 28;
      if (!inView) { pinFor.get(shown.n).hidden = true; continue; }
      const answered = repliers(shown), width = answered.length ? stackWidth(answered.length) : 28;
      const near = groups.find((group) => {
        const dx = at.x - group.at.x, dy = Math.abs(group.at.y - at.y);
        return (Math.abs(dx) < NEAR && dy < NEAR) ||
          ((group.width > 28 || width > 28) && dy < 33 && Math.abs(dx) < (dx < 0 ? width : group.width) * 1.12 + 1);
      });
      if (near) { near.items.push(shown); near.width = 28; }
      else groups.push({ at, items: [shown], answered, width });
    }
    for (const { at, items, answered: single, width } of groups) {
      const [first, ...rest] = items;
      const pin = pinFor.get(first.n), many = rest.length ? items.map((shown) => shown.n).join(",") : "";
      pin.hidden = false;
      const pending = items.includes(sending);
      pin.classList.toggle("sending", pending);
      pin.disabled = pending;
      // The translate property, not transform: it applies after the open pin's scale, so the pin grows in place.
      pin.style.translate = Math.round(at.x) + "px " + Math.round(at.y) + "px";
      pin.classList.toggle("open", items.some((shown) => shown.n === openN));
      for (const shown of rest) pinFor.get(shown.n).hidden = true;
      const answered = many ? [] : single;
      const activity = items.map((item) => busyThreads.get(item.n)).find(Boolean);
      const unread = items.some(unreadReply);
      const content = JSON.stringify([many, activity, unread, first.author.name, first.author.image, answered.map((person) => [participantKey(person), person.name, person.image])]);
      pin.title = activity ? activity.name + " \u00b7 " + activity.label + "\u2026" : many ? items.length + " comments here" : pin.dataset.title;
      if (pin.dataset.content === content) continue;
      pin.dataset.content = content;
      pin.dataset.many = many;
      pin.classList.toggle("many", Boolean(many));
      pin.classList.toggle("replied", answered.length > 0);
      if (many) {
        pin.textContent = String(items.length);
        pin.style.background = pin.style.color = "";
      } else {
        if (answered.length) pin.style.setProperty("--pin-width", width + "px");
        if (answered.length) stack(pin, answered); else face(pin, first.author);
      }
      activityBadge(pin, activity, unread);
      const replies = answered.filter((person) => person !== activity);
      pin.setAttribute("aria-label", many ? pin.title : pin.dataset.label + (unread ? ", unread reply" : "") + (activity ? ", " + pin.title : "") + (replies.length ? ", answered by " + replies.map((person) => person.name).join(", ") : ""));
    }
    mark.hidden = !at;
    if (at) place(mark, { left: at.rect.left - 3, top: at.rect.top - 3, width: at.rect.width + 6, height: at.rect.height + 6 });
    if (openN !== null && item && !thread.hidden) placeThread(at);
    paintCount();
  }

  // A picture in a comment, or one waiting in a comment box, grows over the page from where it sits, as pictures in a
  // drop do (comark-zoom), and shrinks back there when it closes.
  const zoom = $(".zoom"), zoomImage = $(".zoom img"), zoomParts = [$(".zoom-bg"), $(".zoom-head")];
  const zoomEase = "cubic-bezier(.22, 1, .36, 1)";
  let zoomedFrom = null, unzooming = false;
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  // The box the whole picture fills when it covers the thumbnail, so a cropped thumbnail grows without stretching.
  function cover(box, width, height) {
    const scale = Math.max(box.width / width, box.height / height);
    return { left: box.left + (box.width - width * scale) / 2, top: box.top + (box.height - height * scale) / 2, width: width * scale, height: height * scale };
  }
  function travel(from, to) {
    return { transformOrigin: "0 0", transform: "translate(" + (from.left - to.left) + "px, " + (from.top - to.top) + "px) scale(" + from.width / to.width + ", " + from.height / to.height + ")" };
  }
  function zoomIn(thumb, name) {
    if (zoom.open) return;
    zoomedFrom = thumb;
    $("span", zoom).textContent = name || "Image";
    zoom.setAttribute("aria-label", name || "Image");
    zoomImage.alt = name || "Image";
    zoomImage.src = thumb.currentSrc || thumb.src;
    zoom.showModal();
    if (calm()) return;
    zoomImage.style.opacity = "0";
    zoomImage.decode().catch(() => {}).then(() => {
      zoomImage.style.opacity = "";
      const to = zoomImage.getBoundingClientRect(), from = thumb.getBoundingClientRect();
      if (!zoom.open || !to.width || !from.width) return;
      zoomImage.animate([travel(cover(from, to.width, to.height), to), { transformOrigin: "0 0", transform: "none" }], { duration: 260, easing: zoomEase });
      for (const part of zoomParts) part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
    });
  }
  async function zoomOut() {
    if (!zoom.open || unzooming) return;
    unzooming = true;
    const to = zoomImage.getBoundingClientRect(), from = zoomedFrom?.isConnected ? zoomedFrom.getBoundingClientRect() : null;
    if (!calm() && from?.width && to.width) {
      const back = zoomImage.animate([{ transformOrigin: "0 0", transform: "none" }, travel(cover(from, to.width, to.height), to)], { duration: 200, easing: zoomEase, fill: "forwards" });
      for (const part of zoomParts) part.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-in", fill: "forwards" });
      await back.finished.catch(() => {});
    }
    zoom.close();
    for (const running of zoom.getAnimations({ subtree: true })) running.cancel();
    zoomImage.removeAttribute("src");
    zoomedFrom = null;
    unzooming = false;
  }
  zoom.addEventListener("click", () => void zoomOut(), { signal });
  zoom.addEventListener("cancel", (e) => { e.preventDefault(); void zoomOut(); }, { signal });

  // Pictures come with the token from /api/review/images, since the page can't send Drop's cookies to /f/.
  function image(id, name, wide) {
    const a = el("a", wide ? "wide" : "");
    a.target = "_blank"; a.rel = "noopener"; a.title = name || "Image";
    const img = el("img"); img.alt = name || "Image";
    a.appendChild(img);
    shownImages.add(id);
    const known = imageUrls.get(id);
    const show = (url) => { img.src = url; a.href = url; };
    a.addEventListener("click", (e) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !img.src) return;
      e.preventDefault();
      zoomIn(img, name);
    });
    if (known) known.then(show, () => {});
    else {
      const loading = checked(hostCall("/api/review/images/" + encodeURIComponent(id), "GET")).then((r) => r.blob()).then((b) => URL.createObjectURL(b));
      loading.catch(() => imageUrls.delete(id));
      imageUrls.set(id, loading);
      loading.then(show, () => { a.textContent = name || "Image"; });
    }
    return a;
  }
  function images(files, into, wide) {
    if (!files.length) return;
    const row = el("div", "shots");
    files.forEach((file) => row.appendChild(image(file.id, file.filename, wide)));
    into.appendChild(row);
  }

  function entry(person, at, body, files) {
    const item = el("div", "item");
    const meta = el("div", "meta");
    meta.appendChild(avatar(person, el("span", "avatar")));
    meta.appendChild(el("b", "", person.name));
    meta.appendChild(el("time", "", ago(at)));
    item.appendChild(meta);
    item.appendChild(el("p", "text", body));
    images(files, item);
    return item;
  }

  function openThread(n) {
    const item = threads.find((t) => t.n === n);
    // While a comment is on its way, its composer keeps the note in case the send fails, so nothing else opens.
    if (!item || sending) return;
    cancel();
    list.hidden = true;
    openN = n;
    thread.hidden = false;
    renderThread(item);
    if (unseen?.messages?.includes(item.messageId) || unreadReply(item)) markSeen(item);
    layout();
    $("textarea", thread).focus({ preventScroll: true });
  }
  // The open thread's pictures stay loaded while it re-renders; the others' object URLs are let go.
  function keepShownImages() {
    imageUrls.forEach((loading, id) => {
      if (shownImages.has(id)) return;
      imageUrls.delete(id);
      loading.then((url) => URL.revokeObjectURL(url), () => {});
    });
  }
  // The thread's ⋯ menu, as in Drop: the review's link and Drop itself.
  const threadActions = $(".actions"), threadMore = $("[data-act=thread-more]", thread);
  const actionButtons = Array.from(threadActions.querySelectorAll("button"));
  for (const button of actionButtons) button.tabIndex = -1;
  function showThreadActions(open, index = 0) {
    threadActions.hidden = !open;
    threadMore.setAttribute("aria-expanded", String(open));
    if (!open) return;
    const at = threadMore.getBoundingClientRect();
    threadActions.style.left = Math.max(8, Math.min(at.right - threadActions.offsetWidth, innerWidth - threadActions.offsetWidth - 8)) + "px";
    threadActions.style.top = Math.min(at.bottom + 4, innerHeight - threadActions.offsetHeight - 8) + "px";
    actionButtons[index].focus({ preventScroll: true });
  }
  threadMore.addEventListener("click", () => showThreadActions(threadActions.hidden));
  threadMore.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    showThreadActions(true, event.key === "ArrowDown" ? 0 : actionButtons.length - 1);
  });
  threadActions.addEventListener("keydown", (event) => {
    if (event.key === "Tab") {
      showThreadActions(false);
      threadMore.focus({ preventScroll: true });
      return;
    }
    const index = actionButtons.indexOf(root.activeElement), length = actionButtons.length;
    const next = event.key === "ArrowDown" ? (index + 1) % length :
      event.key === "ArrowUp" ? (index + length - 1) % length :
      event.key === "Home" ? 0 : event.key === "End" ? length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    actionButtons[next].focus({ preventScroll: true });
  });
  threadActions.addEventListener("click", (e) => {
    const act = e.target.closest("button")?.dataset.act;
    if (!act) return;
    showThreadActions(false);
    threadMore.focus({ preventScroll: true });
    if (act === "copy-link") void copyReviewLink();
    else void openReview();
  });
  root.addEventListener("pointerdown", (e) => {
    if (!threadActions.hidden && !e.composedPath().some((node) => node === threadActions || node === threadMore)) showThreadActions(false);
  }, { signal });
  document.addEventListener("pointerdown", (e) => { if (!e.composedPath().includes(host)) showThreadActions(false); }, { capture: true, signal });

  function closeThread() {
    showThreadActions(false);
    openN = null; thread.hidden = true; mark.hidden = true;
    shownImages.clear(); keepShownImages();
    replyBox.reset();
    layout();
  }

  function renderThread(item) {
    $(".title", thread).textContent = "#" + item.n + (item.resolved ? " · Resolved" : "");
    const resolve = $("[data-act=resolve]", thread);
    resolve.hidden = !item.canResolve;
    resolve.innerHTML = item.resolved ? ${JSON.stringify(ICONS.reopen)} : ${JSON.stringify(ICONS.check)};
    resolve.title = item.resolved ? "Reopen" : "Resolve";
    resolve.setAttribute("aria-label", resolve.title);
    const items = $(".items", thread);
    const scrolled = items.scrollTop;
    items.textContent = "";
    shownImages.clear();
    const first = entry(item.author, item.createdAt, item.body, item.images);
    activityBadge($(".meta", first), busyThreads.get(item.n), false, true);
    const placed = pointOf(item);
    const gone = away(item) ? "Outdated: the page no longer has " : "Was on ";
    if (!placed && item.element && item.element.label) first.insertBefore(el("p", "where", gone + item.element.label), first.children[1]);
    // Without its element on the page, the screenshot shows what it was about.
    if (!placed && item.screenshot) images([{ id: item.screenshot, filename: "Screenshot" }], first, true);
    items.appendChild(first);
    item.replies.forEach((reply) => items.appendChild(entry(reply.author, reply.createdAt, reply.body, reply.images)));
    keepShownImages();
    items.scrollTop = scrolled;
  }

  function placeThread(at) {
    const width = Math.min(340, innerWidth - 16);
    thread.style.width = width + "px";
    const height = thread.offsetHeight;
    let left, top;
    if (at) {
      const right = at.x + 36 + width <= innerWidth - 8;
      left = right ? at.x + 36 : at.x - width - 12;
      thread.classList.toggle("left", !right);
      top = at.y - 28;
    } else {
      thread.classList.remove("left");
      left = innerWidth - width - 16; top = innerHeight - height - 64;
    }
    thread.style.left = Math.max(8, Math.min(left, innerWidth - width - 8)) + "px";
    thread.style.top = Math.max(8, Math.min(top, innerHeight - height - 8)) + "px";
  }

  function shownList() {
    return visible()
      .filter((item) => item !== sending)
      .filter((item) => (listOnly ? listOnly.includes(item.n) : showOutdated.checked || !away(item)))
      .sort((a, b) => a.n - b.n);
  }

  let seenWrites = Promise.resolve();
  function markSeen(opened) {
    const active = session;
    if (!active || active !== listedSession || listedPage !== pageKey() || targetId === "notes" || (!opened && list.hidden)) return;
    const messages = (opened ? [opened.messageId, ...opened.replies.map((reply) => reply.id)] : shownList().map((item) => item.messageId)).filter(Boolean);
    if (!messages.length) return;
    seenWrites = seenWrites.then(async () => {
      if (session !== active) return;
      const answer = await (await checked(hostCall("/api/review/seen", "POST", { messages }))).json();
      if (session !== active || !answer) return;
      unseen = answer.unseen;
      paintCount();
      if (folder && folderFor === active) {
        folder.items[folder.at].unseen = unseen ? unseen.count : 0;
        if (!folderList.hidden) renderFolderList();
      }
      folderFor = null;
      void loadFolder(true);
      primaryComments = true;
      void refresh();
    }).catch(() => {});
  }

  // The list of the page's threads: the open ones that are still on the page, with the outdated and resolved ones
  // behind their toggles. A press on a pin that stands for several lists only those.
  function openList(only) {
    closeThread();
    listOnly = only || null;
    list.hidden = false;
    renderList();
    markSeen();
  }
  function renderList() {
    linkReview($("a", list));
    paintTarget();
    $(".title", list).textContent = listOnly ? listOnly.length + " comments here" : "Comments";
    listItems.textContent = "";
    const shown = shownList();
    if (!shown.length) listItems.appendChild(el("p", "empty", threads.length ? "Nothing open here." : "No comments on this page yet."));
    for (const item of shown) {
      const row = el("button", "row-item" + (item.resolved || away(item) ? " done" : ""));
      row.type = "button";
      row.appendChild(avatar(item.author, el("span", "avatar")));
      const text = el("span");
      const meta = el("span", "meta");
      meta.appendChild(el("b", "", item.author.name));
      meta.appendChild(el("time", "", "#" + item.n + " · " + ago(item.createdAt)));
      text.appendChild(meta);
      text.appendChild(el("span", "text", item.body));
      if (away(item)) text.appendChild(el("span", "away", "Outdated: " + (item.element.label ? item.element.label + " isn't" : "its element isn't") + " on the page now"));
      else if (!item.element) text.appendChild(el("span", "away", "About the whole page"));
      row.appendChild(text);
      row.addEventListener("click", () => {
        const target = elementOf(item);
        if (target) target.scrollIntoView({ block: "center", behavior: "smooth" });
        openThread(item.n);
      });
      listItems.appendChild(row);
    }
  }

  const iconFrom = (html) => {
    const holder = document.createElement("template");
    holder.innerHTML = html;
    return holder.content.firstChild;
  };
  // A press on the toolbar outside the folder's list closes it. A press on the page does too, with the thread and the list.
  root.addEventListener("pointerdown", (e) => {
    const path = e.composedPath();
    if (!path.includes(folderList) && !path.includes(folderSeg)) closeFolderList();
  }, true);

  // ---- Folder: a review that sits in a folder is one of its items, in the folder page's order ----

  let folder = null, folderFor = null, folderReads = 0, approving = null;
  const itemUrl = (item) => drop + "/review/open#doc=" + encodeURIComponent(item.open);
  // fresh reads the primary: after a notice, a replica may still hold the old approval.
  async function loadFolder(fresh) {
    if (!session || folderFor === session || targetId === "notes") return;
    const read = ++folderReads, before = folder;
    folderFor = session;
    try {
      const answer = await (await checked(fresh ? hostCall("/api/review/folder/refresh", "POST") : hostCall("/api/review/folder", "GET"))).json();
      if (read !== folderReads) return;
      folder = answer && answer.folder && Array.isArray(answer.items) && answer.items[answer.at] ? answer : null;
    } catch (e) {
      if (read === folderReads) folderFor = null;
    }
    paintFolder();
    if (!folder || folderList.hidden) return;
    // Focus stays on the same item, matched by title, since a new version can reorder the list; otherwise on n / N.
    const focused = [...folderList.querySelectorAll("a")].indexOf(folderList.getRootNode().activeElement);
    const title = focused >= 0 && before && before.items[focused] ? before.items[focused].title : null;
    renderFolderList();
    if (title === null) return;
    const same = folder.items.flatMap((item, index) => (item.title === title ? [index] : []));
    const row = same.length === 1 && folderList.querySelectorAll("a")[same[0]];
    (row || spot).focus({ preventScroll: true });
  }
  function forgetFolder() {
    folder = folderFor = null;
    folderReads++;
    paintFolder();
  }
  function paintFolder() {
    const item = folder && folder.items[folder.at];
    folderSeg.hidden = !item || !session || inDrop;
    if (folderSeg.hidden) return closeFolderList();
    const at = folder.at, total = folder.items.length, shown = !folderList.hidden;
    spot.replaceChildren(String(at + 1), el("span", "of", "/ " + total));
    spot.title = folder.folder.title + " · " + (at + 1) + " of " + total + " · " + (shown ? "Hide" : "Show") + " the list ([)";
    spot.setAttribute("aria-label", folder.folder.title + ", " + (at + 1) + " of " + total + ". " + (shown ? "Hide" : "Show") + " the list");
    nextButton.disabled = at >= total - 1;
    prevButton.disabled = at <= 0;
    const done = Boolean(item.approved), can = folder.canApprove === true;
    const by = done && folder.approval && folder.approval.by ? " by " + folder.approval.by : "";
    approveButton.hidden = approveSep.hidden = !item.pr || (!can && !done);
    approveButton.disabled = !can;
    approveButton.setAttribute("aria-pressed", String(done));
    approveButton.title = can ? (done ? "Approved" + by + " · undo (A)" : "Approve (A)") : "Approved" + by;
    approveButton.setAttribute("aria-label", can ? (done ? "Approved" + by + ". Undo" : "Approve") : "Approved" + by);
  }
  function folderRow(item, index) {
    const row = document.createElement("li"), anchor = document.createElement("a");
    if (index !== folder.at) {
      anchor.href = itemUrl(item);
      anchor.addEventListener("click", (e) => { if (approving && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); void leaveFor(anchor.href); } });
    } else anchor.tabIndex = 0;
    anchor.append(el("span", "num", String(index + 1)), el("span", "name", item.title));
    if (item.unseen) anchor.appendChild(el("span", "new", String(item.unseen)));
    if (item.approved) {
      const ok = iconFrom(${JSON.stringify(ICONS.check)});
      ok.setAttribute("class", "ok");
      anchor.appendChild(ok);
    }
    anchor.setAttribute("aria-label", item.title + (item.unseen ? ", " + item.unseen + " new" : "") + (item.approved ? ", approved" : ""));
    if (index === folder.at) {
      anchor.setAttribute("aria-current", "page");
      anchor.setAttribute("role", "button");
      const close = (e) => { e.preventDefault(); closeFolderList(); spot.focus(); };
      anchor.addEventListener("click", close);
      anchor.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") close(e); });
    }
    row.appendChild(anchor);
    return row;
  }
  function renderFolderList() {
    const body = document.createElement("ul");
    body.append(...folder.items.map(folderRow));
    folderList.replaceChildren(el("p", "", folder.folder.title), body);
  }
  function closeFolderList() {
    folderList.hidden = true;
    spot.setAttribute("aria-expanded", "false");
  }
  function toggleFolderList() {
    if (!folderList.hidden) { closeFolderList(); return paintFolder(); }
    if (!folder || folderSeg.hidden) return;
    cancel();
    closeThread();
    list.hidden = true;
    renderFolderList();
    folderList.hidden = false;
    spot.setAttribute("aria-expanded", "true");
    paintFolder();
    const current = $("[aria-current]", folderList);
    if (current) { current.scrollIntoView({ block: "nearest" }); current.focus({ preventScroll: true }); }
  }
  function stepFolder(by) {
    const item = folder && !folderSeg.hidden && folder.items[folder.at + by];
    if (item) void leaveFor(itemUrl(item));
  }
  // A step waits for the approval in flight: leaving the page could cancel its request.
  async function leaveFor(url) {
    if (approving) await approving;
    location.assign(url);
  }
  async function approveItem() {
    const current = folder, item = current && current.items[current.at];
    if (!item || !item.pr || current.canApprove !== true || approving || folderSeg.hidden) return;
    const next = !item.approved;
    let done;
    approving = new Promise((resolve) => (done = resolve));
    item.approved = next;
    paintFolder();
    try {
      const answer = await (await checked(hostCall("/api/review/approval", "POST", { approved: next }))).json();
      current.approval = answer.approval || null;
      item.approved = Boolean(answer.approval);
    } catch (error) {
      item.approved = !next;
      if (error.message) say(error.message);
    } finally {
      approving = null;
      done();
      if (folder === current) {
        paintFolder();
        if (!folderList.hidden) renderFolderList();
      }
    }
  }
  spot.addEventListener("click", toggleFolderList);
  nextButton.addEventListener("click", () => stepFolder(1));
  prevButton.addEventListener("click", () => stepFolder(-1));
  approveButton.addEventListener("click", (e) => { if (!trustedOnly || e.isTrusted) void approveItem(); });
  // J and K step, [ opens the list, A approves, L copies the review's link: on the bare page or in the toolbar, never
  // while typing or drawing, and after the page had its chance at the key.
  const FOLDER_KEYS = { j: () => stepFolder(1), k: () => stepFolder(-1), "[": toggleFolderList, a: () => void approveItem(), l: () => copyReviewLink() };
  function folderKey(event) {
    if (folderSeg.hidden || event.defaultPrevented || event.isComposing || event.repeat || event.metaKey || event.ctrlKey) return;
    if (!paint.hidden || !draw.hidden || !pop.hidden) return;
    const key = event.key === "[" ? "[" : event.altKey || event.shiftKey ? "" : event.key.toLowerCase();
    const run = Object.hasOwn(FOLDER_KEYS, key) ? FOLDER_KEYS[key] : null;
    if (!run || (key === "a" && trustedOnly && !event.isTrusted)) return;
    if (event.currentTarget === host) {
      if (!root.activeElement || typingIn(event)) return;
      event.preventDefault();
      return run();
    }
    if (typingIn(event) || (event.target !== document.documentElement && (event.target !== document.body || document.body.matches(":focus-within")))) return;
    setTimeout(() => { if (!event.defaultPrevented && !folderSeg.hidden && !zoom.open) run(); }, 0);
  }
  addEventListener("keydown", folderKey);
  host.addEventListener("keydown", folderKey);

  // ---- Writing: a box with images from a button, a paste, or a drop ----

  // The send buttons are icons: their name, and the tooltip with the key, change in place.
  function nameButton(button, text) {
    button.setAttribute("aria-label", text);
    button.title = text + " (Enter)";
  }
  function composer(form) {
    const note = $("textarea", form), files = $(".files", form), input = $("input[type=file]", form), msg = $(".msg", form);
    const submit = $("[type=submit]", form);
    nameButton(submit, submit.getAttribute("aria-label"));
    // The box grows with the note, up to its max-height; Firefox has no field-sizing yet.
    const fit = () => {
      note.style.height = "";
      if (note.value && note.scrollHeight > note.clientHeight) note.style.height = note.scrollHeight + "px";
    };
    note.addEventListener("input", fit);
    note.addEventListener("input", () => {
      if (!note.value.trim()) return stopTyping();
      if (form === pop && area) sendTyping({ spot: { selector: area.selector, ...area.spot } });
      else if (openN !== null) sendTyping({ thread: openN });
    });
    note.addEventListener("blur", stopTyping);
    form.addEventListener("submit", stopTyping);
    // In the extension only the reviewer's own press or ⌘Enter sends: a click a script makes does nothing.
    let armed = false;
    if (trustedOnly) submit.addEventListener("click", (e) => { if (e.isTrusted) armed = true; else e.preventDefault(); });
    const picked = [];
    const show = (text) => { msg.textContent = text; msg.hidden = !text; };
    function add(incoming) {
      for (const file of incoming) {
        if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { show("Images must be PNG, JPEG, WebP, or GIF."); continue; }
        if (file.size > MAX_IMAGE_BYTES) { show((file.name || "An image") + " is over 4 MiB."); continue; }
        if (picked.length >= MAX_IMAGES) { show("At most " + MAX_IMAGES + " images."); break; }
        const url = URL.createObjectURL(file);
        picked.push({ file, url });
      }
      paint();
    }
    function paint() {
      files.textContent = "";
      picked.forEach((item, index) => {
        const chip = el("span", "file");
        const img = el("img"); img.src = item.url; img.alt = item.file.name || "Image";
        const view = el("button", "view"); view.type = "button"; view.setAttribute("aria-label", "View " + (item.file.name || "image"));
        view.addEventListener("click", () => zoomIn(img, item.file.name));
        view.appendChild(img);
        const remove = el("button", "remove"); remove.type = "button"; remove.setAttribute("aria-label", "Remove image");
        remove.innerHTML = ${JSON.stringify(ICONS.close)};
        remove.addEventListener("click", () => { URL.revokeObjectURL(item.url); picked.splice(index, 1); paint(); });
        chip.appendChild(view); chip.appendChild(remove);
        files.appendChild(chip);
      });
    }
    $("[data-act=attach]", form).addEventListener("click", () => input.click());
    input.addEventListener("change", () => { add(Array.from(input.files || [])); input.value = ""; });
    note.addEventListener("paste", (e) => {
      if (note.readOnly) { e.preventDefault(); return; }
      const pasted = Array.from((e.clipboardData && e.clipboardData.files) || []).filter((file) => file.type.startsWith("image/"));
      if (pasted.length) { e.preventDefault(); add(pasted); return; }
      // Pasted text sends in the paste, with what was typed around the caret, so the box never shows it (drop#365).
      // A link waits in the box, as an image does.
      const text = ((e.clipboardData && e.clipboardData.getData("text/plain")) || "").replace(/\r\n?/g, "\n");
      if (!text.trim() || ${HAS_LINK}.test(text) || (trustedOnly && !e.isTrusted)) return;
      const before = note.value, prefix = before.slice(0, note.selectionStart), suffix = before.slice(note.selectionEnd);
      let room = Math.max(0, note.maxLength - prefix.length - suffix.length);
      if (room > 0 && (text.codePointAt(room - 1) || 0) > 0xffff) room--;
      const sendNow = () => { if (!note.readOnly) { armed = true; form.requestSubmit(); } };
      // Nothing fits: the browser's own paste only deletes the selection, and that is what sends.
      if (!room) return void setTimeout(() => { if (note.value !== before) sendNow(); }, 0);
      e.preventDefault();
      note.value = prefix + text.slice(0, room) + suffix;
      sendNow();
    });
    form.addEventListener("dragover", (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) e.preventDefault(); });
    form.addEventListener("drop", (e) => { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); add(Array.from(e.dataTransfer.files)); } });
    // Enter sends and Shift+Enter starts a new line, as in Drop.
    form.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.altKey || e.isComposing || e.target !== note) return;
      e.preventDefault(); e.stopPropagation();
      if (trustedOnly && !e.isTrusted) return;
      armed = true;
      form.requestSubmit();
    });
    return {
      note, show,
      files: () => picked.map((item) => item.file),
      reset() { picked.splice(0).forEach((item) => URL.revokeObjectURL(item.url)); paint(); note.value = ""; fit(); show(""); },
      // Whether this submit may send; each press counts once.
      sendable() { const ok = armed || !trustedOnly; armed = false; return ok; },
    };
  }
  const newBox = composer(pop), replyBox = composer($(".reply", thread));
  const send = $("[type=submit]", pop), replySend = $("[type=submit]", thread);
  const cancelComment = $("[data-act=cancel]", pop);
  cancelComment.addEventListener("click", () => { if (!busy) cancel(); });
  const placeDraft = () => { if (area && !pop.hidden) positionComposer(area.anchor); };
  const draftSize = new ResizeObserver(placeDraft);
  draftSize.observe(pop);
  addEventListener("resize", placeDraft, { passive: true });
  ${
    page
      ? ""
      : String.raw`
  const captureNote = document.createElement("div"), captureStatus = document.createElement("span"), retryCapture = document.createElement("button");
  captureNote.className = "capture-note";
  captureStatus.setAttribute("role", "status");
  retryCapture.type = "button";
  retryCapture.textContent = "Retry screenshot";
  captureNote.append(captureStatus, " ", retryCapture);
  captureNote.hidden = true;
  targetChip.after(captureNote);
  retryCapture.addEventListener("click", () => {
    if (area && !busy && !retryCapture.disabled) trackScreenshot(area, captureInView(area.sameView, area.retake));
  });
  let viewRevision = 0, inkView;
  const viewChanged = () => { viewRevision++; };
  addEventListener("scroll", viewChanged, { capture: true, passive: true });
  addEventListener("resize", viewChanged, { passive: true });
  function viewStamp(target) {
    const visual = window.visualViewport, rect = target?.getBoundingClientRect();
    return [location.href, viewRevision, scrollX, scrollY, innerWidth, innerHeight, devicePixelRatio,
      visual?.offsetLeft, visual?.offsetTop, visual?.width, visual?.height, visual?.scale,
      target?.isConnected, rect?.left, rect?.top, rect?.width, rect?.height].join("|");
  }
  function sameView(target) {
    const stamp = viewStamp(target);
    return () => stamp === viewStamp(target);
  }
  async function captureInView(matches, take) {
    if (!matches()) return null;
    const taken = await take();
    return matches() ? taken : null;
  }
  function trackScreenshot(draft, shot) {
    retryCapture.disabled = true;
    draft.noScreenshot = false;
    draft.shot = shot.catch(() => null).then((taken) => {
      if (draft === area) {
        draft.noScreenshot = !taken;
        captureNote.hidden = !!taken;
        const canRetry = draft.sameView();
        retryCapture.hidden = !canRetry;
        captureStatus.textContent = canRetry
          ? "No screenshot. Press Drop in the browser toolbar, then retry here."
          : "The page moved. Send without a screenshot, or start a new selection to capture this view.";
        retryCapture.disabled = false;
        if (!busy) nameButton(send, taken ? "Send" : "Send without screenshot");
        if (!pop.hidden) positionComposer(draft.anchor);
      }
      return taken;
    });
  }`
  }

  function place(node, r) {
    node.style.left = r.left + "px"; node.style.top = r.top + "px"; node.style.width = r.width + "px"; node.style.height = r.height + "px";
  }
  const rectOf = (a, b) => ({ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
  const clamp = (value) => Math.min(1000, Math.max(0, Math.round(value)));
  // crypto.randomUUID exists only in secure contexts. An http page, or *.localhost in Firefox, builds the UUID itself.
  const uuid = () => crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));

  function startDrawing() {
    if (sending) return say("Sending your comment…");
    cancel();
    closeThread();
    list.hidden = true;
    warmCapture();
    pill.hidden = true;
    draw.hidden = false;
    layout();
  }
  function cancel() {
    if (!gauge.hidden) measure(false);
    const wasOpen = !draw.hidden || !pop.hidden;
    draw.hidden = true; box.hidden = true; pop.hidden = true; pill.hidden = bar.hidden = false;
    paint.hidden = true; tools.hidden = true; inked.hidden = true; ink.textContent = "";
    newBox.show("");
    area = null; start = null; strokes = []; still = null; captureRun++;
    forgetStroke();
    layout();
    if (wasOpen) $("[data-act=comment]", bar).focus({ preventScroll: true });
  }

  draw.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    draw.setPointerCapture(e.pointerId);
    start = { x: e.clientX, y: e.clientY };
  });
  draw.addEventListener("pointermove", (e) => {
    if (!start) return;
    const r = rectOf(start, { x: e.clientX, y: e.clientY });
    box.hidden = Math.max(r.width, r.height) < 6;
    place(box, r);
  });
  draw.addEventListener("pointerup", (e) => {
    if (!start) return;
    let r = rectOf(start, { x: e.clientX, y: e.clientY });
    const point = r.width < 6 && r.height < 6 ? { x: e.clientX, y: e.clientY } : null;
    start = null;
    // Drawn over nothing in particular: a thin line. Keep drawing.
    if (!point && (r.width < 6 || r.height < 6)) { box.hidden = true; return; }
    draw.hidden = true;
    let target;
    if (point) {
      // A click comments on the element under it; the screenshot's box is a small square around the spot.
      target = elementAt(point.x, point.y);
      const half = 20, left = Math.max(0, Math.min(point.x - half, innerWidth - 2 * half)), top = Math.max(0, Math.min(point.y - half, innerHeight - 2 * half));
      r = { left, top, right: left + 2 * half, bottom: top + 2 * half, width: 2 * half, height: 2 * half };
    } else {
      target = anchorFor(r.left, r.top, r.right, r.bottom, host);
    }
    box.hidden = Boolean(point);
    place(box, r);
    // The screenshot is of this moment, so it still matches the box if the reviewer scrolls while writing.
    ${
      page
        ? "compose(r, target, point, capture().catch(() => null));"
        : String.raw`
    const matches = sameView(target);
    compose(r, target, point, captureInView(matches, capture), capture, matches);`
    }
  });
  draw.addEventListener("pointercancel", () => { start = null; box.hidden = true; });

  // The note for an area: point is a click's spot, or null for a box or strokes, whose pin goes on its corner.
  function compose(r, target, point, shot, retake, matches) {
    const er = target.getBoundingClientRect();
    const pinAt = point || { x: r.left, y: r.top };
    const spot = { x: er.width ? clamp(((pinAt.x - er.left) / er.width) * 1000) : 0, y: er.height ? clamp(((pinAt.y - er.top) / er.height) * 1000) : 0 };
    const anchor = point ? { left: point.x, top: point.y, bottom: point.y } : r;
    area = { rect: r, anchor, viewport: { width: innerWidth, height: innerHeight }, selector: pathOf(target), label: describe(target), spot, shot };
    ${
      page
        ? ""
        : String.raw`
    captureNote.hidden = true;
    nameButton(send, "Send");
    area.retake = retake;
    area.sameView = matches;
    trackScreenshot(area, shot);`
    }
    paintTarget();
    pop.hidden = false;
    positionComposer(anchor);
    newBox.note.focus({ preventScroll: true });
    layout();
  }
  function positionComposer(anchor) {
    const width = Math.min(288, innerWidth - 16);
    pop.style.width = width + "px";
    const height = pop.offsetHeight;
    const bottom = innerHeight - height - 8;
    const below = anchor.bottom + 8 <= bottom;
    pop.classList.toggle("above", !below);
    pop.style.left = Math.max(8, Math.min(anchor.left, innerWidth - width - 8)) + "px";
    pop.style.top = Math.max(8, Math.min(bottom, below ? anchor.bottom + 8 : anchor.top - height - 8)) + "px";
  }

  // ---- Highlighting: a marker, a pen, and arrows on a screenshot of the page ----

  ${INK}
  const TIPS = ${JSON.stringify(MARK_TIPS)}, COLORS = ${JSON.stringify(MARK_COLORS)}, DOTS = [5, 8, 11, 15];
  const tip = { name: "marker", color: "pink", sizes: { marker: 1, pen: 1, arrow: 1, text: 1 } };
  const penNow = () => ({ tool: tip.name, color: COLORS[tip.color], width: TIPS[tip.name].sizes[tip.sizes[tip.name]] });
  tools.querySelectorAll("[data-color]").forEach((button) => { button.firstChild.style.background = COLORS[button.dataset.color]; });

  function paintTools() {
    const sizes = TIPS[tip.name].sizes;
    tools.querySelectorAll("[data-tip]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.tip === tip.name)));
    tools.querySelectorAll("[data-color]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.color === tip.color)));
    tools.querySelectorAll("[data-size]").forEach((button) => {
      const index = Number(button.dataset.size), dot = button.firstChild;
      button.setAttribute("aria-pressed", String(tip.sizes[tip.name] === index));
      button.title = sizes[index] + "px";
      button.setAttribute("aria-label", "Size " + (index + 1) + " of " + sizes.length + ", " + sizes[index] + " pixels");
      dot.style.width = dot.style.height = DOTS[index] + "px";
      dot.style.background = COLORS[tip.color];
      dot.style.opacity = tip.name === "marker" ? ".55" : "1";
    });
    $("[data-act=undo]", tools).disabled = $("[data-act=done]", tools).disabled = !strokes.length;
    paint.style.cursor = penCursor(penNow());
    $(".hint", paint).textContent = tip.name === "text"
      ? "Click to add a label; Enter puts it down. Click a label to edit, resize or recolour it; drag it to move it."
      : "Draw on what should change. Shift draws straight, Enter when done, Esc cancels.";
  }

  function startMarking() {
    if (sending) return say("Sending your comment…");
    cancel();
    closeThread();
    list.hidden = true;
    // The screenshot starts now, with the page as the reviewer marks it; it holds still until Done.
    ${
      page
        ? "still = capture().catch(() => null);"
        : String.raw`
    inkView = sameView();
    still = captureInView(inkView, capture).catch(() => null);`
    }
    inkAt = { x: scrollX, y: scrollY };
    bar.hidden = true;
    tools.hidden = paint.hidden = inked.hidden = false;
    paintTools();
    layout();
  }

  forgetStroke = takeStrokes(paint, ink, penNow, (s) => {
    strokes.push(s);
    paintTools();
  }, (s) => {
    strokes = strokes.filter((other) => other !== s);
    paintTools();
  });

  function undoMark() {
    commitLabel();
    const s = strokes.pop();
    if (s) s.el.remove();
    paintTools();
  }
  function pickTip(name) { tip.name = name; paintTools(); }
  function stepSize(by) {
    tip.sizes[tip.name] = Math.max(0, Math.min(TIPS[tip.name].sizes.length - 1, tip.sizes[tip.name] + by));
    paintTools();
  }

  // The screenshot with the strokes on it, as the reviewer saw them.
  async function withInk(picture, list) {
    const image = await createImageBitmap(picture), k = image.width / innerWidth;
    const canvas = document.createElement("canvas");
    canvas.width = image.width; canvas.height = image.height;
    const g = canvas.getContext("2d");
    g.drawImage(image, 0, 0);
    image.close();
    g.scale(k, k);
    inkOn(g, list);
    const blob = (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    try {
      let out = await blob("image/webp", 0.9);
      if (!out || out.size > MAX_BYTES) out = await blob("image/jpeg", 0.8);
      return out && out.size <= MAX_BYTES ? out : picture;
    } finally {
      canvas.width = canvas.height = 0;
    }
  }

  function finishMark() {
    commitLabel();
    if (!strokes.length) return;
    ${page ? "" : `if (bridge.commentError) return say(bridge.commentError);`}
    const list = strokes.slice(), picture = still;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const s of list) {
      // The rendered path includes an arrow's bow and head, beyond its pointer endpoints.
      const b = s.el.getBBox(), pad = s.width / 2 + 2;
      left = Math.min(left, b.x - pad); top = Math.min(top, b.y - pad); right = Math.max(right, b.x + b.width + pad); bottom = Math.max(bottom, b.y + b.height + pad);
    }
    const r = rectOf({ x: Math.max(0, left), y: Math.max(0, top) }, { x: Math.min(innerWidth, right), y: Math.min(innerHeight, bottom) });
    paint.hidden = tools.hidden = pill.hidden = true;
    const target = anchorFor(r.left, r.top, r.right, r.bottom, host);
    const inkShot = (pending) => pending.then((taken) => taken && withInk(taken, list).catch(() => taken));
    ${
      page
        ? "compose(r, target, null, inkShot(picture));"
        : String.raw`
    const originalView = inkView, targetView = sameView(target);
    const matches = () => originalView() && targetView();
    compose(r, target, null, inkShot(matches() ? picture : Promise.resolve(null)), () => inkShot(capture()), matches);`
    }
  }

  async function markFromMenu() {
    ${signInFirst}
    startMarking();
  }
  // A press on a size or colour keeps the label being typed open, so the pick goes to it.
  tools.addEventListener("mousedown", (e) => { if (typingLabel() && e.target.closest("[data-size], [data-color]")) e.preventDefault(); });
  tools.addEventListener("click", (e) => {
    const button = e.target.closest("button");
    if (!button || button.disabled) return;
    if (button.dataset.tip) pickTip(button.dataset.tip);
    else if (button.dataset.size) { tip.sizes[tip.name] = Number(button.dataset.size); paintTools(); restyleLabel({ tool: tip.name, width: penNow().width }); }
    else if (button.dataset.color) { tip.color = button.dataset.color; paintTools(); restyleLabel({ tool: tip.name, color: penNow().color }); }
    else if (button.dataset.act === "undo") undoMark();
    else if (button.dataset.act === "cancel") cancel();
    else if (button.dataset.act === "done") finishMark();
  });

  addEventListener("keydown", (e) => {
    if (zoom.open) {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); void zoomOut(); }
      return;
    }
    if (e.key === "Escape" && !e.isComposing && moreOpen()) {
      e.preventDefault(); e.stopPropagation(); moreMenu.hidePopover(); return;
    }
    // While someone draws, the tips' keys, [ and ] for the size, Undo, Enter, and Esc are Highlight's, not the page's.
    if (!paint.hidden) {
      // A label being typed takes the keys, but ⌘Enter puts it down and sends, and ⌘K opens Drop's palette.
      if (typingLabel()) {
        if (paletteToDrop(e)) return e.stopPropagation();
        return labelKey(e, finishMark);
      }
      // The screenshot and strokes use viewport coordinates, so native scroll keys must also stay here.
      if (/^( |ArrowUp|ArrowDown|ArrowLeft|ArrowRight|PageUp|PageDown|Home|End)$/.test(e.key)) {
        e.preventDefault(); e.stopPropagation(); return;
      }
      const key = e.key.toLowerCase(), command = e.metaKey || e.ctrlKey;
      const named = Object.keys(TIPS).find((name) => TIPS[name].key.toLowerCase() === key);
      if (e.key === "Escape") cancel();
      else if (e.key === "Enter") finishMark();
      else if (command && key === "z") undoMark();
      else if (command || e.altKey) return;
      else if (named) pickTip(named);
      else if (e.key === "[" || e.key === "]") stepSize(e.key === "]" ? 1 : -1);
      else return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.key !== "Escape" || busy || e.isComposing) return;
    if (!gauge.hidden) { e.preventDefault(); e.stopPropagation(); unpickOrStop(); }
    else if (!draw.hidden || !pop.hidden) { e.preventDefault(); e.stopPropagation(); cancel(); }
    else if (!threadActions.hidden) { e.stopPropagation(); showThreadActions(false); threadMore.focus({ preventScroll: true }); }
    else if (!thread.hidden) { e.stopPropagation(); closeThread(); }
    else if (!list.hidden) { e.stopPropagation(); list.hidden = true; }
    else if (!folderList.hidden) {
      e.stopPropagation();
      if (root.activeElement && folderList.contains(root.activeElement)) spot.focus({ preventScroll: true });
      closeFolderList();
    }
  }, true);

  // ---- Measure: an element's size, box, type and colors, and the space from a picked one to another ----

  // The page's element under a point, past the toolbar.
  const elementAt = (x, y) => document.elementsFromPoint(x, y).find((node) => node !== host && node !== document.documentElement) || document.body;
  ${MEASURE}
  // Its drawings are in a shadow root of their own inside the toolbar's, since both name a .card. The card keeps its size
  // in pixels: in rem it would follow the site's root font size.
  const gaugeRoot = gauge.attachShadow({ mode: "closed" });
  gaugeRoot.innerHTML = "<style>" + ${JSON.stringify(GAUGE_STYLE)} + "</style><div class=\"fx\"></div>";
  const gaugeFx = gaugeRoot.querySelector(".fx"), gaugeTool = measureTool(gaugeFx, () => 0);
  // The layer over the page takes the pointer while Measure is on, so the page hears no hover or click.
  let gaugePicked = null, gaugePoint = null, gaugeFrame = 0;
  function drawGauge() {
    gaugeFrame = 0;
    gaugeFx.textContent = "";
    if (gaugePicked && !gaugePicked.isConnected) gaugePicked = null;
    const gaugeOver = gaugePoint && root.elementFromPoint(gaugePoint.x, gaugePoint.y) === gauge
      ? elementAt(gaugePoint.x, gaugePoint.y) : null;
    if (!gauge.hidden) gaugeTool.draw(gaugePicked, gaugeOver !== gaugePicked ? gaugeOver : null);
  }
  const redrawGauge = () => { if (!gaugeFrame) gaugeFrame = requestAnimationFrame(drawGauge); };
  const siteInTopLayer = () => document.fullscreenElement || document.querySelector(":is(:popover-open, :modal)");
  const topLayerNotice = () => say("Close the site's popover, dialog, or fullscreen view to use Measure.");
  const sitePointers = new Set();
  function measure(on) {
    if (on) {
      if (sitePointers.size) return;
      if (busy) return say("Sending your comment…");
      if (siteInTopLayer()) return topLayerNotice();
      cancel(); closeThread(); list.hidden = true;
    }
    gauge.hidden = !on;
    gaugePicked = gaugePoint = null;
    if (moreOpen()) moreMenu.hidePopover();
    menu.update();
    redrawGauge();
    layout();
  }
  // Esc unpicks the picked element first, as in Drop, then puts Measure down.
  function unpickOrStop() {
    if (gaugePicked) { gaugePicked = null; redrawGauge(); }
    else measure(false);
  }
  gauge.addEventListener("pointermove", (e) => { gaugePoint = { x: e.clientX, y: e.clientY }; redrawGauge(); });
  gauge.addEventListener("pointerleave", () => { gaugePoint = null; redrawGauge(); });
  gauge.addEventListener("pointerdown", (e) => { if (e.button === 0) e.preventDefault(); });
  gauge.addEventListener("click", (e) => {
    const el = elementAt(e.clientX, e.clientY);
    gaugePicked = gaugePicked === el ? null : el;
    redrawGauge();
  });
  // The drawings are where the elements are now: the page scrolls under the layer, a box inside it too.
  addEventListener("scroll", () => { if (!gauge.hidden) redrawGauge(); }, { capture: true, passive: true });
  addEventListener("resize", () => { if (!gauge.hidden) redrawGauge(); });
  function stopForTopLayer() {
    measure(false);
    topLayerNotice();
  }
  for (const type of ["toggle", "fullscreenchange"])
    document.addEventListener(type, () => { if (!gauge.hidden && siteInTopLayer()) stopForTopLayer(); }, { capture: true, signal });
  const releaseSitePointer = (event) => { if (event.isTrusted) sitePointers.delete(event.pointerId); };
  addEventListener("pointercancel", releaseSitePointer, true);
  for (const type of ["pointermove", "lostpointercapture"]) {
    addEventListener(type, (event) => {
      if (!event.buttons) releaseSitePointer(event);
    }, true);
  }
  for (const type of ["pointerdown", "pointerup", "click"]) {
    addEventListener(type, (event) => {
      if (!event.isTrusted) return;
      if (type === "pointerup" || type === "pointerdown") releaseSitePointer(event);
      if (event.composedPath().includes(host)) return;
      if (gauge.hidden) {
        if (type === "pointerdown") sitePointers.add(event.pointerId);
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (type !== "click") return;
      if (siteInTopLayer()) stopForTopLayer();
      else if (event.detail) {
        const hit = document.elementFromPoint(event.clientX, event.clientY);
        if (hit && hit !== host && event.composedPath().includes(hit)) {
          measure(false);
          say("A site element is covering Measure. Close it and try again.");
        }
      }
    }, { capture: true, passive: false });
  }
  // Site fields can be inside closed shadow roots, so only use S on the bare page or in Drop's own controls. A press is
  // typing when anything on its way is a field, an editor (contenteditable, a textbox role), or the page is in design mode.
  const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox], [role=searchbox], [role=combobox]";
  const typing = (node) => node instanceof Element && (node.isContentEditable || Boolean(node.closest(EDITABLE)));
  const typingIn = (event) => document.designMode === "on" || typing(root.activeElement) || event.composedPath().some(typing);
  const canMeasureFromKey = () => paint.hidden && draw.hidden && pop.hidden;
  function measureKey(event) {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.key.toLowerCase() !== "s") return;
    if (!canMeasureFromKey() || (gauge.hidden && sitePointers.size)) return;
    if (event.currentTarget === host) {
      if (!root.activeElement || typingIn(event)) return;
      event.preventDefault();
      measure(gauge.hidden);
      return;
    }
    if (typingIn(event) || (event.target !== document.documentElement && (event.target !== document.body || document.body.matches(":focus-within")))) return;
    const on = gauge.hidden;
    setTimeout(() => {
      if (!event.defaultPrevented && canMeasureFromKey() && gauge.hidden === on) measure(on);
    }, 0);
  }
  addEventListener("keydown", measureKey);

  ${page ? PAGE_CAPTURE : EXTENSION_CAPTURE}
  // Each comment's screenshot; cancel() stops the one still being drawn for a comment that's gone.
  let captureRun = 0;
  const capture = () => { const run = ++captureRun; return captureViewport(host, () => run !== captureRun); };

  async function ensureToken(changeDestination) {
    if (session) return;
    await connect(changeDestination);
    void refresh();
  }

  $("[data-act=comment]", bar).addEventListener("click", async () => {
    ${page ? "" : `if (bridge.commentError) return say(bridge.commentError);`}
    ${signInFirst}
    startDrawing();
  });
  function toggleList() { if (list.hidden || listOnly) openList(); else list.hidden = true; }
  // A press anywhere else on the page closes the thread or the list, as in Figma.
  addEventListener("pointerdown", (e) => {
    if (e.composedPath().includes(host)) return;
    if (!thread.hidden) closeThread();
    list.hidden = true;
    closeFolderList();
  }, true);
  pinsButton.addEventListener("click", () => {
    pinsShown = !pinsShown;
    // Pressed while the comments are hidden, like any mode the pill has on.
    pinsButton.setAttribute("aria-pressed", String(!pinsShown));
    pinsButton.title = pinsShown ? "Hide comments" : "Show comments";
    pinsButton.setAttribute("aria-label", pinsButton.title);
    layout();
    menu.update();
  });
  showResolved.addEventListener("change", () => { render(); markSeen(); });
  showOutdated.addEventListener("change", () => { renderList(); markSeen(); });
  $("[data-act=close]", list).addEventListener("click", () => { list.hidden = true; });
  promptButton.addEventListener("click", copyPrompt);
  $("[data-act=close]", thread).addEventListener("click", closeThread);

  $("[data-act=resolve]", thread).addEventListener("click", async () => {
    const item = threads.find((t) => t.n === openN);
    if (!item || busy) return;
    busy = true;
    try {
      await checked(hostCall(api + "/" + item.n, "PATCH", { resolved: !item.resolved }));
      item.resolved = !item.resolved;
      commented();
      if (item.resolved && !showResolved.checked) { closeThread(); }
      render();
      void refresh();
    } catch (error) { say((error && error.message) || "Couldn't reach Drop."); }
    finally { busy = false; }
  });

  $(".reply", thread).addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!replyBox.sendable()) return;
    const item = threads.find((t) => t.n === openN);
    const body = replyBox.note.value.trim();
    if (!item || !body || busy) return;
    busy = true; replySend.disabled = true; replyBox.note.readOnly = true; replyBox.show("");
    try {
      ${page ? "" : `if (!session) throw new Error("Your review session ended. Reopen the thread before replying.");`}
      await ensureToken();
      const path = api + "/" + item.n + "/replies", data = { body: body.slice(0, 4000) }, files = replyBox.files().map(imageFile);
      await checked(files.length ? hostUpload(path, data, files) : hostCall(path, "POST", data));
      replyBox.reset();
      commented();
      await refresh();
      const items = $(".items", thread);
      items.scrollTop = items.scrollHeight;
    } catch (error) {
      replyBox.show((error && error.message) || "Couldn't reach Drop.");
    } finally {
      busy = false; replySend.disabled = false; replyBox.note.readOnly = false;
    }
  });

  // While Drop restarts or moves to another machine, the proxy in front of it answers without CORS headers, so the
  // browser only sees a failed fetch. That can't tell a comment that never arrived from one Drop saved before the
  // answer was lost. So before each resend the script looks for its request id among the page's threads. Matching
  // words could belong to another reviewer or an older comment. It keeps trying for two minutes; the note stays if
  // it gives up.
  const RETRY_FOR = 120000;
  const unreachable = (response) => !response || response.status === 502 || response.status === 503 || response.status === 504;
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function postComment(data, files) {
    const until = Date.now() + RETRY_FOR;
    const attempt = () => hostUpload(api, data, files).catch(() => null);
    let response = await attempt();
    for (let wait = 2000; unreachable(response); wait = Math.min(wait * 2, 15000)) {
      if (signal.aborted) throw new Error("");
      if (Date.now() + wait > until) throw new Error("Couldn't reach Drop. Your comment is still here: press Send to try again.");
      unsend();
      newBox.show("Can't reach Drop. Trying again…");
      await pause(wait);
      const n = await landed(data.page, data.requestId);
      if (n) return { n };
      // undefined: Drop is still out of reach, so wait again. null: Drop answered and the comment isn't there.
      if (n === null) response = await attempt();
    }
    const answer = await response.json().catch(() => ({}));
    if (response.status === 401) { save(null); throw new Error("Your review session ended. Press Send to connect again."); }
    if (!response.ok) throw new Error(answer.message || "Drop didn't take the comment.");
    return answer;
  }

  async function landed(page, requestId) {
    try {
      const response = await hostList(page, false);
      // A session that ended goes to the resend, whose 401 says so.
      if (response.status === 401) return null;
      if (!response.ok) return undefined;
      const answer = await response.json();
      const found = (Array.isArray(answer.threads) ? answer.threads : []).find((item) => item.requestId === requestId);
      return found ? found.n : null;
    } catch (e) {
      return undefined;
    }
  }

  // The note's pin, drawn as soon as it's sent. Keyed 0 until Drop gives it a number; it takes no clicks meanwhile.
  function showSending(data) {
    sending = {
      n: 0, requestId: data.requestId, body: data.body, author: { name: authorName() || "You", image: null },
      createdAt: Date.now(), resolved: false, mine: true, canResolve: false, page: pageKey(),
      element: { selector: data.selector, label: data.label || null }, spot: data.spot,
      box: { ox: data.ox, oy: data.oy, ow: data.ow, oh: data.oh }, screenshot: null, images: [], replies: [],
    };
    elementFor.delete(0);
    sendingBox = !box.hidden;
    pop.hidden = true; box.hidden = true; pill.hidden = bar.hidden = false;
    threads = [sending].concat(threads);
    render();
    $("[data-act=comment]", bar).focus({ preventScroll: true });
  }
  function forgetSending() {
    if (!sending) return false;
    threads = threads.filter((item) => item !== sending);
    elementFor.delete(sending.n);
    sending = null;
    return true;
  }
  // The send didn't go through: the pin goes and the composer comes back with the note, to show why.
  function unsend() {
    if (!forgetSending()) return;
    pop.hidden = false; box.hidden = !sendingBox; pill.hidden = true;
    render();
    newBox.note.focus({ preventScroll: true });
  }

  pop.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!newBox.sendable()) return;
    const body = newBox.note.value.trim();
    if (!body || busy || !area) return;
    busy = true; send.disabled = cancelComment.disabled = true; newBox.note.readOnly = true; nameButton(send, "Sending…"); newBox.show("");
    try {
      ${
        page
          ? ""
          : String.raw`
      if (bridge.commentError) throw new Error(bridge.commentError);
      const draft = area, withoutScreenshot = draft.noScreenshot;
      const shot = await draft.shot;
      if (area !== draft || (!shot && !withoutScreenshot)) return;`
      }
      // After a session ended, this click opens the popup again and the note is kept.
      await ensureToken(true);
      const r = area.rect, w = area.viewport.width, h = area.viewport.height;
      const at = (value, size) => clamp((value / size) * 1000);
      const ox = at(r.left, w), oy = at(r.top, h);
      const data = {
        body: body.slice(0, 4000), page: (location.pathname + location.search + location.hash).slice(0, 1000),
        requestId: uuid(),
        selector: area.selector.slice(0, 2000), label: area.label.slice(0, 200), spot: area.spot,
        ox, oy, ow: Math.max(1, Math.min(1000 - ox, at(r.right, w) - ox)), oh: Math.max(1, Math.min(1000 - oy, at(r.bottom, h) - oy)),
        viewport: { width: w, height: h },
      };
      // The screenshot may still be drawing; the pin doesn't wait for it, or for Drop.
      const from = pageKey();
      const submittedSession = session, submittedTarget = targetId;
      showSending(data);
      ${page ? "const shot = await area.shot;" : ""}
      const files = (shot ? [{ field: "screenshot", blob: shot, name: "screenshot" }] : []).concat(newBox.files().map(imageFile));
      const answer = await postComment(data, files);
      const sameSession = session && session === submittedSession && targetId === submittedTarget;
      const saved = sameSession && from === pageKey() && answer.thread?.n === answer.n ? answer.thread : null;
      forgetSending();
      if (saved) { reads++; threads = [saved].concat(threads.filter((item) => item.n !== saved.n)); }
      commented();
      newBox.reset();
      cancel();
      // A resend that found the earlier submission answers its number only.
      render();
      const pin = saved && pinFor.get(saved.n);
      const bounds = pin && !pinLayer.hidden && !pin.hidden && pin.getBoundingClientRect();
      const visiblePin = bounds && bounds.right > 0 && bounds.left < innerWidth && bounds.bottom > 0 && bounds.top < innerHeight;
      if (!visiblePin || !(shot || ${page})) say("Sent as #" + answer.n + (shot || ${page} ? ". " : " without a screenshot. To include one next time, open Drop from the toolbar button. "), true);
      if (!saved) void refresh();
    } catch (error) {
      unsend();
      newBox.show((error && error.message) || "Couldn't reach Drop.");
    } finally {
      busy = false; send.disabled = cancelComment.disabled = false; newBox.note.readOnly = false; nameButton(send, ${page ? '"Send"' : 'area?.noScreenshot ? "Send without screenshot" : "Send"'});
    }
  });

  // ---- Who's here ----
  // The people the review is shared with who are on it now, here or in Drop: their faces in the bar, and their cursors
  // on this page. Drop trades the token for a short ticket (/api/review/presence) and the client loads from Drop only
  // then (/review-presence.js), so a page nobody connected on loads neither. Anyone the review isn't shared with, guests
  // included, gets no ticket and comments without it. Pressing the faces hides or shows the cursors.
  const PRESENCE_IDLE_MS = 60000;
  let presence = null, joining = false, lastInput = Date.now(), active = true;
  let pointerSent = 0, pointerTimer = 0, pointerAt = null, cursorsShown = true, selected = null;
  try { cursorsShown = localStorage.getItem("drop-review-cursors") !== "off"; } catch (e) {}
  const herePage = () => location.origin + pageKey();
  let presencePage = herePage(), typingTimer = 0;
  function stopTyping() {
    clearTimeout(typingTimer);
    if (presence && typingTimer) presence.room.setLocal("typing", null);
    typingTimer = 0;
  }
  function sendTyping(target) {
    if (!presence) return;
    if (!typingTimer) presence.room.setLocal("typing", target);
    clearTimeout(typingTimer);
    typingTimer = setTimeout(stopTyping, 4000);
  }
  addEventListener("blur", stopTyping);
  const watchers = new Map();
  every(() => {
    const now = Date.now();
    let changed = false;
    for (const [id, agent] of watchers) {
      if (agent.until <= now) { watchers.delete(id); changed = true; }
      else if (agent.working && agent.working.until <= now) { agent.working = null; changed = true; }
    }
    if (changed) onPresence();
  }, 5000);
  const cursors = mountCursors(root, (x, y) => document.elementsFromPoint(x, y).find((node) => node !== host && node !== document.documentElement) || null, {
    signal,
    selectionScope: herePage,
    onSelect(at) {
      syncPresencePage();
      selected = at;
      if (presence) presence.room.setLocal("selection", at);
    },
  });
  function syncPresencePage() {
    const at = herePage();
    if (presencePage === at) return;
    presencePage = at;
    stopTyping();
    selected = null;
    cursors.resetSelection();
    clearTimeout(pointerTimer);
    pointerTimer = 0;
    pointerAt = null;
    if (!presence) return;
    const { room } = presence;
    room.setLocal("selection", null);
    room.setLocal("cursor", null);
    room.setLocal("at", at);
    onPresence();
  }
  window.navigation?.addEventListener("currententrychange", syncPresencePage, { signal });
  addEventListener("popstate", syncPresencePage, { signal });

  async function joinPresence() {
    if (!session || presence || joining) return;
    joining = true;
    try {
      const answer = await (await checked(hostPresence())).json();
      const client = await presenceClient();
      if (!session || presence || signal.aborted) return;
      syncPresencePage();
      const room = client.connectRealtimeRoom("presence", answer.room, { origin: drop, params: { ticket: answer.ticket }, identity: answer.you });
      room.setLocal("active", active);
      room.setLocal("at", herePage());
      room.setLocal("selection", selected);
      presence = { room, you: answer.you && answer.you.id, expiresAt: Number(answer.expiresAt) || 0, comments: "" };
      room.onUpdate(onPresence);
      room.onNotice((body) => {
        if (body && body.type === "watch") {
          if (room !== presence?.room) return;
          const id = JSON.stringify([body.owner, body.name, body.via]);
          const working = body.working ? { ...body.working, until: Date.now() + 90000 } : watchers.get(id)?.working;
          watchers.set(id, { ...body, id, agent: true, working, until: Date.now() + 60000 });
          onPresence();
          return;
        }
        if (body && body.type === "approval") { folderFor = null; void loadFolder(true); return; }
        primaryComments = true;
        void refresh();
      });
    } catch (e) {
      // Not shared with this reviewer, no Realtime on this Drop, or a page whose CSP blocks the client: no faces.
    } finally {
      joining = false;
    }
  }
  function leavePresence() {
    if (!presence) return;
    stopTyping();
    watchers.clear();
    busyThreads.clear();
    presence.room.destroy();
    presence = null;
    cursors.set([]);
    peopleGroup.hidden = true;
    facesKey = "";
  }
  // A dropped socket comes back on its own while its ticket holds; after that, a new ticket.
  function onPresence() {
    const current = presence;
    if (!current) return;
    if (current.room.status() === "disconnected" && Date.now() > current.expiresAt - 60000) {
      leavePresence();
      setTimeout(joinPresence, 1000);
      return;
    }
    const states = current.room.states();
    const people = current.room.people();
    const me = current.you;
    const others = new Map(), here = herePage(), shown = [];
    for (const person of people) {
      if (person.id === me) continue;
      const state = states.get(person.clientId) || {};
      if (state.active === false) continue;
      const typing = state.at === here && state.typing;
      const draft = typing && typing.spot;
      const target = typing && Number.isInteger(typing.thread) ? { thread: typing.thread } : draft && typeof draft.selector === "string" ? { selector: draft.selector } : null;
      if (!others.has(person.id) || target) others.set(person.id, { ...person, target });
      if (state.at !== here || (!cursorsShown && !draft)) continue;
      const found = draft || state.cursor;
      const spot = found && typeof found.selector === "string" && Number.isFinite(found.x) && Number.isFinite(found.y) ? found : null;
      const s = cursorsShown && state.selection, selection = s && typeof s.selector === "string" && Number.isInteger(s.start) && Number.isInteger(s.end) && s.start >= 0 && s.end > s.start ? { selector: s.selector.slice(0, 1000), start: s.start, end: s.end } : null;
      if (!spot && !selection) continue;
      shown.push({ key: String(person.clientId), name: person.name, color: person.color, ...(spot ? { selector: spot.selector.slice(0, 1000), x: spot.x, y: spot.y } : {}), ...(draft ? { typing: true, image: imageOf(person) } : {}), ...(selection ? { selection } : {}) });
    }
    for (const agent of watchers.values()) {
      const item = agent.working && threads.find((t) => t.n === agent.working.thread && !t.resolved);
      const target = item && (item.replies.at(-1)?.id ?? item.messageId) === agent.working.last ? { thread: item.n } : null;
      others.set(agent.id, { ...agent, target });
    }
    const before = JSON.stringify([...busyThreads]);
    busyThreads.clear();
    for (const person of others.values()) if (person.target?.thread) {
      busyThreads.set(person.target.thread, { name: person.name, image: imageOf(person), label: person.agent ? "Working" : "Typing" });
    }
    if (before !== JSON.stringify([...busyThreads])) {
      const opened = threads.find((item) => item.n === openN);
      if (opened) renderThread(opened);
      schedule();
    }
    renderPeople([...others.values()]);
    cursors.set(shown);
    // Someone wrote a comment, here or in Drop: this page's threads load now, not at the next poll.
    const change = [...states.values()].map((state) => (typeof state.comments === "string" ? state.comments : "")).join();
    if (change !== current.comments) {
      current.comments = change;
      void refresh();
    }
  }
  let facesKey = "";
  function renderPeople(people) {
    const key = JSON.stringify([cursorsShown, people]);
    if (key === facesKey) return;
    facesKey = key;
    peopleGroup.hidden = !people.length;
    for (const face of peopleGroup.querySelectorAll("button.face")) face.remove();
    peopleButton.textContent = "";
    if (!people.length) return;
    const describe = (person) => [person.name, person.via && "via " + person.via, person.owner, person.target ? (person.agent ? "Working" : "Typing") : person.agent && "Watching"].filter(Boolean).join(" \u00b7 ");
    const names = people.map(describe).join(", ");
    peopleButton.title = names + ". " + (cursorsShown ? "Hide cursors" : "Show cursors");
    peopleButton.setAttribute("aria-label", "Here now: " + peopleButton.title);
    peopleButton.setAttribute("aria-pressed", String(cursorsShown));
    peopleGroup.toggleAttribute("data-cursors-hidden", !cursorsShown);
    for (const person of people.slice(0, people.length > 3 ? 2 : 3)) {
      const face = avatar(person, el(person.target ? "button" : "span", "face"));
      face.title = describe(person);
      if (person.agent) face.classList.add("agent");
      else face.style.setProperty("--face", person.color);
      if (person.target) {
        face.type = "button";
        face.setAttribute("aria-label", describe(person) + (person.target.thread ? ". Open comment #" + person.target.thread : ". Jump to comment draft"));
        face.appendChild(activityDots(true));
        face.addEventListener("click", () => {
          const item = threads.find((t) => t.n === person.target.thread);
          if (item) {
            elementOf(item)?.scrollIntoView({ block: "center", behavior: "smooth" });
            openThread(item.n);
          } else if (person.target.selector) {
            try { document.querySelector(person.target.selector)?.scrollIntoView({ block: "center", behavior: "smooth" }); } catch {}
          }
        });
        peopleGroup.appendChild(face);
      } else peopleButton.appendChild(face);
    }
    if (people.length > 3) peopleButton.appendChild(el("span", "more", "+" + (people.length - 2)));
    if (!peopleButton.firstChild) peopleButton.innerHTML = ${JSON.stringify(ICONS.cursor)};
  }
  peopleButton.addEventListener("click", () => {
    cursorsShown = !cursorsShown;
    try { localStorage.setItem("drop-review-cursors", cursorsShown ? "on" : "off"); } catch (e) {}
    onPresence();
  });
  // Tells the others the comments changed (Drop's viewers too), so they load them now.
  function commented() {
    if (presence) presence.room.setLocal("comments", uuid());
  }

  // The reviewer's pointer, at most every 50 ms, only while someone else is here to see it.
  function pointerMoved(e) {
    lastInput = Date.now();
    if (!presence || peopleGroup.hidden || e.pointerType === "touch") return;
    pointerAt = { x: e.clientX, y: e.clientY };
    const wait = 50 - (Date.now() - pointerSent);
    if (wait <= 0) sendPointer();
    else if (!pointerTimer) pointerTimer = setTimeout(sendPointer, wait);
  }
  function sendPointer() {
    pointerTimer = 0;
    if (!presence || !pointerAt) return;
    pointerSent = Date.now();
    presence.room.setLocal("cursor", cursors.anchorAt(pointerAt.x, pointerAt.y));
    pointerAt = null;
  }
  function pointerLeft() {
    clearTimeout(pointerTimer);
    pointerTimer = 0;
    pointerAt = null;
    if (presence) presence.room.setLocal("cursor", null);
  }
  addEventListener("pointermove", pointerMoved, { capture: true, passive: true });
  document.documentElement.addEventListener("pointerleave", pointerLeft, { signal });
  addEventListener("blur", pointerLeft);
  for (const type of ["keydown", "scroll", "pointerdown"]) addEventListener(type, () => { lastInput = Date.now(); }, { capture: true, passive: true });
  // Gone from the others' faces after a minute without input, or while the tab is hidden.
  function checkActive() {
    const now = document.visibilityState === "visible" && Date.now() - lastInput < PRESENCE_IDLE_MS;
    if (now === active) return;
    active = now;
    if (!active) stopTyping();
    if (presence) presence.room.setLocal("active", active);
  }
  every(checkActive, 5000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") lastInput = Date.now(); checkActive(); }, { signal });

  // Pins follow their elements: on scroll anywhere, on resize, and when the page changes under them.
  addEventListener("scroll", schedule, { capture: true, passive: true });
  addEventListener("resize", schedule, { passive: true });
  const observer = new MutationObserver((records) => {
    if (!threads.length && !sending) return;
    const changes = records.filter((record) => host !== record.target && !host.contains(record.target));
    if (!changes.length) return;
    const labels = changes.filter((record) => record.type !== "attributes" || record.attributeName === "alt");
    for (const [n, known] of elementFor)
      if (known.el && labels.some((record) => known.el.contains(record.target))) elementFor.delete(n);
    changedAt = performance.now();
    schedule();
  });
  observer.observe(document.documentElement, { childList: true, characterData: true, attributes: true, subtree: true });
  // A single-page app changes the address without a load: each new page has its own threads.
  every(() => {
    syncPresencePage();
    if (session && pageKey() !== here) {
      closeThread(); elementFor.clear(); void refresh();
    }
    else schedule();
  }, 1000);
  // Other reviewers' new threads and replies show up while someone looks.
  every(() => { if (session && document.visibilityState === "visible" && !busy) void refresh(); }, 30000);
  addEventListener("focus", () => { if (session) void refresh(); });

  // In Drop's site review frame, Drop's window keeps focus under Comments and passes the scroll keys on, as it does for
  // a drop's own frame. Highlight holds the page still.
  ${KEY_SCROLL}
  const keyScroll = keyScroller(() => !paint.hidden);
  // There, ⌘K opens Drop's palette, as it does in a drop's own frame: the key never reaches Drop's window while the
  // site has the focus. Only once Drop answers that it holds the frame ("hello"), so a site framed anywhere else, or
  // open on its own, keeps the key and the browser's Ctrl+K.
  ${PALETTE_KEY}
  let inDrop = false;
  function paletteToDrop(e) {
    if (!inDrop || !paletteKey(e)) return false;
    e.preventDefault();
    parent.postMessage({ __drop: true, type: "key", key: "meta_k" }, drop);
    return true;
  }
  addEventListener("keydown", paletteToDrop);
  // The toolbar's own fields stop their keys at its element (below), so they pass ⌘K on from there.
  host.addEventListener("keydown", paletteToDrop);
  host.addEventListener("keydown", measureKey);
  addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== parent || e.origin !== drop || !m || m.__drop !== true) return;
    if (m.type === "scroll-key") keyScroll(m.key, m.shift === true);
    if (m.type === "hello") { inDrop = true; paintFolder(); }
  });
  if (parent !== window) parent.postMessage({ __drop: true, type: "review-ready" }, drop);

  // A page's menus and popovers close on a press or focus outside them, which they listen for on the document (Reka
  // UI, Radix). Stopped here, after the toolbar's own listeners, so commenting on an open menu keeps it open, and
  // typing a note doesn't run the page's shortcuts.
  for (const type of ["pointerdown", "mousedown", "touchstart", "click", "focusin", "focusout", "keydown", "keyup"])
    host.addEventListener(type, (e) => e.stopPropagation());
  // A modal on the page, such as a slideover, keeps focus inside it: when its element loses focus to something outside,
  // it takes focus back (Reka UI and Radix listen for focusout on the document). That focusout starts on the page's
  // element, not here, so it's stopped on its way down when focus is moving into the toolbar. Otherwise the note's box
  // loses focus as it opens and the words go into the slideover (drop#164).
  addEventListener("focusout", (e) => { if (e.relatedTarget === host) e.stopPropagation(); }, true);
  // drop-review:yield takes the page's toolbar off, as the browser extension asks before it puts its own on. The
  // extension's own toolbar ignores that event, so a page can't remove it: only its host's signal does. The listeners
  // above go with the signal; the rest goes here, and a new copy of the script can start after.
  signal.addEventListener("abort", () => {
    observer.disconnect();
    draftSize.disconnect();
    leavePresence();
    cursors.set([]);
    captureRun++;
    clearTimeout(toastTimer); clearTimeout(pointerTimer);
    cancelAnimationFrame(frame); cancelAnimationFrame(gaugeFrame);
    imageUrls.forEach((loading) => loading.then((url) => URL.revokeObjectURL(url), () => {}));
    imageUrls.clear();
    host.remove();
    window.__dropReview = false;
  });
  ${page ? `addEventListener("drop-review:yield", () => life.abort());` : `bridge.signal.addEventListener("abort", () => life.abort(), { once: true });`}
  document.documentElement.appendChild(host);
  paintTarget();
  ${page ? "void refresh();" : "render(); void resume().then(refresh);"}
})();`
}

export const REVIEW_SCRIPT = reviewScript({ host: "page" })
