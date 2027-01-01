import LINKIFY from "linkifyjs/dist/linkify.min.js?raw"
import PAGE_PILL from "vite-hub/page/pill.js?raw"
import { commentIconPath } from "vite-hub/ui"
import { commentRequestId, createCommentSubmission } from "vite-hub/comments/client"
import { buildMetaName } from "@vite-hub/forge/build"
import {
  commentImageCover,
  commentPasteBody,
  commentPasteText,
  commentPlaceholder,
  createAttachmentList,
  placeCommentCard,
} from "vite-hub/ui/headless"
import DROP_MARK from "./drop-mark.svg?raw"
import { COMMENT_ICON_SVG } from "./comment-icon"
import { ELEMENT_NAMING, HOVER_LEAVE, INK, KEY_SCROLL, PALETTE_KEY } from "./plan-runtime"
import { MEASURE, MEASURE_CSS, measureColors } from "./measure"
import { REPLY_FACES, replyFacesCss } from "./reply-faces"
import { fromBase64 } from "./utils/bytes"
import { MARK_COLORS, MARK_TIPS } from "./utils/marker"
import { MAX_FIELD_TEXT } from "./comment-field-limits.js"
import { highlightedScreenshot, imageRejection } from "./review-image"
import { COMMENT_IMAGE_TYPES, MAX_COMMENT_IMAGES, MAX_FILE_BYTES } from "./schemas"
import { TOUR, TOUR_HTML, TOUR_STYLE } from "./review-tour"
import { REVIEW_HOST_VERSION } from "./review-host"
import { CAPTURE, COMMENT_UI, DESCRIBE_PINNED } from "./viewport-capture"
import { PRESENCE_CURSOR_STYLE, PRESENCE_CURSORS } from "./presence-cursors"

const STYLE =
  TOUR_STYLE +
  `
:host { all: initial; --mark: oklch(0.62 0.18 255); --bg: #fff; --fg: #0a0a0a; --muted: #737373; --border: #e5e5e5; --shot-border: rgb(0 0 0 / .09); --shot-shadow: 0 0 0 1px var(--shot-border), 0 1px 3px rgb(0 0 0 / .08), 0 4px 10px -4px rgb(0 0 0 / .1); --primary: #171717; --primary-fg: #fafafa; --ring: #a3a3a3; --error: #dc2626; --soft: color-mix(in oklab, var(--fg) 6%, var(--bg)); }
@media (prefers-color-scheme: dark) { :host { --bg: #171717; --fg: #fafafa; --muted: #a3a3a3; --border: rgb(255 255 255 / .12); --shot-border: rgb(255 255 255 / .12); --shot-shadow: 0 0 0 1px var(--shot-border); --primary: #e5e5e5; --primary-fg: #171717; --ring: #737373; --error: #f87171; } }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.ui { font: 14px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg); -webkit-font-smoothing: antialiased; }
.btn { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--fg); font: inherit; font-weight: 500; cursor: pointer; }
.btn:hover, .icon:hover { background: var(--soft); }
.btn:focus-visible, .icon:focus-visible, textarea:focus-visible, .pin:focus-visible, .tour-pin:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.btn.primary { border-color: var(--primary); background: var(--primary); color: var(--primary-fg); }
.btn.primary:hover { opacity: .9; }
.btn:disabled, .icon:disabled { opacity: .6; cursor: default; }
.btn svg, .icon svg, .seg svg { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 18; stroke-linecap: round; stroke-linejoin: round; }
.btn.ghost { border-color: transparent; padding: 0 8px; }
.btn.on, .zoom-controls [aria-pressed=true] { background: var(--soft); }
.icon { display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted); cursor: pointer; }
.icon:hover { color: var(--fg); }
.draw { position: fixed; inset: 0; cursor: crosshair; touch-action: none; }
/* Where a mouse hovers, the page keeps the pointer until the press, so its tooltips and menus open under Comments. */
@media (hover: hover) and (pointer: fine) and (not (any-pointer: coarse)) { .draw:not(.cover) { pointer-events: none; } }
.gauge { position: fixed; inset: 0; cursor: default; touch-action: none; }
.hint { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); padding: 6px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); box-shadow: 0 4px 16px rgb(0 0 0 / .12); white-space: nowrap; }
.box { position: fixed; border: 2px solid var(--mark); border-radius: 4px; background: color-mix(in oklab, var(--mark) 16%, transparent); pointer-events: none; }
.mark, .aim { position: fixed; border: 1.5px dashed var(--mark); border-radius: 4px; pointer-events: none; }
.card { position: fixed; display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: 12px; background: var(--bg); box-shadow: 0 2px 4px rgb(0 0 0 / .06), 0 10px 24px -6px rgb(0 0 0 / .18); overflow: hidden; }
/* As Drop's cards: the corner nearest the pin is the tight one. The new-comment bubble is its own frame, an edge drawn
   as a ring, with the field inside it edgeless. */
.pop { width: min(288px, 100dvw - 16px); max-height: calc(100dvh - 16px); overflow-y: auto; border: 0; border-radius: 6px 18px 18px 18px; box-shadow: 0 0 0 1px var(--border), 0 2px 4px rgb(0 0 0 / .06), 0 10px 24px -6px rgb(0 0 0 / .18); }
.pop.above { border-radius: 18px 18px 18px 6px; }
/* The whole-page box takes the hidden pill's place, at the bottom centre. */
.pop.docked { width: min(480px, 100dvw - 44px); border-radius: 18px; }
.pop:has(textarea:focus-visible) { box-shadow: 0 0 0 1px var(--ring), 0 2px 4px rgb(0 0 0 / .06), 0 10px 24px -6px rgb(0 0 0 / .18); }
.pop .field { border: 0; background: none; }
.thread { width: min(340px, 100dvw - 16px); max-height: min(448px, 100dvh - 32px); border-radius: 16px; font-size: 14px; line-height: 1.5; }
.thread[data-corner=top-left] { border-top-left-radius: 6px; }
.thread[data-corner=top-right] { border-top-right-radius: 6px; }
.thread[data-corner=bottom-left] { border-bottom-left-radius: 6px; }
.thread[data-corner=bottom-right] { border-bottom-right-radius: 6px; }
.list { width: min(340px, 100dvw - 32px); max-height: min(400px, 100dvh - 96px); border-radius: 16px; }
.list .title { padding: 10px 14px 0; color: var(--muted); font: 500 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; }
.head { display: flex; align-items: center; gap: 2px; flex: none; padding: 6px 6px 4px 8px; }
.head .number { margin-right: auto; padding: 0 4px; color: var(--muted); font: 500 12px/1.5 ui-sans-serif, system-ui, sans-serif; font-variant-numeric: tabular-nums; }
.items { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.item { padding: 8px 12px; }
.item + .item { border-top: 1px solid var(--border); }
.item .meta { gap: 6px; min-height: 20px; margin-bottom: 2px; }
.item .avatar { width: 18px; height: 18px; font-size: 11px; }
.item .meta b { font-weight: 600; }
.item .icon { flex: none; margin: -4px -6px -4px auto; }
@media (hover: hover) and (pointer: fine) {
  .item:not(:hover, :focus-within) .icon { opacity: 0; }
}
.meta { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.meta b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.meta time { color: var(--muted); font-size: 12px; white-space: nowrap; }
.text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.text a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.where { margin: 0 0 6px; color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.avatar { display: inline-grid; place-items: center; width: 22px; height: 22px; flex: none; overflow: hidden; border-radius: 11px; background: var(--primary); color: var(--primary-fg); font: 600 11px/1 ui-sans-serif, system-ui, sans-serif; }
.avatar img { width: 100%; height: 100%; object-fit: cover; }
.shots { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.shots a { display: block; border: 1px solid var(--shot-border); border-radius: 6px; overflow: hidden; background: var(--soft); cursor: zoom-in; }
.shots img { display: block; max-width: 144px; max-height: 108px; }
.shot-card { position: relative; width: 100%; border: 1px solid var(--shot-border); border-radius: 8px; overflow: hidden; background: var(--soft); }
.shots .wide { position: relative; width: 100%; height: 112px; border: 0; border-radius: 0; cursor: pointer; }
.shots .wide:focus-visible { outline: 2px solid var(--ring); outline-offset: -2px; }
.shots .wide:not([href]) { display: grid; place-items: center; color: var(--muted); font-size: 12px; cursor: default; }
.shots .wide:not(:has(img)) { height: auto; padding: 8px 10px; }
.crop { display: flex; direction: ltr; width: 100%; height: 100%; overflow: hidden; }
.capture { position: relative; flex: none; margin: auto; }
.capture > img { display: block; width: 100%; max-width: none; max-height: none; }
.selection { position: absolute; border: 1.5px solid #0a0a0a; border-radius: 3px; box-shadow: 0 0 0 1px rgb(255 255 255 / .92), 0 1px 4px rgb(0 0 0 / .16); pointer-events: none; }
.shot-copy { position: absolute; top: 6px; right: 6px; z-index: 1; display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 7px; background: var(--bg); color: var(--muted); box-shadow: var(--shot-shadow); cursor: pointer; transition: opacity 150ms ease-out, background-color 150ms ease-out, color 150ms ease-out; }
.shot-copy:hover { background: var(--soft); color: var(--fg); }
.shot-copy:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.shot-copy:active { scale: .96; }
.shot-copy svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 18; stroke-linecap: round; stroke-linejoin: round; }
@media (hover: hover) and (pointer: fine) {
  .shot-card:not(:hover, :focus-within) .shot-copy { opacity: 0; }
}
.zoom .btn { font-size: 12px; font-weight: 500; padding: 0 9px; white-space: nowrap; }
@media (prefers-reduced-motion: reduce) {
  .shot-copy { transition: none; }
  .shot-copy:active { scale: none; }
}
@media (any-pointer: coarse) {
  .shot-copy, .zoom .btn, .zoom .icon { min-height: 44px; min-width: 44px; }
}
.reply { flex: none; }
.reply .field { background: var(--soft); border-color: transparent; }
.reply .field:focus-within { border-color: var(--border); }
.compose { flex: none; padding: 8px; border-top: 1px solid var(--border); }
.pop .compose { padding: 0; border: 0; }
/* One rounded row, as Drop's comment box: images, the note, and a round send button. */
.field { display: flex; align-items: center; gap: 7px; padding: 7px; border: 1px solid var(--border); border-radius: 18px; background: var(--bg); }
.field :is(.icon, .send) { position: relative; touch-action: manipulation; }
.field :is(.icon, .send)::after { content: ""; position: absolute; inset: -6px; }
@media (any-pointer: coarse) {
  .field { gap: 8px; padding: 8px; }
  .field :is(.icon, .send)::after { inset: -8px; }
}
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
.pop .files { margin: 8px 8px 2px; }
.draft-shot { position: relative; display: block; width: calc(100% - 16px); height: clamp(64px, 16dvh, 108px); padding: 0; margin: 8px 8px 0; border: 1px solid var(--shot-border); border-radius: 6px 12px 6px 6px; overflow: hidden; background: var(--soft); cursor: zoom-in; }
.draft-shot:disabled { cursor: progress; }
.draft-shot:disabled .crop, .draft-shot:disabled .shot-copy { visibility: hidden; }
.draft-shot:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.pop:has(.draft-shot:not([hidden])) textarea { height: 46px; }
.files:empty { display: none; }
.file { position: relative; width: 52px; height: 52px; border: 1px solid var(--border); border-radius: 6px; overflow: hidden; background: var(--soft); }
.file img { width: 100%; height: 100%; object-fit: cover; }
.file .view { display: block; width: 100%; height: 100%; padding: 0; border: 0; background: none; cursor: zoom-in; }
.file .view:focus-visible { outline: 2px solid var(--ring); outline-offset: -2px; }
.editor, .zoom { position: fixed; inset: 0; width: auto; height: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; background: none; color: var(--fg); overflow: hidden; cursor: zoom-out; }
.editor { background: rgb(0 0 0 / .45); cursor: auto; }
/* The panel is the editor's frame: the screenshot goes over its stage, the comment sits beside it, and the dark area around closes it. */
.editor-panel { position: absolute; inset: 5% 5% max(5%, 72px); display: flex; border-radius: 14px; background: var(--bg); box-shadow: 0 0 0 1px var(--border), 0 24px 64px -12px rgb(0 0 0 / .4); overflow: hidden; }
.editor-stage { flex: 1; min-width: 0; background: var(--soft); }
.editor-aside { display: flex; flex-direction: column; gap: 10px; width: min(300px, 40%); padding: 16px; border-left: 1px solid var(--border); }
.editor-aside label { display: grid; gap: 6px; font-weight: 600; }
.editor-aside textarea { box-sizing: border-box; width: 100%; min-height: 140px; max-height: none; resize: vertical; }
.editor-aside .btn { align-self: flex-end; margin-top: auto; }
.editor-x { position: absolute; top: 12px; right: calc(min(300px, 40%) + 12px); z-index: 1; border-radius: 50%; background: var(--bg); box-shadow: 0 0 0 1px var(--border); }
@media (max-width: 640px) {
  .editor-panel { inset: 0 0 72px; flex-direction: column; border-radius: 0; }
  .editor-stage { flex: 1 1 0; }
  .editor-aside { width: auto; padding: 12px; border-left: 0; border-top: 1px solid var(--border); }
  .editor-aside textarea { min-height: 64px; }
  .editor-x { right: 12px; }
}
.editor > img { position: absolute; pointer-events: none; }
.editor > .selection { position: absolute; }
.editor .paint { clip-path: inset(0); }
.editor .hint { display: none; }
.zoom[open] { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
.zoom::backdrop { background: none; }
.zoom-bg { position: absolute; inset: 0; background: color-mix(in srgb, var(--bg) 96%, transparent); }
.zoom-head { position: relative; display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 0 8px 0 16px; font: 500 14px/1.4 ui-sans-serif, system-ui, sans-serif; }
.zoom-head span { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.zoom-stage { position: relative; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; min-height: 0; padding: 0 24px 24px; }
.zoom-stage > img { display: block; max-width: 100%; max-height: 100%; border-radius: 6px; object-fit: contain; }
.zoom:has(.capture) { cursor: auto; }
.zoom:has(.capture) .zoom-head { padding-block: 4px; background: var(--bg); }
.zoom-head small { display: block; color: var(--muted); font-weight: 400; }
.zoom-stage:has(.capture) { display: flex; direction: ltr; align-items: flex-start; overflow: auto; overscroll-behavior: contain; padding: 0; min-width: 0; }
.zoom-controls { background: var(--bg); position: relative; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px; padding: 6px; }
.zoom-controls output { min-width: 5ch; text-align: center; font-size: 12px; font-variant-numeric: tabular-nums; }
.zoom .toast { inset: auto auto 64px 50% !important; translate: -50% 0 !important; width: max-content; max-width: 90%; }
.file .remove { position: absolute; top: 2px; right: 2px; display: grid; place-items: center; width: 18px; height: 18px; padding: 0; border: 0; border-radius: 9px; background: rgb(0 0 0 / .6); color: #fff; cursor: pointer; }
.file svg { width: 10px; height: 10px; fill: none; stroke: currentColor; stroke-width: 28; stroke-linecap: round; }
.capture-note { margin: 8px 12px 4px; color: var(--muted); font-size: 12px; }
.capture-note button { padding: 0; border: 0; background: none; color: var(--fg); font: inherit; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.msg { margin: 6px 0 0; color: var(--error); font-size: 14px; }
.pop .msg { margin: 4px 12px 8px; overflow-wrap: anywhere; }
.extra { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 6px 10px; padding: 8px 10px 10px; border-top: 1px solid var(--border); font-size: 12px; }
.extra label, .extra .label { max-width: 112px; color: var(--muted); overflow-wrap: anywhere; }
.extra i { margin-left: 2px; font-style: normal; }
.ctl { display: flex; justify-content: flex-end; min-width: 0; }
.nums { display: inline-flex; flex-wrap: wrap; justify-content: flex-end; gap: 3px; }
.nums button { min-width: 28px; height: 26px; padding: 0 4px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--fg); font: inherit; font-weight: 500; cursor: pointer; }
.nums button:hover { background: var(--soft); }
.nums button[aria-pressed=true] { border-color: var(--primary); background: var(--primary); color: var(--primary-fg); }
.pick, .line { height: 26px; min-width: 0; max-width: 100%; padding: 0 8px; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); color: var(--fg); font: inherit; }
.line { width: 140px; }
.check { width: 16px; height: 16px; margin: 0; accent-color: var(--primary); }
.nums button:focus-visible, .pick:focus-visible, .line:focus-visible, .check:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.pop textarea:not([readonly]) ~ .send:disabled { cursor: not-allowed; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.chips span { padding: 1px 7px; border: 1px solid var(--border); border-radius: 999px; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; min-width: 0; }
.chips b { color: var(--fg); font-weight: 600; }
.empty { padding: 16px 12px; color: var(--muted); }
.row-item, .history { display: flex; gap: 10px; width: 100%; padding: 10px 14px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.row-item + .row-item, .history { border-top: 1px solid var(--border); }
.list button:hover, .list button:focus-visible { background: var(--soft); }
.list button:focus-visible { outline: 2px solid var(--ring); outline-offset: -2px; }
.row-item > span:last-child { min-width: 0; flex: 1; }
.row-item .meta { gap: 7px; margin-bottom: 1px; color: var(--muted); font-size: 12px; white-space: nowrap; }
.row-item .byline { display: flex; align-items: center; gap: 6px; min-width: 0; margin-right: auto; }
.row-item b { font-size: 14px; color: var(--fg); }
.row-item .repliers { display: inline-flex; align-items: center; flex: none; margin-right: -3px; }
.row-item .count { font-weight: 500; font-variant-numeric: tabular-nums; }
.row-item .count svg { width: 13px; height: 13px; margin-right: 2px; vertical-align: -2px; }
@media (width < 372px) {
  .row-item:has(.status + .repliers) time { display: none; }
}
.row-item .drop-unread { position: static; flex: none; box-shadow: none; }
.row-item .text { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.row-item.done .text, .row-item .image { color: var(--muted); }
.history { flex: none; align-items: center; justify-content: space-between; color: var(--muted); font-size: 12px; }
.history::after { content: ""; width: 6px; height: 6px; margin-right: 3px; border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: translateY(-2px) rotate(45deg); }
.history[aria-expanded=true]::after { transform: translateY(2px) rotate(225deg); }
.pins { position: fixed; inset: 0; pointer-events: none; }
.pin, .tour-pin { position: fixed; left: 0; top: 0; display: grid; place-items: center; width: 28px; height: 28px; margin: -28px 0 0 0; padding: 0; overflow: hidden; border: 0; border-radius: 14px 14px 14px 3px; background: var(--primary); color: var(--primary-fg); font: 600 11px/1 ui-sans-serif, system-ui, sans-serif; cursor: pointer; pointer-events: auto; box-shadow: 0 1px 4px rgb(0 0 0 / .3), 0 0 0 2px var(--bg); transition: scale 120ms; transform-origin: bottom left; }
.pin:has(.drop-dots, .drop-unread) { overflow: visible; }
.pin > img { border-radius: inherit; }
.pin img { width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
.pin:hover, .pin.open { scale: 1.12; }
.pin.replied { display: inline-flex; align-items: center; width: var(--pin-width); padding: 0 5px 0 4px; overflow: visible; }
.pin.many { background: var(--primary); color: var(--primary-fg); font-size: 12px; }
.pin.sending { opacity: .7; cursor: progress; }
.toast { position: fixed; display: flex; gap: 8px; max-width: 360px; padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); box-shadow: 0 4px 16px rgb(0 0 0 / .12); }
.toast a { color: var(--fg); font-weight: 500; }
.icon[aria-pressed=true] { background: var(--soft); color: var(--fg); }
.dot { display: block; border-radius: 50%; }
.swatch { width: 14px; height: 14px; box-shadow: inset 0 0 0 1px rgb(255 255 255 / .2); }
/* The toolbar's segments, in the pill: its buttons, a separator across the flow, and Done as the one filled button. */
.seg .sep { width: 1px; height: 16px; margin: 0 3px; flex: none; background: var(--vitehub-pill-line); }
drop-review-pill:is([edge=left], [edge=right]) .seg .sep { width: 16px; height: 1px; margin: 3px 0; }
.seg .go { background: var(--vitehub-pill-on); color: var(--vitehub-pill-on-text); }
.seg .go:disabled { opacity: .5; cursor: default; }
/* Its menu, in the pill's dark glass, opens beside the pill like the cards. */
.links { position: fixed; width: min(320px, calc(100vw - 16px)); max-height: min(420px, calc(100dvh - 96px)); overflow-y: auto; overscroll-behavior: contain; padding: 4px; border: 1px solid rgb(255 255 255 / .12); border-radius: 12px; background: rgb(17 17 17 / .96); box-shadow: 0 8px 24px rgb(0 0 0 / .25); color-scheme: dark; color: #d4d4d4; font: 500 14px/18px ui-sans-serif, system-ui, sans-serif; }
.links p { margin: 0; padding: 6px 8px 4px; color: #a3a3a3; font-size: 12px; }
.links p[role=status] { padding: 6px 8px; color: #d4d4d4; font-size: 14px; }
.links ul { margin: 0; padding: 0; list-style: none; }
.links a { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 6px 8px; border-radius: 8px; color: #d4d4d4; font-weight: 400; text-decoration: none; outline: none; }
@media (hover: hover) { .links a:hover { background: rgb(255 255 255 / .08); color: #fafafa; } }
.links a:focus-visible { background: rgb(255 255 255 / .08); box-shadow: inset 0 0 0 2px #fafafa; }
@media (any-pointer: coarse) { .links a { min-height: 44px; } }
.links .name { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.links svg { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 18; stroke-linecap: round; stroke-linejoin: round; color: #a3a3a3; }
.paint { position: fixed; inset: 0; cursor: crosshair; touch-action: none; }
.inked, .ink { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; overflow: visible; pointer-events: none; }
/* Who else is on the review now (the people button): their faces, ringed in their cursor's color. */
.seg .people { display: flex; align-items: center; gap: 2px; }
.seg .people [data-act=people] { gap: 0; padding: 0 6px; }
.people .face { position: relative; display: grid; place-items: center; width: 20px; height: 20px; margin-left: 2px; overflow: visible; border-radius: 50%; background: var(--vitehub-pill-hover); color: inherit; font: 600 11px/1 ui-sans-serif, system-ui, sans-serif; box-shadow: 0 0 0 1.5px var(--face, transparent); transition: opacity 200ms ease, filter 200ms ease; }
.seg .people button.face { width: 20px; height: 20px; padding: 0; }
.people .face:first-child { margin-left: 0; }
.people .face.agent { box-shadow: none; }
.people .face img { border-radius: 50%; width: 100%; height: 100%; object-fit: cover; }
.people .more { margin-left: 4px; font: 500 12px/1 ui-monospace, SFMono-Regular, Menlo, monospace; }
/* Not a mode the pill has on: pressed only says the cursors show, which the faces' rings already say. */
.seg .people [data-act=people][aria-pressed] { background: none; color: inherit; }
.seg .people [data-act=people]:hover { background: var(--vitehub-pill-hover); }
.people[data-cursors-hidden] .face:not(.agent) { box-shadow: 0 0 0 1.5px var(--vitehub-pill-line); }
@media (prefers-reduced-motion: reduce) { .people .face { transition: none; } }
.pill-actions:has(~ .bar[hidden]) { display: none !important; }
.folder button:disabled { opacity: .35; cursor: default; }
.folder .spot { padding: 0 6px; min-width: 5ch; color: var(--vitehub-pill-strong); font-variant-numeric: tabular-nums; }
.folder .spot .of { margin-left: 3px; color: var(--vitehub-pill-muted); }
.folder .spot[aria-expanded=true] { background: var(--vitehub-pill-hover); color: var(--vitehub-pill-strong); box-shadow: inset 0 0 0 1px var(--vitehub-pill-line); }
.links .num { min-width: 2ch; color: #a3a3a3; font: 500 12px/18px ui-monospace, SFMono-Regular, Menlo, monospace; text-align: right; font-variant-numeric: tabular-nums; }
.links a[aria-current=page] { background: rgb(255 255 255 / .08); color: #fafafa; }
.links svg.ok { color: #22c55e; stroke-width: 26; }
.links .new { background: var(--primary); color: var(--primary-fg); }
.links .new { min-width: 16px; height: 16px; margin-left: auto; padding: 0 4px; border-radius: 8px; font: 500 12px/16px ui-monospace, SFMono-Regular, Menlo, monospace; text-align: center; }
` +
  PRESENCE_CURSOR_STYLE +
  replyFacesCss(".pin", 20, "var(--primary)", 11) +
  replyFacesCss(".row-item .repliers", 16, "var(--bg)", 11)

const svg = (path: string) => `<svg viewBox="0 0 256 256" aria-hidden="true">${path}</svg>`
const ICONS = {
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
  up: svg(`<path d="M128 216V40M56 112l72-72 72 72"/>`),
  plus: svg(`<path d="M40 128h176M128 40v176"/>`),
  link: svg(
    `<path d="M104 152a48 48 0 0 0 68 0l44-44a48 48 0 0 0-68-68l-20 20M152 104a48 48 0 0 0-68 0l-44 44a48 48 0 0 0 68 68l20-20"/>`,
  ),
  copy: svg(
    `<rect x="88" y="88" width="128" height="128" rx="20"/><path d="M56 168H48a20 20 0 0 1-20-20V48a20 20 0 0 1 20-20h100a20 20 0 0 1 20 20v8"/>`,
  ),
  copyImage: svg(
    `<rect x="76" y="76" width="148" height="148" rx="20"/><path d="M76 184l42-42 33 33 22-22 51 51M32 172V52a20 20 0 0 1 20-20h120"/><circle cx="173" cy="118" r="9"/>`,
  ),
}
const COPY_SCREENSHOT = `<button class="btn primary" type="button" data-act="copy-image">${ICONS.copyImage}Copy full screenshot</button>`
const SHOT_COPY = `<button class="shot-copy" type="button" data-act="copy-image" aria-label="Copy full screenshot" title="Copy full screenshot">${ICONS.copy}</button>`
const COMPOSE = (label: string, placeholder: string, send: string) =>
  `<div class="compose"><div class="files"></div><div class="field">` +
  `<button class="icon" type="button" data-act="attach" title="Add images (or paste them)" aria-label="Add images">${ICONS.plus}</button>` +
  `<textarea rows="1" aria-label="${label}" maxlength="4000" placeholder="${placeholder}"></textarea>` +
  `<button class="send" type="submit" aria-label="${send}" aria-keyshortcuts="Enter">${ICONS.up}</button>` +
  `</div><p class="msg" role="alert" hidden></p><input type="file" accept="${COMMENT_IMAGE_TYPES.join(",")}" multiple hidden></div>`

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
  `<button type="button" class="icon" data-action="prev" aria-label="Previous" aria-keyshortcuts="K" title="Previous (K)">${svg('<path d="M64 160l64-64 64 64"/>')}</button>` +
  `<button type="button" class="icon" data-action="next" aria-label="Next" aria-keyshortcuts="J" title="Next (J)">${svg('<path d="M64 96l64 64 64-64"/>')}</button>` +
  `</div>`

const MARKUP = `<div class="ui">
<div class="pins"></div>
<div class="gauge" hidden></div>
<div class="mark" hidden></div>
<div class="inked" hidden><svg class="ink"></svg></div>
${FOLDER}
<span class="pill-actions" slot="actions"></span>
<div class="seg bar" slot="review"><div class="people" role="group" aria-label="People here" hidden><button type="button" data-act="people" aria-pressed="true"></button></div><span class="more"></span></div>
<div class="draw" hidden><div class="aim" hidden></div></div>
<div class="box" hidden></div>
<div class="paint" hidden><div class="hint">Draw on what should change. Shift draws straight, Enter when done, Esc cancels.</div></div>
${TOOLS}
<form class="card pop" hidden>
  <button type="button" class="draft-shot" aria-label="View and draw on screenshot" title="View and draw on screenshot" hidden disabled>
    <span class="crop"><span class="capture"><img alt=""></span></span>
    <span class="shot-copy">${ICONS.pen}</span>
  </button>
  ${COMPOSE("Comment", commentPlaceholder({ pin: true }), "Send")}
</form>
<div class="card thread" role="dialog" hidden>
  <div class="head">
    <span class="number"></span>
    <button class="icon" type="button" data-act="copy-link" aria-label="Copy comment link" title="Copy comment link">${ICONS.link}</button>
    <button class="icon" type="button" data-act="resolve"></button>
  </div>
  <div class="items"></div><form class="reply">${COMPOSE("Reply", "Reply", "Reply")}</form>
</div>
${TOUR_HTML}
<div class="card list" role="dialog" aria-label="Comments on this page" hidden><div class="title" hidden></div><div class="items"></div><button class="history" type="button" aria-expanded="false" hidden></button></div>
<nav class="links" id="folder-items" aria-label="Items in this folder" hidden></nav>
<div class="toast" role="status" hidden></div>
<dialog class="editor" aria-label="Draw on screenshot">
  <div class="editor-panel">
    <div class="editor-stage"></div>
    <aside class="editor-aside">
      <label>Comment<textarea rows="6" maxlength="4000" placeholder="Say what should change"></textarea></label>
      <button class="btn primary" type="button" data-act="editor-send">Send</button>
    </aside>
    <button class="icon editor-x" type="button" aria-label="Close" title="Close (Esc)">${ICONS.close}</button>
  </div>
  <img alt="Screenshot"><span class="selection"></span>
</dialog>
<dialog class="zoom" aria-label="Image">
  <div class="zoom-bg"></div>
  <div class="zoom-head"><span></span><button class="icon" type="button" aria-label="Close image">${ICONS.close}</button></div>
  <div class="zoom-stage"><img alt=""></div>
  <div class="zoom-controls" hidden>
    <button class="btn ghost" type="button" data-zoom="fit">Fit</button>
    <button class="btn ghost" type="button" data-zoom="selection">Selection</button>
    <button class="icon" type="button" data-zoom="out" aria-label="Zoom out">${svg(`<path d="M40 128h176"/>`)}</button>
    <output></output>
    <button class="icon" type="button" data-zoom="in" aria-label="Zoom in">${ICONS.plus}</button>
  </div>
</dialog>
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
  function reviewUrl(action, comment = action === "prompt" ? undefined : reviewLocation().comment, reply) {
    const query = [action];
    if (action !== "prompt") {
      const { path } = reviewLocation();
      if (path !== "/") query.push("path=" + encodeURIComponent(path));
    }
    if (comment) query.push("comment=" + comment);
    if (comment && reply) query.push("reply=" + encodeURIComponent(reply));
    const search = query.filter(Boolean).join("&");
    return drop + "/review/open" + (search ? "?" + search : "") + "#" + encodeURIComponent((session && session.token) || "");
  }
  const linkReview = (a) => { a.href = reviewUrl(); };
  const openReview = () => { window.open(reviewUrl(), "_blank", "noopener"); };
  // Share opens the review in Drop with its share dialog open.
  const shareReview = () => { window.open(reviewUrl("share=1"), "_blank", "noopener"); };
  // Copy link and Copy prompt go through Drop the same way: a small Drop window copies there and closes. Each request
  // gets a fresh document: an earlier window may still be waiting for a manual copy of another review.
  function dropWindow(action, blocked, comment, reply) {
    if (!window.open(reviewUrl(action, comment, reply), "_blank", "popup,width=420,height=360")) say(blocked);
  }
  const copyReviewLink = () => dropWindow("copy", "Allow pop-ups from this page to copy the review's link.");
  const copyCommentLink = (n, reply) => dropWindow("copy", "Allow pop-ups from this page to copy the link.", n, reply);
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
  const bytesOf = ${fromBase64.toString()};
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
    const owner = session, destination = targetId;
    const sent = await Promise.all(files.map(async (file) => ({ field: file.field, name: file.name, type: file.blob.type, base64: await base64Of(file.blob) })));
    if (signal.aborted || session !== owner || targetId !== destination) throw new Error("The review session changed. Check the destination before sending again.");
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
  let resumes = 0;
  async function resume() {
    const read = ++resumes;
    try {
      const found = await hostSend("session");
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
      bridge.connection = next.connection;
      bridge.targets = next.targets;
      bridge.wholePageComments = next.wholePageComments === true;
      targetId = next.target || next.targets[0].id;
      newFields.load(selectedTarget()?.fields);
      resumes++; reads++;
      if (!found.session) {
        save(null);
        throw new Error("Your Drop connection changed. Press Send again to send to " + next.drop + " · " + targetName() + ".");
      }
      save(found.session);
      actions.update();
      return;
    }
    save(found);
  }
  const selectedTarget = () => targets().find((target) => target.id === targetId);
  const targetName = () => {
    const found = selectedTarget();
    return found ? found.name + " · " + found.access : "";
  };
  // Drop's windows open from the background, which holds the review's link.
  const openInDrop = (what, location = reviewLocation()) => hostSend("open", { what, ...location }).then((answer) => {
    if (!answer.opened) { save(null); say("Your review session ended. Connect again to comment."); }
  }).catch((error) => { if (error.message) say(error.message); });
  const linkReview = (a) => {
    a.href = drop + "/";
    a.onclick = (e) => { e.preventDefault(); void openInDrop("review"); };
  };
  const openReview = () => openInDrop("review");
  const shareReview = () => openInDrop("share");
  // Copies here, from the extension's side of the page. Drop's window copies when Drop is older or the page blocks it.
  async function copyFromDrop(path, field, copied, missing, otherwise, method = "GET") {
    const target = targetId, origin = drop;
    const current = () => !signal.aborted && targetId === target && drop === origin;
    try {
      const response = await hostCall(path, method);
      if (response.status === 404 && field === "comments" && current()) return say("Update Drop to copy comments as text.");
      if (response.ok) {
        const text = (await response.json())[field];
        if (!current()) return;
        if (text === undefined) return otherwise();
        if (!text) return say(missing);
        await navigator.clipboard.writeText(text);
        if (current()) say(copied);
        return;
      }
    } catch (e) {}
    if (current()) void otherwise();
  }
  function copyCommentLink(comment, reply) {
    const { path } = reviewLocation();
    const query = new URLSearchParams({ path });
    if (comment) query.set("comment", comment);
    if (comment && reply) query.set("reply", reply);
    return copyFromDrop("/api/review/link?" + query, "link", "Link copied.", "Couldn't copy the link.", () => openInDrop("copy-link", { path, comment, reply }));
  }
  const copyReviewLink = () => copyCommentLink(reviewLocation().comment);
  const copyComments = () => busy || sending ? say("Wait for your comment to finish sending, then copy again.") : copyFromDrop("/api/review/prompt/refresh?format=markdown", "comments", "Comments copied. Paste them into your agent.", "No comment is waiting for an answer.", () => say("Couldn't copy comments. Check your connection and clipboard access, then try again."), "POST");
  const copyPrompt = () => copyFromDrop("/api/review/prompt", "prompt", "Prompt copied.", "No comment is waiting for an answer.", () => openInDrop("copy-prompt", { path: reviewLocation().path }));`

const EXTENSION_CAPTURE = String.raw`${DESCRIBE_PINNED}
  const MAX_BYTES = 4 * 1024 * 1024;
  const painted = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  const warmCapture = () => {};
  // The background takes the visible tab while the toolbar hides, and the shot is cut to the viewport and scaled here
  // as a page's is: at most two pixels per CSS pixel as WebP, or one as JPEG when that's too big.
  async function captureViewport(stale) {
    const width = innerWidth, height = innerHeight;
    // Cover other reviewers' overlays too, including pins added while the browser is taking the shot.
    const hide = document.createElement("style");
    hide.textContent = '${COMMENT_UI} { opacity: 0 !important; transition: none !important }' +
      'drop-bubble, drop-ins { display: none !important }' +
      '::highlight(vh-comment), ::highlight(vh-comment-active), ::highlight(vh-comment-resolved), ::highlight(vh-comment-draft), ::highlight(drop-margin), ::highlight(drop-margin-active), ::highlight(drop-del) { background: transparent !important; color: currentColor !important; text-decoration: none !important }';
    document.documentElement.appendChild(hide);
    let taken;
    try {
      await painted();
      await painted();
      if (getComputedStyle(host).opacity !== "0") throw new Error("Couldn't hide comments for the screenshot.");
      taken = (await hostSend("capture", {})).dataUrl;
    } finally {
      hide.remove();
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

const EXTENSION_UNFOLD = String.raw`// The content script keeps drafts only for this document. On SPA navigation location
  // already points at the next page, while presencePage still identifies the composer.
  const draftKey = (at) => JSON.stringify([drop, bridge.connection, targetId, at]);
  bridge.keepDraft = () => {
    if (signal.aborted) return;
    const box = area ? newBox : replyBox;
    const files = box.files();
    if (!area && (openN === null || (!box.note.value && !files.length))) return;
    const selection = area && { ...area, retake: undefined, sameView: undefined };
    bridge.drafts?.set(draftKey(presencePage), {
      text: box.note.value, files, draft: box.draft, area: selection, thread: openN, fields: area?.savedFields || newFields.values().fields,
    });
  };
  function restoreDraft() {
    const key = draftKey(herePage());
    const saved = bridge.drafts?.get(key);
    if (!saved || signal.aborted || area || openN !== null || busy) return;
    if (saved.area) {
      area = saved.area;
      area.savedFields = saved.fields;
      pill.hidden = true;
      draw.hidden = !area.pick;
      if (area.boxed) { place(box, area.rect); box.hidden = false; }
      showComposer();
      if (!area.wholePage) {
        area.sameView = () => false;
        trackScreenshot(area, area.shot);
      }
      newBox.restore(saved);
    } else {
      if (!session || listedSession !== session || listedPage !== pageKey() || !threads.some((item) => item.n === saved.thread)) return;
      openThread(saved.thread);
      replyBox.restore(saved);
    }
    bridge.drafts.delete(key);
  }
  bridge.comment = openComment;
  bridge.unfold = unfold;`

const OPEN_COMMENT = String.raw`function openComment() {
    unfold();
    if (!paint.hidden) return say("Finish or cancel your drawing before adding a comment.");
    if (!pop.hidden || !draw.hidden) return;
    if (openN !== null && (busy || replyBox.note.value || replyBox.files().length)) return say("Finish your reply before adding a comment.");
    void pressComment(false);
  }
  // The toolbar button on a folded hand opens it, as a press on the hand does.
  function unfold() {
    if (!pill.hasAttribute("collapsed")) return false;
    pill.shadowRoot.querySelector("button.mark").click();
    return true;
  }`

const SIGN_IN_FIRST = String.raw`try { await ensureToken(); }
    catch (error) { if (error.message) say(error.message); return; }`

export function reviewScript({ host }: { host: "page" | "extension" }) {
  const page = host === "page"
  const signInFirst = page ? SIGN_IN_FIRST : ""
  const allowsWholePage = page ? "true" : "bridge.wholePageComments === true"
  return String.raw`(() => {
  ${page ? PAGE_HEADER : EXTENSION_HEADER}
  // The toolbar's listeners, timers and requests stop with this signal, when the toolbar comes off the page (below).
  const life = new AbortController(), signal = life.signal;
  const addEventListener = (type, listener, options) =>
    window.addEventListener(type, listener, Object.assign(typeof options === "object" ? {} : { capture: Boolean(options) }, options, { signal }));
  const every = (run, ms) => { const id = setInterval(run, ms); signal.addEventListener("abort", () => clearInterval(id)); };
  const api = "/api/review/comments";
  const MAX_IMAGES = ${MAX_COMMENT_IMAGES}, MAX_IMAGE_BYTES = ${MAX_FILE_BYTES};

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
  const bar = $(".bar"), draw = $(".draw"), aim = $(".aim"), box = $(".box"), pop = $(".pop"), toast = $(".toast"), mark = $(".mark");
  const pinLayer = $(".pins"), thread = $(".thread"), list = $(".list"), listItems = $(".items", list);
  const peopleGroup = $(".people", bar), peopleButton = $("[data-act=people]", peopleGroup);
  const historyToggle = $(".history", list);
  const tools = $(".tools"), paint = $(".paint"), inked = $(".inked"), ink = $(".ink", inked);
  const editor = $(".editor"), frozen = $("img", editor);
  const gauge = $(".gauge");

  const folderSeg = $(".folder"), folderList = $("#folder-items"), spot = $("[data-act=items]", folderSeg);
  const folderPrev = $("[data-action=prev]", folderSeg), folderNext = $("[data-action=next]", folderSeg);

  // In Drop's site review, Drop's own bar covers this much of the frame's bottom; the pill and its cards stay above.
  let barClear = 0, placed;
  // The comment list and the notes open beside the pill, on its edge, at the end of the edge it is nearer to.
  function dockCards(place) {
    placed = place;
    const side = place.edge === "left" || place.edge === "right";
    const off = Math.max(place.collapsed ? 2 : 16, place.edge === "bottom" ? barClear : 0) + place.thickness + 8 + "px";
    for (const card of [list, folderList, toast]) {
      const style = card.style;
      style.left = style.right = style.top = style.bottom = style.translate = "";
      style[place.edge] = off;
      const start = side ? "top" : "left", end = side ? "bottom" : "right";
      if (place.at === 50) { style[start] = "50%"; style.translate = side ? "0 -50%" : "-50% 0"; }
      else if (place.at < 50) style[start] = "16px";
      else style[end] = Math.max(16, side ? barClear : 0) + "px";
    }
  }
  function clearDropBar(covered) {
    barClear = covered > 0 ? covered + 8 : 0;
    if (barClear) pill.style.setProperty("--safe-bottom", barClear + "px");
    else pill.style.removeProperty("--safe-bottom");
    dockCards(placed);
  }
  // The pill sits in this shadow root with the rest of the toolbar, so the page reaches none of it, screenshots leave
  // it out, and a press on it stays here. The tag's place is where it starts until the reviewer moves it.
  const dropMark = new DOMParser().parseFromString(${JSON.stringify(DROP_MARK.replace(/<title>[^<]*<\/title>|<metadata>[^<]*<\/metadata>/g, ""))}, "image/svg+xml").documentElement;
  dropMark.setAttribute("aria-hidden", "true");
  const pill = ViteHubPagePill.mountViteHubPagePill({
    name: "drop-review-pill",
    label: "Drop review tools",
    mark: document.importNode(dropMark, true),
    slots: ["actions", "review", "highlight"],
    storage: { collapsed: ${JSON.stringify(page ? "drop-review-collapsed" : "drop-review-extension-collapsed")}, dock: "drop-review-dock" },
    initial: {
      dock: ViteHubPagePill.readViteHubPageDock(startDock),
      collapsed: startCollapsed,
    },
    onPlace: dockCards,
    parent: $(".ui"),
    signal,
  });
  const actionsBar = $(".pill-actions");
  const folderSlot = document.createElement("slot");
  folderSlot.name = folderSeg.slot;
  actionsBar.append(folderSeg);
  pill.append(actionsBar, bar, tools);
  ${OPEN_COMMENT}
  ${
    page
      ? `host.setAttribute("data-drop-comment", "review");
  host.addEventListener("drop-review:comment", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openComment();
  }, { signal });`
      : EXTENSION_UNFOLD
  }
  let area = null, start = null, busy = false, toastTimer = 0;
  // The page's hover while a comment is written: what the pointer was over at the press, and where it went since.
  let hold = null;
  // The comment on its way to Drop. Its pin shows at once while the composer waits hidden, so a failed send can open
  // it again with the note.
  let sending = null, sendingBox = false;
  let folder = null, folderFor = null, folderReads = 0, approving = null;
  let threads = [], commentsTitle = "Comment on the page", waitingAll = 0, dropAgent = false, unseen = null, openN = null, hoverN = null, listOnly = null, pinsShown = true, here = "", counted = "";
  let listPointer = false;
  let strokes = [], forgetStroke = () => {}, still = null, inkAt = { x: 0, y: 0 };
  const pinFor = new Map(), elementFor = new Map(), imageUrls = new Map(), shownImages = new Set();
  const moreBar = $(".more", bar);
  const ICON = {
    comment: { fill: ${JSON.stringify(commentIconPath())} },
    commenting: { fill: ${JSON.stringify(commentIconPath(true))} },
    prompt: "M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2zM4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2",
    share: "M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13",
    check: "M20 6 9 17l-5-5",
  };
  // The counter and both arrows move together. Approval is independent of navigation.
  const approvalTitle = (item) => {
    const by = item.approved && folder.approval && folder.approval.by ? " by " + folder.approval.by : "";
    return folder.canApprove === true ? (item.approved ? "Approved" + by + " · undo (A)" : "Approve (A)") : "Approved" + by;
  };
  const folderItem = () => folder && session && !inDrop && folder.items[folder.at];
  const folderActions = () => {
    const item = folderItem();
    if (!item) return [];
    const can = folder.canApprove === true;
    return [
      { id: "folder", label: "Folder navigation", slot: folderSlot, press: toggleFolderList },
      ...(item.pr && (can || item.approved) ? [
        { id: "approve", label: "Approve", icon: ICON.check, keys: "A", group: "Folder review", bar: true, named: true, pressed: Boolean(item.approved), disabled: !can, title: approvalTitle(item), press: () => void approveItem() },
      ] : []),
    ];
  };
  let step = -1, pausedStep = -1;
  const tourLink = new URLSearchParams(location.hash.slice(1));
  let tourKey = tourLink.get("drop-tour");
  let hasTour = location.hash.startsWith("#drop-tour=") && !!tourKey && /^[a-zA-Z0-9_-]{1,3072}$/.test(tourKey);
  const actions = ViteHubPagePill.mountViteHubPageActions({
    bar: actionsBar,
    menu: moreBar,
    pill,
    storage: "drop-review-pill-layout",
    shortcuts: { comments: "C", measure: "S" },
    reservedKeys: ["J", "K", "A", "L"],
    signal,
    actions: () => [
      ...folderActions(),
      ...(hasTour && step < 0 ? [{ id: "tour", label: pausedStep < 0 ? "Start Tour" : "Resume Tour", icon: "M6 4l14 8-14 8z", group: "Comments", bar: true, named: true, press: () => void startTour(pausedStep) }] : []),
      ...(waitingAll || threads.some((item) => item.waiting) ? [
        ${page ? "" : `{ id: "collect", label: "Copy comments", icon: ICON.prompt, group: "Comments", bar: true, named: true, title: "Copy unanswered comments across this site as text", press: () => copyComments() },`}
        // Copy prompt shows while a thread anywhere on the site waits for an answer, as Drop's prompt counts them, not
        // only this page's: an agent's reply ends the wait.
        { id: "prompt", label: "Copy prompt", icon: ICON.prompt, group: "Comments", bar: ${page} && !dropAgent, title: "Copy a prompt for all comments waiting for an answer", press: () => copyPrompt() },
      ] : []),
      { id: "comments", label: step >= 0 ? "Select area" : "Comments", icon: step >= 0 ? "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6" : !draw.hidden || !pop.hidden ? ICON.commenting : ICON.comment, group: "Comments", bar: true, named: true, pressed: !draw.hidden || !pop.hidden, title: commentsTitle, press: () => pressComment(false) },
      ...(${allowsWholePage} && step >= 0 ? [
        { id: "page", label: "General comment", icon: ICON.comment, group: "Comments", bar: true, named: true, press: () => pressComment(true) },
      ] : []),
      ...(session ? [{ id: "share", label: "Share", icon: ICON.share, bar: ${page}, named: true, title: "Share this review in Drop", press: shareReview }] : []),
      { id: "mark", label: "Marker", icon: "m9 11-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4", press: () => void markFromMenu() },
      { id: "measure", label: "Measure", icon: "M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0ZM14.5 12.5l2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2", pressed: !gauge.hidden, press: () => measure(gauge.hidden) },
      ...(threads.length ? [
        { id: "pins", label: "Hide pins", icon: "M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49M14.084 14.158a3 3 0 0 1-4.242-4.242M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143M2 2l20 20", pressed: !pinsShown, press: togglePins },
        { id: "list", label: "All comments", icon: "M3 12h.01M3 18h.01M3 6h.01M8 12h13M8 18h13M8 6h13", press: toggleList },
        { id: "copy", label: "Copy link", icon: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71", press: copyReviewLink },
      ] : []),
      ...(threads.length || (hasTour && session) ? [
        { id: "open", label: "Open in Drop", icon: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6", press: openReview },
      ] : []),
    ],
  });
  // The extension's page-facing guard: only a real press runs an action.
  actionsBar.addEventListener("click", (event) => { if (trustedOnly && !event.isTrusted) event.stopImmediatePropagation(); }, true);
  const moreMenu = $("[popover]", moreBar.shadowRoot), moreButton = $("button", moreBar.shadowRoot);
  const focusComments = () => ($("[data-action=comments]", actionsBar.shadowRoot) || moreButton).focus({ preventScroll: true });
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
    if (!session) { closeTour(); threads = []; waitingAll = 0; forgetFolder(); leavePresence(); render(); }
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

  // ---- Threads on the page ----

  const pageKey = () => location.pathname + location.search;
  const reviewPath = () => pageKey() + (location.hash.startsWith("#drop-tour=") ? "" : location.hash);
  const reviewLocation = () => ({ path: reviewPath().slice(0, 1000), comment: openN > 0 ? openN : undefined });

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
      ${page ? "" : "restoreDraft();"}
      const opened = threads.find((item) => item.n === openN);
      if (opened && unreadReply(opened)) markSeen(opened);
      ${page ? "void loadFields();" : ""}
      void joinPresence();
      void loadFolder();
    } catch (e) {}
  }

  // Outdated: left on an element the page no longer has, or has with other words. It gets no pin, since any place for
  // it would be a guess on top of the page, and the list shows it only when asked, with the screenshot it came with.
  const away = (item, now) => Boolean(item.element) && !elementOf(item, now);

  // An agent's logo comes as a path on Drop.
  function imageOf(person) {
    const url = person.image ? URL.parse(person.image, person.agent ? drop : undefined) : null;
    return url?.protocol === "https:" ? url.href : null;
  }
  function avatar(person, into, letters = 2) {
    const fallback = document.createTextNode(initials(person.name).slice(0, letters));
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
  function stack(into, people) {
    into.textContent = "";
    into.style.background = into.style.color = "";
    faceStack(into, people, people.length, (person) => {
      const chip = face(el("span", "chip"), person, 1);
      if (person.label) chip.dataset.busy = "";
      return chip;
    }, (n) => el("span", "more", "+" + n));
  }
  function face(into, person, letters) {
    into.style.background = faceTint(person.name);
    into.style.color = "#fff";
    return avatar(person, into, letters);
  }
  function commentAvatar(person, letters) {
    const node = face(el("span", "avatar"), person, letters);
    node.setAttribute("aria-hidden", "true");
    return node;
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
  const shortTime = (at) => ago(at).replace(/ ago$/, "");
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  // A message's text with its web addresses as links, such as the ticket an agent filed.
  function linked(body) {
    const text = el("p", "text");
    let at = 0;
    linkify.find(body, "url").forEach((link) => {
      if (!/^https?:/i.test(link.href)) return;
      const anchor = el("a", "", link.value);
      anchor.href = link.href;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      text.append(body.slice(at, link.start), anchor);
      at = link.end;
    });
    text.append(body.slice(at));
    return text;
  }

  // Throttle missing targets on pages that re-render every frame (drop#163).
  const MISS_MS = 500;
  let changedAt = 0;
  function elementOf(item, now = performance.now()) {
    if (!item.element) return null;
    const known = elementFor.get(item.n);
    if (known && known.el && known.el.isConnected) return known.el;
    if (known && !known.el && (known.at > changedAt || now - known.at < MISS_MS)) return null;
    const found = commentTargets.findTarget(item.element);
    const dynamic = item.element.imageKey || commentTargets.scoped(item.element.selector);
    elementFor.set(item.n, { el: found, at: now, dynamic });
    return found;
  }
  // A pin on a control would cover it, so it sits outside the control's top right corner, pointing at it.
  const CONTROL = "a[href], button, input, select, textarea, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=combobox]";
  function pointOf(item, now) {
    const target = elementOf(item, now);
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
    const shown = session ? threads.filter((item) => !item.resolved && (item !== sending || item.page === pageKey())) : [];
    if (!threads.length) list.hidden = true;
    actions.update();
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
        pin.addEventListener("pointerenter", () => { hoverN = item.n; outline(); });
        pin.addEventListener("pointerleave", () => { if (hoverN === item.n) { hoverN = null; outline(); } });
        pinLayer.appendChild(pin);
        pinFor.set(item.n, pin);
      }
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

  // The count in the tooltip is of the open threads that are still on the page; outdated ones wait behind the list's toggle.
  function paintCount(now) {
    const outdated = threads.filter((item) => !item.resolved && away(item, now)).length;
    const open = threads.filter((item) => !item.resolved).length - outdated;
    // The extension's reviews are its owner's, and what's new on one spans every page of the site, so it names none.
    const news = ${page ? "unseen ? unseen.count : 0" : "0"};
    const key = open + "/" + outdated + "/" + news;
    if (key === counted) return;
    counted = key;
    commentsTitle = "Comment on the page" + (open ? ". " + open + " open comment" + (open === 1 ? "" : "s") + " on this page" : "") +
      (outdated ? ", " + outdated + " outdated" : "") + (news ? ", " + news + " new on this review since you last looked, latest from " + unseen.by : "");
    actions.update();
    if (!list.hidden) renderList();
  }

  let frame = 0;
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; layout(); }); };
  // Pins closer than this to each other become one pin with their count, so none hides another or what's under it.
  const NEAR = 24;
  function focusedPin(placed, now = performance.now()) {
    const row = !list.hidden && ((listPointer && $(".row-item:hover", list)) || $(".row-item:focus-visible", list));
    const focusN = openN ?? hoverN ?? (row ? Number(row.dataset.n) : null);
    const item = focusN !== null && threads.find((t) => t.n === focusN);
    const focused = item && placed?.find(([shown]) => shown === item);
    const at = focused ? focused[1] : item && pointOf(item, now);
    return { item, at };
  }
  function outline({ item, at } = focusedPin()) {
    mark.hidden = !at;
    if (at) place(mark, { left: at.rect.left - 3, top: at.rect.top - 3, width: at.rect.width + 6, height: at.rect.height + 6 });
    if (openN !== null && item && !thread.hidden) placeThread(at);
  }
  function layout() {
    const now = performance.now();
    // Every element is measured before any pin moves: a move between two measurements made the browser recompute
    // styles once per pin, on every frame the page changed.
    const placed = [];
    for (const item of threads) if (item !== sending && pinFor.has(item.n)) placed.push([item, pointOf(item, now)]);
    if (sending && pinFor.has(sending.n)) placed.push([sending, pointOf(sending, now)]);
    const focus = focusedPin(placed, now);
    placeTour();
    pinLayer.hidden = step >= 0 || !pinsShown || !draw.hidden || !paint.hidden || !gauge.hidden;
    if (!inked.hidden && !editor.open) inked.style.translate = inkAt.x - scrollX + "px " + (inkAt.y - scrollY) + "px";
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
    outline(focus);
    paintCount(now);
  }

  // A picture in a comment, or one waiting in a comment box, grows over the page from where it sits, as pictures in a
  // drop do (comark-zoom), and shrinks back there when it closes.
  const zoom = $(".zoom"), zoomImage = $(".zoom img"), zoomParts = [$(".zoom-bg"), $(".zoom-head")];
  const zoomEase = "cubic-bezier(.22, 1, .36, 1)";
  let zoomedFrom = null, unzooming = false;
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cover = ${commentImageCover.toString()};
  function travel(from, to) {
    return { transformOrigin: "0 0", transform: "translate(" + (from.left - to.left) + "px, " + (from.top - to.top) + "px) scale(" + from.width / to.width + ", " + from.height / to.height + ")" };
  }
  const zoomStage = $(".zoom-stage"), controls = $(".zoom-controls");
  let zoomResize;
  function inspectScreenshot(thumb, shot) {
    const area = shot.box;
    const title = $(".zoom-head span");
    title.textContent = "Screenshot #" + shot.n;
    title.appendChild(el("small", "", thumb.naturalWidth + " × " + thumb.naturalHeight + " PNG"));
    const close = $(".zoom-head .icon");
    close.insertAdjacentHTML("beforebegin", ${JSON.stringify(COPY_SCREENSHOT)});
    $("[data-act=copy-image]", zoom).onclick = () => copyScreenshot(thumb, area);
    pill.style.visibility = "hidden";
    zoom.appendChild(toast);
    const frame = el("div", "capture");
    frame.appendChild(zoomImage);
    zoomStage.appendChild(frame);
    controls.hidden = false;
    const selection = $("[data-zoom=selection]", controls);
    selection.hidden = !area?.ow || !area.oh;
    let mode = selection.hidden ? "fit" : "selection", scale;
    function updateZoom() {
      const result = frameScreenshot(zoomImage, area, mode);
      scale = result.scale;
      $("output", controls).textContent = Math.round(scale * 100) + "%";
      $("[data-zoom=out]", controls).disabled = scale <= result.fit;
      $("[data-zoom=in]", controls).disabled = scale >= 4;
      for (const button of controls.querySelectorAll(".btn")) button.setAttribute("aria-pressed", String(mode === button.dataset.zoom));
    }
    controls.onclick = (event) => {
      const action = event.target.closest("button")?.dataset.zoom;
      if (!action) return;
      mode = action === "in" ? scale * 1.5 : action === "out" ? scale / 1.5 : action;
      updateZoom();
    };
    zoom.showModal();
    close.focus();
    zoomResize = new ResizeObserver(updateZoom);
    zoomResize.observe(zoomStage);
  }
  function zoomIn(thumb, name, shot) {
    if (zoom.open) return;
    zoomedFrom = thumb;
    $("span", zoom).textContent = name || "Image";
    zoom.setAttribute("aria-label", name || "Image");
    zoomImage.alt = name || "Image";
    zoomImage.src = thumb.currentSrc || thumb.src;
    if (shot) return inspectScreenshot(thumb, shot);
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
    if (!controls.hidden) {
      zoomResize.disconnect();
      controls.hidden = true;
      controls.onclick = zoomResize = null;
      zoomStage.replaceChildren(zoomImage);
      $("[data-act=copy-image]", zoom).remove();
      toast.hidden = true;
      zoom.before(toast);
      pill.style.visibility = "";
    } else if (!calm() && from?.width && to.width) {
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
  zoom.addEventListener("click", (event) => {
    if (controls.hidden || event.target.closest(".zoom-head .icon")) void zoomOut();
  }, { signal });
  zoom.addEventListener("cancel", (e) => { e.preventDefault(); void zoomOut(); }, { signal });

  const cropFrames = new WeakMap();
  const cropResize = new ResizeObserver((entries) => {
    for (const { target } of entries) cropFrames.get(target)();
  });
  // Pictures come with the token from /api/review/images, since the page can't send Drop's cookies to /f/.
  function image(id, name, shot) {
    const a = el("a", shot ? "wide" : "");
    a.target = "_blank"; a.rel = "noopener"; a.title = name || "Image";
    const img = el("img"); img.alt = name || "Image";
    let node = a;
    if (shot) {
      const capture = el("span", "capture");
      capture.appendChild(img);
      a.setAttribute("aria-label", "View full screenshot");
      a.appendChild(el("span", "crop")).appendChild(capture);
      node = el("div", "shot-card");
      node.appendChild(a);
    } else a.appendChild(img);
    shownImages.add(id);
    img.onload = () => {
      if (!img.isConnected || (shot && thread.hidden)) return;
      a.href = img.src;
      if (shot) {
        const area = shot.box;
        const crop = $(".crop", a);
        const reframe = () => frameScreenshot(img, area, "selection");
        reframe();
        cropFrames.set(crop, reframe);
        cropResize.observe(crop);
        a.insertAdjacentHTML("afterend", ${JSON.stringify(SHOT_COPY)});
        const copy = a.nextElementSibling;
        copy.onclick = () => copyScreenshot(img, area, copy);
      }
      schedule();
    };
    const failed = () => {
      a.removeAttribute("aria-label");
      a.textContent = shot ? "Screenshot unavailable" : name || "Image";
      if (a.isConnected) schedule();
    };
    img.onerror = failed;
    a.addEventListener("click", (e) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !a.href) return;
      e.preventDefault();
      zoomIn(img, name, shot);
    });
    let loading = imageUrls.get(id);
    if (!loading) {
      loading = checked(hostCall("/api/review/images/" + encodeURIComponent(id), "GET")).then((r) => r.blob()).then((b) => URL.createObjectURL(b));
      loading.catch(() => imageUrls.delete(id));
      imageUrls.set(id, loading);
    }
    loading.then((url) => { img.src = url; }, failed);
    return node;
  }
  function images(files, into, shot) {
    if (!files.length) return;
    const row = el("div", "shots");
    files.forEach((file) => row.appendChild(image(file.id, file.filename, shot)));
    into.appendChild(row);
  }

  function entry(message, first = false) {
    const item = el("div", "item"), meta = el("div", "meta");
    meta.append(commentAvatar(message.author, 1), el("b", "", message.author.name));
    const activity = first && busyThreads.get(message.n);
    if (activity) activityBadge(meta, activity, false, true);
    else meta.appendChild(el("time", "", shortTime(message.createdAt)));
    if (!first) {
      const link = el("button", "icon");
      link.type = "button";
      link.title = "Copy reply link";
      link.setAttribute("aria-label", link.title);
      link.innerHTML = ${JSON.stringify(ICONS.link)};
      link.onclick = () => copyCommentLink(openN, message.id);
      meta.appendChild(link);
    }
    item.appendChild(meta);
    if (first && message.element?.label && !pointOf(message)) {
      const gone = away(message) ? "Outdated: the page no longer has " : "Was on ";
      item.appendChild(el("p", "where", gone + message.element.label));
    }
    item.appendChild(linked(message.body));
    if (first && message.fields) {
      const chips = el("div", "chips");
      Object.keys(message.fields).forEach((name) => {
        const value = message.fields[name], chip = el("span", "", newFields.title(name) + " ");
        chip.appendChild(el("b", "", value === true ? "Yes" : value === false ? "No" : String(value)));
        chips.appendChild(chip);
      });
      item.appendChild(chips);
    }
    images(message.images, item);
    if (message.screenshot) images([{ id: message.screenshot, filename: "Screenshot" }], item, message);
    return item;
  }

  let fromList = false;
  function openThread(n, back = false) {
    const item = threads.find((t) => t.n === n);
    // While a comment is on its way, its composer keeps the note in case the send fails, so nothing else opens.
    if (!item || sending) return;
    cancel();
    list.hidden = true;
    fromList = back;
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
  $("[data-act=copy-link]", thread).onclick = () => copyCommentLink(openN);
  const highlightedScreenshot = ${highlightedScreenshot.toString()};
  function frameScreenshot(img, area, mode) {
    const frame = img.parentElement, view = frame.parentElement;
    const w = img.naturalWidth, h = img.naturalHeight;
    const fit = Math.min(1, view.clientWidth / w, view.clientHeight / h);
    const marked = area?.ow && area.oh;
    const x = marked ? area.ox / 1000 : 0, y = marked ? area.oy / 1000 : 0;
    const width = marked ? area.ow / 1000 : 1, height = marked ? area.oh / 1000 : 1;
    let scale = fit;
    if (mode === "selection" && marked) {
      const detail = Math.min(2, view.clientWidth * .64 / (width * w), view.clientHeight * .54 / (height * h));
      scale = Math.max(fit, detail);
    } else if (typeof mode === "number") scale = Math.max(fit, Math.min(4, mode));
    frame.style.width = w * scale + "px";
    if (marked) {
      const outline = $(".selection", frame) || el("span", "selection");
      place(outline, { left: w * scale * x, top: h * scale * y, width: w * scale * width, height: h * scale * height });
      frame.appendChild(outline);
    }
    view.scrollTo(w * scale * (x + width / 2) - view.clientWidth / 2, h * scale * (y + height / 2) - view.clientHeight / 2);
    return { fit, scale };
  }

  const copyTimers = new WeakMap();
  async function copyScreenshot(img, area, button) {
    try {
      const png = createImageBitmap(img).then((image) => highlightedScreenshot(image, area));
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      if (button) {
        clearTimeout(copyTimers.get(button));
        button.innerHTML = ${JSON.stringify(ICONS.check)};
        copyTimers.set(button, setTimeout(() => {
          if (button.isConnected) button.innerHTML = ${JSON.stringify(ICONS.copy)};
        }, 1500));
      }
      say("Full screenshot copied.");
    } catch {
      say("Couldn’t copy the screenshot. Choose Open in Drop and try there.");
    }
  }

  function closeThread() {
    openN = null; thread.hidden = true; mark.hidden = true;
    cropResize.disconnect();
    shownImages.clear(); keepShownImages();
    replyBox.reset();
    layout();
  }

  function renderThread(item) {
    const title = "#" + item.n + (item.resolved ? " · Resolved" : "");
    thread.setAttribute("aria-label", "Comment " + title);
    $(".number", thread).textContent = title;
    const resolve = $("[data-act=resolve]", thread);
    resolve.hidden = !item.canResolve;
    resolve.innerHTML = item.resolved ? ${JSON.stringify(ICONS.reopen)} : ${JSON.stringify(ICONS.check)};
    resolve.title = item.resolved ? "Reopen" : "Resolve";
    resolve.setAttribute("aria-label", resolve.title);
    resolve.title += " for everyone";
    const items = $(".items", thread);
    const scrolled = items.scrollTop;
    cropResize.disconnect();
    items.textContent = "";
    shownImages.clear();
    items.appendChild(entry(item, true));
    item.replies.forEach((reply) => items.appendChild(entry(reply)));
    keepShownImages();
    items.scrollTop = scrolled;
  }

  const placeCard = ${placeCommentCard.toString()};
  ${TOUR}
  function placeThread(at) {
    const width = thread.offsetWidth, height = thread.offsetHeight;
    if (!at) {
      delete thread.dataset.corner;
      thread.style.left = Math.max(8, innerWidth - width - 16) + "px";
      thread.style.top = Math.max(8, innerHeight - height - Math.max(16, barClear) - 48) + "px";
      return;
    }
    // When the card stacks under the pin, leave the element in view too if both fit.
    const bottom = at.rect.bottom + height + 16 <= innerHeight ? at.rect.bottom : at.y;
    const rect = { left: at.x, right: at.x + 28, top: at.y - 28, bottom };
    const gap = 8, edge = 8;
    const left = rect.left - gap - width;
    const rail = rect.right + gap + width > innerWidth - edge && left >= edge ? { left, width } : undefined;
    const dock = pill.getBoundingClientRect();
    const available = pill.getAttribute("edge") === "bottom" && dock.top > height + edge * 2 ? dock.top : innerHeight - barClear;
    const place = placeCard({
      kind: "thread", anchor: { attach: "pin", rect, rail },
      size: { width, height }, viewport: { width: innerWidth, height: available },
    });
    thread.dataset.corner = place.corner;
    thread.style.left = place.left + "px";
    thread.style.top = place.top + "px";
  }

  const historical = (item) => item.resolved || away(item);
  function shownList() {
    return threads.filter((item) => item !== sending && (listOnly ? listOnly.includes(item.n) : historyToggle.ariaExpanded === "true" || !historical(item)))
      .sort((a, b) => Number(historical(a)) - Number(historical(b)) || a.n - b.n);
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
      layout();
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

  // Keep the new-comment dots for this visit, even after the list marks the previews seen.
  let newInList;
  function openList(only, backTo) {
    pauseTour();
    closeThread();
    listPointer = false;
    listOnly = only || null;
    if (!backTo) {
      historyToggle.ariaExpanded = "false";
      newInList = new Set(unseen?.messages);
      listItems.scrollTop = 0;
    }
    list.hidden = false;
    renderList();
    const previous = backTo && $('[data-n="' + backTo + '"]', list);
    (previous || $(".row-item", list) || historyToggle).focus();
    if (!backTo) markSeen();
  }
  function visit(item, back) {
    elementOf(item)?.scrollIntoView({ block: "center", behavior: calm() ? "instant" : "smooth" });
    openThread(item.n, back);
  }
  function renderList() {
    const title = $(".title", list);
    title.hidden = !listOnly;
    if (listOnly) title.textContent = listOnly.length + " comments here";
    const resolved = threads.filter((item) => item.resolved).length;
    const outdated = threads.filter((item) => !item.resolved && away(item)).length;
    historyToggle.hidden = Boolean(listOnly) || !(resolved || outdated);
    historyToggle.textContent = [resolved && resolved + " resolved", outdated && outdated + " outdated"].filter(Boolean).join(" · ");
    const focused = root.activeElement?.dataset.n;
    listItems.textContent = "";
    const shown = shownList();
    if (!shown.length) listItems.appendChild(el("div", "empty", resolved === threads.length ? "Everything here is resolved." : "Nothing open here."));
    for (const item of shown) {
      const row = el("button", "row-item" + (historical(item) ? " done" : ""));
      row.type = "button";
      row.dataset.n = item.n;
      const text = el("span"), meta = el("span", "meta");
      const activity = busyThreads.get(item.n);
      const byline = el("span", "byline");
      byline.appendChild(el("b", "", item.author.name));
      if (!activity) byline.appendChild(el("time", "", shortTime(item.createdAt)));
      meta.appendChild(byline);
      const status = item.resolved ? "Resolved" : away(item) ? "Outdated" : !item.element ? "Page" : "";
      if (status) meta.appendChild(el("span", "status", status));
      const count = item.replies.length;
      const people = count && !activity ? repliers(item) : [];
      if (people.length) {
        const faces = el("span", "repliers");
        faces.title = "Replies from " + people.map((person) => person.name).join(", ");
        faces.setAttribute("role", "img");
        faces.setAttribute("aria-label", faces.title);
        stack(faces, people.slice(0, 3));
        meta.appendChild(faces);
      }
      if (count) {
        const total = el("span", "count", String(count));
        if (!people.length) total.insertAdjacentHTML("afterbegin", ${JSON.stringify(COMMENT_ICON_SVG)});
        total.title = count + (count === 1 ? " reply" : " replies");
        total.setAttribute("aria-label", total.title);
        meta.appendChild(total);
      }
      const unread = unreadReply(item);
      activityBadge(meta, activity, unread, true);
      if (!unread && (newInList.has(item.messageId) || unseen?.messages?.includes(item.messageId))) {
        const dot = el("span", "drop-unread");
        dot.setAttribute("aria-label", "New comment");
        meta.appendChild(dot);
      }
      text.append(meta, el("span", item.body ? "text" : "text image", item.body || "Image"));
      row.append(commentAvatar(item.author, 2), text);
      row.addEventListener("click", () => visit(item, true));
      listItems.appendChild(row);
      if (row.dataset.n === focused) row.focus({ preventScroll: true });
    }
  }
  for (const type of ["pointerover", "pointerout", "focusin", "focusout"]) list.addEventListener(type, schedule);
  list.addEventListener("pointermove", () => {
    if (!listPointer) { listPointer = true; schedule(); }
  });
  list.addEventListener("keydown", (e) => {
    listPointer = false;
    schedule();
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    e.stopPropagation();
    const rows = [...list.querySelectorAll("button:not([hidden])")];
    const next = rows.indexOf(root.activeElement) + (e.key === "ArrowDown" ? 1 : -1);
    rows[(next + rows.length) % rows.length].focus();
  });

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

  const focusFolder = () => (folderSlot.isConnected ? spot : moreButton).focus({ preventScroll: true });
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
    folderSeg.hidden = !folderItem();
    if (folderSeg.hidden) { actions.update(); return closeFolderList(); }
    const at = folder.at, total = folder.items.length, shown = !folderList.hidden;
    folderPrev.disabled = at === 0;
    folderNext.disabled = at === total - 1;
    spot.replaceChildren(String(at + 1), el("span", "of", "/ " + total));
    spot.title = folder.folder.title + " · " + (at + 1) + " of " + total + " · " + (shown ? "Hide" : "Show") + " the list ([)";
    spot.setAttribute("aria-label", folder.folder.title + ", " + (at + 1) + " of " + total + ". " + (shown ? "Hide" : "Show") + " the list");
    actions.update();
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
      const close = (e) => { e.preventDefault(); closeFolderList(); focusFolder(); };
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
    const item = folder && folderSlot.isConnected && folder.items[folder.at + by];
    if (item) void leaveFor(itemUrl(item));
  }
  // A step waits for the approval in flight: leaving the page could cancel its request.
  async function leaveFor(url) {
    if (approving) await approving;
    location.assign(url);
  }
  async function approveItem() {
    const current = folder, item = folderItem();
    if (!item || !item.pr || current.canApprove !== true || approving) return;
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
  folderPrev.addEventListener("click", () => stepFolder(-1));
  folderNext.addEventListener("click", () => stepFolder(1));
  spot.addEventListener("click", toggleFolderList);
  // J and K step, [ opens the list, A approves, L copies the review's link: on the bare page or in the toolbar, never
  // while typing or drawing, and after the page had its chance at the key.
  const FOLDER_KEYS = { j: () => stepFolder(1), k: () => stepFolder(-1), "[": toggleFolderList, a: () => void approveItem(), l: () => copyReviewLink() };
  function folderKey(event) {
    if (!folderItem() || event.defaultPrevented || event.isComposing || event.repeat || event.metaKey || event.ctrlKey) return;
    if (!paint.hidden || !draw.hidden || !pop.hidden) return;
    const key = event.key === "[" ? "[" : event.altKey || event.shiftKey ? "" : event.key.toLowerCase();
    if (!folderSlot.isConnected && key !== "a" && key !== "l") return;
    const run = Object.hasOwn(FOLDER_KEYS, key) ? FOLDER_KEYS[key] : null;
    if (!run || (key === "a" && trustedOnly && !event.isTrusted)) return;
    if (event.currentTarget === host) {
      if (!root.activeElement || typingIn(event)) return;
      event.preventDefault();
      return run();
    }
    if (typingIn(event) || (event.target !== document.documentElement && (event.target !== document.body || document.body.matches(":focus-within")))) return;
    setTimeout(() => { if (!event.defaultPrevented && folderItem() && !zoom.open) run(); }, 0);
  }
  addEventListener("keydown", folderKey);
  host.addEventListener("keydown", folderKey);

  // ---- Writing: a box with images from a button, a paste, or a drop ----

  // The send buttons are icons: their name, and the tooltip with the key, change in place.
  function nameButton(button, text) {
    button.setAttribute("aria-label", text);
    button.title = text + " (Enter)";
  }
  ${LINKIFY}
  const readPastedNote = ${commentPasteBody.toString()};
  const pastedNote = ${commentPasteText.toString()};
  const uuid = ${commentRequestId.toString()};
  const submission = ${createCommentSubmission.toString()};
  const attachmentList = ${createAttachmentList.toString()};
  const imageProblem = ${imageRejection.toString()};
  function composer(form) {
    let draft = submission(uuid);
    const note = $("textarea", form), files = $(".files", form), input = $("input[type=file]", form), msg = $(".msg", form);
    const submit = $("[type=submit]", form);
    nameButton(submit, submit.getAttribute("aria-label"));
    // The box grows with the note, up to its max-height; Firefox has no field-sizing yet.
    const fit = () => {
      note.style.height = "";
      if (form === pop && !draftPreview.hidden) return;
      if (note.value && note.scrollHeight > note.clientHeight) note.style.height = note.scrollHeight + "px";
    };
    note.addEventListener("input", fit);
    note.addEventListener("input", () => {
      if (!note.value.trim()) return stopTyping();
      if (form === pop && area?.spot) sendTyping({ spot: { selector: area.selector, ...area.spot } });
      else if (openN !== null) sendTyping({ thread: openN });
    });
    note.addEventListener("blur", stopTyping);
    form.addEventListener("submit", stopTyping);
    // In the extension only the reviewer's own press or ⌘Enter sends: a click a script makes does nothing.
    let armed = false;
    if (trustedOnly) submit.addEventListener("click", (e) => { if (e.isTrusted) armed = true; else e.preventDefault(); });
    const show = (text) => { msg.textContent = text; msg.hidden = !text; };
    const attachments = attachmentList({
      accepts: (file) => input.accept.split(",").includes(file.type),
      maxSize: MAX_IMAGE_BYTES, maxFiles: MAX_IMAGES,
      onReject: (file, reason) => show(imageProblem(file, reason, MAX_IMAGES)),
    });
    signal.addEventListener("abort", attachments.clear, { once: true });
    function add(incoming) {
      attachments.add(incoming);
      paint();
    }
    function paint() {
      files.textContent = "";
      attachments.files.value.forEach((item) => {
        const chip = el("span", "file");
        const img = el("img"); img.src = item.previewUrl; img.alt = item.file.name || "Image";
        const view = el("button", "view"); view.type = "button"; view.setAttribute("aria-label", "View " + (item.file.name || "image"));
        view.addEventListener("click", () => zoomIn(img, item.file.name));
        view.appendChild(img);
        const remove = el("button", "remove"); remove.type = "button"; remove.setAttribute("aria-label", "Remove image");
        remove.innerHTML = ${JSON.stringify(ICONS.close)};
        remove.addEventListener("click", () => { attachments.remove(item.id); paint(); });
        chip.appendChild(view); chip.appendChild(remove);
        files.appendChild(chip);
      });
    }
    $("[data-act=attach]", form).addEventListener("click", () => input.click());
    input.addEventListener("change", () => { add(Array.from(input.files || [])); input.value = ""; });
    note.addEventListener("paste", (e) => {
      if (note.readOnly) { e.preventDefault(); return; }
      const data = e.clipboardData;
      if (!data || e.defaultPrevented) return;
      const pasted = Array.from(data.files).filter((file) => file.type.startsWith("image/"));
      if (pasted.length) { e.preventDefault(); add(pasted); return; }
      if (trustedOnly && !e.isTrusted) return;
      const text = readPastedNote(data, linkify.find);
      if (!text) return;
      const before = note.value, next = pastedNote(note, text);
      const sendNow = () => { if (!note.readOnly) { armed = true; form.requestSubmit(); } };
      const room = note.maxLength - before.length + note.selectionEnd - note.selectionStart;
      // Nothing fits: the browser's own paste only deletes the selection, and that is what sends.
      if (next === before && note.maxLength >= 0 && room < (text.codePointAt(0) > 0xffff ? 2 : 1))
        return void setTimeout(() => { if (note.value !== before) sendNow(); }, 0);
      e.preventDefault();
      note.value = next;
      sendNow();
    });
    form.addEventListener("dragover", (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) e.preventDefault(); });
    form.addEventListener("drop", (e) => { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); add(Array.from(e.dataTransfer.files)); } });
    // Enter sends and Shift+Enter starts a new line, as in Drop.
    form.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.altKey || e.isComposing || (e.target !== note && !e.target.matches(".line"))) return;
      e.preventDefault(); e.stopPropagation();
      if (trustedOnly && !e.isTrusted) return;
      armed = true;
      form.requestSubmit();
    });
    return {
      note, show, get draft() { return draft; },
      ${page ? "" : "restore(saved) { draft = saved.draft; note.value = saved.text; fit(); add(saved.files); },"}
      files: () => attachments.files.value.map((item) => item.file),
      reset() { draft.reset(); attachments.clear(); paint(); note.value = ""; fit(); show(""); },
      // Whether this submit may send; each press counts once.
      // Sends for a press or key the reviewer made, never for a script's.
      submit(e) { if (trustedOnly && !e.isTrusted) return; armed = true; form.requestSubmit(); },
      sendable() { const ok = armed || !trustedOnly; armed = false; return ok; },
    };
  }
  const newBox = composer(pop), replyBox = composer($(".reply", thread));
  const send = $("[type=submit]", pop), replySend = $("[type=submit]", thread);
  const placeDraft = () => { if (area && !pop.hidden) positionComposer(area.anchor); };
  const draftPreview = $(".draft-shot"), thumb = $("img", draftPreview);
  function clearPreview() {
    if (thumb.src) URL.revokeObjectURL(thumb.src);
    thumb.removeAttribute("src");
    draftPreview.hidden = draftPreview.disabled = true;
  }
  signal.addEventListener("abort", clearPreview);
  function previewShot(draft, shot) {
    draftPreview.hidden = false;
    draftPreview.disabled = true;
    draft.shot = shot;
    shot.then((taken) => {
      if (signal.aborted || draft !== area || draft.shot !== shot) return;
      clearPreview();
      if (!taken) return;
      draftPreview.hidden = false;
      thumb.src = URL.createObjectURL(taken);
    });
  }
  const framePreview = () => {
    if (area && !draftPreview.disabled) frameScreenshot(thumb, areaFields(area), "selection");
  };
  thumb.onload = () => { draftPreview.disabled = false; framePreview(); };
  thumb.onerror = clearPreview;
  function fieldRows(form) {
    const root = el("div", "extra");
    let schema = null, values = {};
    const required = (name) => (schema.required || []).includes(name);
    const missing = () => (schema?.required || []).filter((name) => values[name] === undefined).map((name) => schema.properties[name].title);
    const paint = () => { if (!busy) send.disabled = missing().length > 0; };
    function set(name, value) {
      if (value === undefined || value === "") delete values[name]; else values[name] = value;
      paint();
    }
    function control(name, field, label) {
      const numeric = field.type === "integer" || field.type === "number";
      if (field.type === "integer" && field.maximum - field.minimum < 10) {
        const group = el("div", "nums");
        group.setAttribute("role", "group");
        group.setAttribute("aria-labelledby", label.id);
        const press = () => Array.from(group.children).forEach((button) => button.setAttribute("aria-pressed", String(button.textContent === String(values[name]))));
        for (let n = Math.ceil(field.minimum); n <= field.maximum; n++) {
          const button = el("button", "", String(n));
          button.type = "button";
          button.addEventListener("click", () => { set(name, values[name] === n && !required(name) ? undefined : n); press(); });
          group.appendChild(button);
        }
        press();
        return group;
      }
      let input;
      if (field.enum) {
        input = el("select", "pick");
        ["", ...field.enum].forEach((option) => {
          const choice = el("option", "", option || (required(name) ? "Choose" : "Auto"));
          choice.value = option;
          input.appendChild(choice);
        });
        input.addEventListener("change", () => set(name, input.value));
      } else if (field.type === "boolean") {
        input = el("input", "check");
        input.type = "checkbox";
        if (required(name)) values[name] ??= false;
        input.addEventListener("change", () => set(name, required(name) || input.checked ? input.checked : undefined));
      } else {
        input = el("input", "line");
        input.type = numeric ? "number" : "text";
        if (numeric) {
          if (field.minimum !== undefined) input.min = field.minimum;
          if (field.maximum !== undefined) input.max = field.maximum;
          input.step = field.type === "integer" ? "1" : "any";
        } else input.maxLength = ${MAX_FIELD_TEXT};
        input.addEventListener("input", () => set(name, numeric && input.value !== "" ? Number(input.value) : input.value.trim()));
      }
      if (values[name] !== undefined) {
        if (field.type === "boolean") input.checked = values[name];
        else input.value = values[name];
      }
      input.id = "field-" + name;
      input.required = required(name);
      label.htmlFor = input.id;
      return input;
    }
    function draw() {
      values = {};
      root.textContent = "";
      if (!schema) { root.remove(); return paint(); }
      Object.keys(schema.properties).forEach((name) => {
        const field = schema.properties[name];
        if (area?.savedFields && Object.hasOwn(area.savedFields, name)) values[name] = area.savedFields[name];
        const buttons = field.type === "integer" && field.maximum - field.minimum < 10;
        const label = el(buttons ? "span" : "label", buttons ? "label" : "", field.title);
        label.id = "field-label-" + name;
        if (required(name)) {
          const mark = el("i", "", "*");
          mark.setAttribute("aria-hidden", "true");
          label.appendChild(mark);
        }
        const ctl = el("div", "ctl");
        ctl.appendChild(control(name, field, label));
        root.append(label, ctl);
      });
      if (area) delete area.savedFields;
      $(".field", form).after(root);
      paint();
      placeDraft();
    }
    return {
      missing, paint, reset: draw,
      load(next) { if (next || schema) { schema = next; draw(); } },
      values: () => (Object.keys(values).length ? { fields: { ...values } } : {}),
      title: (name) => schema?.properties[name]?.title || name,
    };
  }
  const newFields = fieldRows(pop);
  ${
    page
      ? String.raw`let fieldsSession = null, fieldsLoading = null;
  function loadFields() {
    if (fieldsSession === session) return fieldsLoading;
    newFields.load(null);
    fieldsSession = session;
    fieldsLoading = hostCall("/api/review/fields", "GET").then(async (response) => {
      if (fieldsSession !== session) return;
      if (response.ok) newFields.load((await response.json()).schema || null);
      else if (response.status !== 404) fieldsSession = null;
    }, () => { fieldsSession = null; });
    return fieldsLoading;
  }`
      : ""
  }
  const draftSize = new ResizeObserver(() => { placeDraft(); framePreview(); });
  draftSize.observe(pop);
  draftSize.observe(draftPreview);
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
  pop.prepend(captureNote);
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
    previewShot(draft, shot.catch(() => null).then((taken) => {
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
    }));
  }`
  }

  function place(node, r) {
    node.style.left = r.left + "px"; node.style.top = r.top + "px"; node.style.width = r.width + "px"; node.style.height = r.height + "px";
  }
  const rectOf = (a, b) => ({ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
  const clamp = (value) => Math.min(1000, Math.max(0, Math.round(value)));
  async function pressComment(wholePage) {
    ${page ? "" : `if (bridge.commentError) return say(bridge.commentError);`}
    ${signInFirst}
    if (sending) return say("Sending your comment…");
    // A tour keeps its own General comment button, so Select area only picks.
    const touring = step >= 0;
    cancel();
    closeThread();
    list.hidden = true;
    pill.hidden = true;
    if (!wholePage) {
      warmCapture();
      draw.classList.toggle("cover", Boolean(document.querySelector(":is(" + FRAMES + "):hover")));
      aim.hidden = true;
      draw.hidden = false;
      actions.update();
    }
    // Comments opens the box for the whole page; a click or a drag on the page pins the same note there instead.
    if (wholePage || (!touring && ${allowsWholePage})) {
      area = { wholePage: true, pick: !wholePage };
      return showComposer();
    }
    layout();
  }
  function cancel(restoreFocus = true) {
    pauseTour();
    if (editor.open) closeEditor();
    if (!gauge.hidden) measure(false);
    const wasOpen = !draw.hidden || !pop.hidden;
    draw.hidden = true; box.hidden = true; pop.hidden = true; pill.hidden = bar.hidden = false;
    paint.hidden = true; tools.hidden = true; inked.hidden = true; ink.textContent = "";
    newBox.show("");
    newBox.draft.reset();
    clearPreview();
    area = null; start = null; strokes = []; still = null; captureRun++;
    releasePage();
    forgetStroke();
    layout();
    actions.update();
    if (wasOpen && restoreFocus) focusComments();
  }

  draw.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    if (!e.isPrimary) return;
    draw.setPointerCapture(e.pointerId);
    start = { x: e.clientX, y: e.clientY };
  });
  function dragArea(e) {
    if (e.pointerType === "touch") {
      const dx = Math.abs(e.clientX - start.x), dy = Math.abs(e.clientY - start.y);
      if (!start.gesture && Math.max(dx, dy) >= 8) start.gesture = dx < 8 && dy > dx * 3 ? "scroll" : "draw";
      if (start.gesture === "scroll") {
        scrollBy({ top: start.y - e.clientY, behavior: "instant" });
        start.y = e.clientY;
        box.hidden = true;
        return;
      }
    }
    const r = rectOf(start, { x: e.clientX, y: e.clientY });
    box.hidden = Math.max(r.width, r.height) < 6;
    place(box, r);
  }
  function pick(e) {
    if (start.gesture === "scroll") { start = null; return; }
    let r = rectOf(start, { x: e.clientX, y: e.clientY });
    const point = r.width < 6 && r.height < 6 ? { x: e.clientX, y: e.clientY } : null;
    start = null;
    // Drawn over nothing in particular: a thin line. Keep drawing.
    if (!point && (r.width < 6 || r.height < 6)) { box.hidden = true; setTimeout(releasePage); return; }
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
    composeSelection(r, target, point);
  }
  draw.addEventListener("pointermove", (e) => { if (!e.isPrimary) return; if (start) dragArea(e); else aimAt(e); });
  draw.addEventListener("pointerup", (e) => { if (e.isPrimary && start) pick(e); });
  draw.addEventListener("pointercancel", () => { start = null; box.hidden = true; });

  // Where a mouse hovers, the layer lets the pointer through until the press (.draw in the styles), so a chart's
  // tooltip or a menu that opens on hover can be opened and commented on. The press is Drop's: the page hears none of
  // it, and until the note closes it hears no pointer or focus either, so what the hover opened stays as the screenshot
  // has it.
  const FRAMES = "iframe, frame, embed, object";
  const HELD = ["pointerdown", "pointerup", "pointermove", "pointerover", "pointerout", "pointerenter", "pointerleave", "pointercancel",
    "mousedown", "mouseup", "mousemove", "mouseover", "mouseout", "mouseenter", "mouseleave", "touchstart", "touchmove", "touchend", "touchcancel",
    "focus", "blur", "focusin", "focusout"];
  const onPage = (e) => e.isTrusted && !e.composedPath().includes(host);
  ${HOVER_LEAVE}
  // Released after the event that ended the press, so the page hears none of its tail.
  function releasePage() {
    const was = hold;
    hold = null;
    if (!was || !was.at) return;
    if (was.at === "out") leaveHover(was.over, null, -1, -1);
    else leaveHover(was.over, elementAt(was.at.x, was.at.y), was.at.x, was.at.y);
  }
  // The outline of what a click would comment on. A frame keeps the pointer's events to itself, so over one the layer
  // takes the pointer again.
  function aimAt(e) {
    const el = elementAt(e.clientX, e.clientY);
    let inner = el;
    for (let next; inner.shadowRoot && (next = inner.shadowRoot.elementsFromPoint(e.clientX, e.clientY).find((node) => inner.shadowRoot.contains(node)));) inner = next;
    draw.classList.toggle("cover", inner.matches(FRAMES));
    aim.hidden = el === document.body;
    place(aim, el.getBoundingClientRect());
  }
  // The click that ends a pick is Drop's too: it follows no link, and it doesn't dismiss the note it just opened.
  let picked = false;
  addEventListener("pointerdown", (e) => {
    picked = false;
    if (!onPage(e)) return;
    // A press on the page while the note is open ends the hold: the page hears this press whole.
    if (draw.hidden) { if (e.isTrusted) releasePage(); return; }
    if (e.button !== 0) return;
    hold = { over: Array.from(document.querySelectorAll(":hover")), at: null };
    aim.hidden = true;
    start = { x: e.clientX, y: e.clientY };
  }, true);
  // A drag that began on the page goes on over Drop's own note, and can end there.
  for (const type of ["pointermove", "pointerover"]) {
    addEventListener(type, (e) => {
      if (hold && e.isTrusted && type === "pointermove") hold.at = { x: e.clientX, y: e.clientY };
      if (draw.hidden || !e.isTrusted) return;
      if (start && hold) dragArea(e);
      else if (onPage(e)) aimAt(e);
      else aim.hidden = true;
    }, true);
  }
  addEventListener("pointerout", (e) => {
    if (e.relatedTarget) return;
    aim.hidden = true;
    if (hold && e.isTrusted) hold.at = "out";
  }, true);
  addEventListener("pointerup", (e) => { if (start && hold && e.isTrusted) { picked = true; pick(e); } }, true);
  addEventListener("pointercancel", (e) => { if (start && hold && e.isTrusted) { start = null; box.hidden = true; setTimeout(releasePage); } }, true);
  addEventListener("click", (e) => {
    if (!picked || !e.isTrusted) return;
    picked = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  // The other buttons do nothing while picking, as when the layer covered the page: a middle click opens no link and
  // moves no focus.
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "auxclick", "contextmenu"]) {
    addEventListener(type, (e) => {
      if (draw.hidden || !e.button || !onPage(e)) return;
      if (type === "mousedown" || type === "auxclick") e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  }
  // The window's own focus and blur (another tab, another app) are not the pointer's, so they pass.
  for (const type of HELD) {
    addEventListener(type, (e) => {
      if (!hold || e.target === window || !onPage(e)) return;
      // The press takes no focus from the page and selects none of its text.
      if (type === "mousedown" && start) e.preventDefault();
      // Drop's listener for the others' view of this pointer is added after this one, which would stop it.
      if (type === "pointermove") pointerMoved(e);
      e.stopImmediatePropagation();
    }, { capture: true, passive: type.startsWith("touch") });
  }
  function composeSelection(r, target, point) {
    // The screenshot is of this moment, so it still matches the box if the reviewer scrolls while writing.
    ${
      page
        ? "compose(r, target, point, capture().catch(() => null));"
        : String.raw`
    const matches = sameView(target);
    compose(r, target, point, captureInView(matches, capture), capture, matches);`
    }
  }
  // Where a point sits in an element's box, in thousandths.
  const spotIn = (er, at) => ({ x: er.width ? clamp(((at.x - er.left) / er.width) * 1000) : 0, y: er.height ? clamp(((at.y - er.top) / er.height) * 1000) : 0 });

  // The note for an area: point is a click's spot, or null for a box or strokes, whose pin goes on its corner.
  function compose(r, target, point, shot, retake, matches, held) {
    const er = held ? held.rect : target.getBoundingClientRect();
    const { selector, imageKey, label } = held || { selector: pathOf(target), imageKey: commentTargets.imageKey(target), label: describe(target) };
    const pinAt = point || { x: r.left, y: r.top };
    const spot = spotIn(er, pinAt);
    const anchor = point ? { left: point.x, right: point.x, top: point.y, bottom: point.y } : r;
    area = { rect: r, anchor, viewport: { width: innerWidth, height: innerHeight }, selector, imageKey, label, spot, boxed: !point && !held };
    ${
      page
        ? "previewShot(area, shot);"
        : String.raw`
    area.retake = retake;
    area.sameView = matches;
    trackScreenshot(area, shot);`
    }
    showComposer();
  }
  function showComposer() {
    ${page ? "" : 'captureNote.hidden = true; nameButton(send, "Send");'}
    newBox.note.placeholder = area.wholePage ? "Comment on the whole page" : ${JSON.stringify(commentPlaceholder({ pin: true }))};
    pop.hidden = false;
    placeDraft();
    if (!area.pick || matchMedia("(pointer: fine)").matches) newBox.note.focus({ preventScroll: true });
    layout();
  }
  function positionComposer(rect) {
    const docked = !rect && Boolean(area && area.pick);
    pop.classList.toggle("docked", docked);
    pop.style.bottom = docked ? Math.max(16, barClear) + "px" : "";
    if (!rect) {
      pop.classList.remove("above");
      pop.style.left = (innerWidth - pop.offsetWidth) / 2 + "px";
      pop.style.top = docked ? "auto" : (innerHeight - pop.offsetHeight) / 2 + "px";
      return;
    }
    const place = placeCard({
      kind: "composer", anchor: { attach: "text", rect },
      size: { width: pop.offsetWidth, height: pop.offsetHeight },
      viewport: { width: innerWidth, height: innerHeight - barClear },
    });
    pop.classList.toggle("above", place.corner.startsWith("bottom"));
    pop.style.left = place.left + "px";
    pop.style.top = place.top + "px";
  }

  // ---- Highlighting: a marker, a pen, and arrows on a screenshot of the page ----

  ${INK}
  const TIPS = ${JSON.stringify(MARK_TIPS)}, COLORS = ${JSON.stringify(MARK_COLORS)}, DOTS = [5, 8, 11, 15];
  const tip = { name: "marker", color: "pink", sizes: { marker: 1, pen: 1, arrow: 1, text: 1 } };
  const penNow = () => ({ tool: tip.name, color: COLORS[tip.color], width: TIPS[tip.name].sizes[tip.sizes[tip.name]] });
  tools.querySelectorAll("[data-color]").forEach((button) => { button.firstChild.style.background = COLORS[button.dataset.color]; });

  // Use the same pens on the captured pixels. Neither scrolling the site nor editing changes the pin's target.
  draftPreview.onclick = () => {
    if (busy) return;
    editor.showModal();
    const stage = $(".editor-stage", editor).getBoundingClientRect(), pad = 16;
    const scale = Math.min((stage.width - pad * 2) / thumb.naturalWidth, (stage.height - pad * 2) / thumb.naturalHeight);
    const width = thumb.naturalWidth * scale, height = thumb.naturalHeight * scale;
    const left = stage.left + (stage.width - width) / 2, top = stage.top + (stage.height - height) / 2;
    editorNote.value = newBox.note.value;
    frozen.src = thumb.src;
    place(frozen, { left, top, width, height });
    const { ox, oy, ow, oh } = areaFields(area);
    place($(".selection", editor), { left: left + ox * width / 1000, top: top + oy * height / 1000, width: ow * width / 1000, height: oh * height / 1000 });
    // Marks from Highlight are already baked into the screenshot. Only new strokes belong to this edit.
    strokes = [];
    ink.replaceChildren();
    inked.style.translate = "";
    paint.appendChild(inked);
    editor.append(paint, pill);
    place(paint, { left, top, width, height });
    bar.hidden = true;
    tools.hidden = paint.hidden = inked.hidden = pill.hidden = false;
    paintTools();
    $("[data-tip][aria-pressed=true]", tools).focus();
  };
  function closeEditor() {
    editor.close();
    forgetStroke();
    frozen.removeAttribute("src");
    paint.removeAttribute("style");
    paint.hidden = inked.hidden = tools.hidden = pill.hidden = true;
    bar.hidden = false;
    ink.replaceChildren();
    strokes = [];
    box.before(inked);
    box.after(paint);
    $(".ui").appendChild(pill);
    draftPreview.focus({ preventScroll: true });
  }
  // Leaving the editor any way but Cancel keeps what was drawn: it goes onto the screenshot, as Done does.
  const dismissEditor = () => (strokes.length || typingLabel() ? finishMark() : closeEditor());
  const editorNote = $(".editor-aside textarea", editor);
  editor.oncancel = (e) => { e.preventDefault(); dismissEditor(); };
  editor.addEventListener("click", (e) => { if (e.target === editor) dismissEditor(); });
  $(".editor-x", editor).addEventListener("click", dismissEditor);
  editorNote.addEventListener("input", () => {
    newBox.note.value = editorNote.value;
    newBox.note.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const sendFromEditor = (e) => { dismissEditor(); newBox.submit(e); };
  $("[data-act=editor-send]", editor).addEventListener("click", sendFromEditor);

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

  forgetStroke = takeStrokes(paint, ink, ({ clientX: x, clientY: y }) => {
    if (editor.open) return penNow();
    const el = anchorFor(x, y, x, y, host);
    return { ...penNow(), target: strokeTarget(el, el, null, describe) };
  }, (s) => {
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
  async function withInk(picture, list, bounds) {
    const image = await createImageBitmap(picture), k = image.width / (bounds ? bounds.width : innerWidth);
    const canvas = document.createElement("canvas");
    canvas.width = image.width; canvas.height = image.height;
    const g = canvas.getContext("2d");
    g.drawImage(image, 0, 0);
    image.close();
    g.scale(k, k);
    if (bounds) g.translate(-bounds.left, -bounds.top);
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
    if (editor.open) {
      const bounds = frozen.getBoundingClientRect(), edits = strokes, original = area.shot;
      closeEditor();
      newBox.draft.reset();
      const draft = area;
      previewShot(draft, original.then(async (taken) => {
        const marked = await withInk(taken, edits, bounds).catch(() => taken);
        if (marked === taken && draft === area) newBox.show("Couldn't save the drawing. The previous screenshot is still attached.");
        return marked;
      }));
      newBox.note.focus({ preventScroll: true });
      return;
    }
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
    const held = heldTarget(list, r.left, r.top, r.right, r.bottom);
    const inkShot = (pending) => pending.then((taken) => taken && withInk(taken, list).catch(() => taken));
    ${
      page
        ? "compose(r, target, null, inkShot(picture), undefined, undefined, held);"
        : String.raw`
    const originalView = inkView, targetView = sameView(target);
    const matches = () => originalView() && targetView();
    // A retry takes a fresh screenshot, which may now show a different slide at the same coordinates.
    const canRetake = () => matches() && (!held || (pathOf(target) === held.selector && commentTargets.imageKey(target) === held.imageKey));
    compose(r, target, null, inkShot(matches() ? picture : Promise.resolve(null)), () => inkShot(capture()), canRetake, held);`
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
    else if (button.dataset.act === "cancel") editor.open ? closeEditor() : cancel();
    else if (button.dataset.act === "done") finishMark();
  });

  addEventListener("keydown", (e) => {
    if (zoom.open) {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); void zoomOut(); }
      return;
    }
    if (e.key === "Escape" && !e.isComposing && moreOpen()) {
      e.preventDefault(); e.stopPropagation(); moreMenu.hidePopover(); moreButton.focus({ preventScroll: true }); return;
    }
    // While someone draws, the tips' keys, [ and ] for the size, Undo, Enter, and Esc are Highlight's, not the page's.
    if (!paint.hidden) {
      // The comment beside the screenshot types like any field; only Esc and ⌘Enter are the editor's.
      if (editor.open && root.activeElement === editorNote) {
        e.stopPropagation();
        if (e.key === "Escape") { e.preventDefault(); dismissEditor(); }
        else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); sendFromEditor(e); }
        return;
      }
      // A label being typed takes the keys, but ⌘Enter puts it down and sends, and ⌘K opens Drop's palette.
      if (typingLabel()) {
        if (paletteToDrop(e)) return e.stopPropagation();
        return labelKey(e, finishMark);
      }
      if (editor.open && (e.key === "Enter" || e.key === " ") && tools.contains(root.activeElement)) return;
      // The screenshot and strokes use viewport coordinates, so native scroll keys must also stay here.
      if (/^( |ArrowUp|ArrowDown|ArrowLeft|ArrowRight|PageUp|PageDown|Home|End)$/.test(e.key)) {
        e.preventDefault(); e.stopPropagation(); return;
      }
      const key = e.key.toLowerCase(), command = e.metaKey || e.ctrlKey;
      const named = Object.keys(TIPS).find((name) => TIPS[name].key.toLowerCase() === key);
      if (e.key === "Escape") editor.open ? dismissEditor() : cancel();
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
    if (e.key !== "Escape" || busy || e.isComposing || $("#copy-options:popover-open")) return;
    if (!gauge.hidden) { e.preventDefault(); e.stopPropagation(); unpickOrStop(); }
    else if (!draw.hidden || !pop.hidden) { e.preventDefault(); e.stopPropagation(); cancel(); }
    else if (step >= 0 && (e.target === host || e.target === document.body) && !siteInTopLayer()) { e.preventDefault(); e.stopPropagation(); finishTour(); }
    else if (!thread.hidden) {
      e.stopPropagation();
      if (fromList) openList(listOnly, openN);
      else closeThread();
    }
    else if (!list.hidden) { e.stopPropagation(); list.hidden = true; focusComments(); }
    else if (!folderList.hidden) {
      e.stopPropagation();
      if (root.activeElement && folderList.contains(root.activeElement)) focusFolder();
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
    actions.update();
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
  addEventListener("scroll", () => { aim.hidden = true; if (!gauge.hidden) redrawGauge(); }, { capture: true, passive: true });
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
  // Site fields can be inside closed shadow roots, so only use shortcuts on the bare page or in Drop's own controls. A press is
  // typing when anything on its way is a field, an editor (contenteditable, a textbox role), or the page is in design mode.
  const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=textbox], [role=searchbox], [role=combobox]";
  const typing = (node) => node instanceof Element && (node.isContentEditable || Boolean(node.closest(EDITABLE)));
  const typingIn = (event) => document.designMode === "on" || typing(root.activeElement) || event.composedPath().some(typing);
  const canUsePillKey = (action) => paint.hidden && draw.hidden && pop.hidden && !zoom.open && (!busy || action.id === "measure");
  function pillKey(event) {
    if ((trustedOnly && !event.isTrusted) || (gauge.hidden && sitePointers.size)) return;
    const action = actions.shortcut(event);
    if (!action || !canUsePillKey(action) || typingIn(event)) return;
    const run = () => {
      if (moreOpen()) moreMenu.hidePopover();
      action.press();
    };
    if (event.currentTarget === host) {
      if (!root.activeElement) return;
      event.preventDefault();
      return run();
    }
    if (event.target !== document.documentElement && (event.target !== document.body || document.body.matches(":focus-within"))) return;
    const off = gauge.hidden;
    setTimeout(() => {
      if (!event.defaultPrevented && !signal.aborted && canUsePillKey(action) && gauge.hidden === off) run();
    }, 0);
  }
  addEventListener("keydown", pillKey);

  ${page ? PAGE_CAPTURE : EXTENSION_CAPTURE}
  // Each comment's screenshot; cancel() stops the one still being drawn for a comment that's gone.
  let captureRun = 0;
  const capture = () => { const run = ++captureRun; return captureViewport(${page ? "host, " : ""}() => run !== captureRun); };

  async function ensureToken(changeDestination) {
    if (session) return;
    await connect(changeDestination);
    void refresh();
  }

  function toggleList() {
    if (sending) return say("Sending your comment…");
    if (!list.hidden && !listOnly) { list.hidden = true; return; }
    if (threads.length === 1 && !historical(threads[0])) visit(threads[0], false);
    else openList();
  }
  // A swipe begins with a press too. Only a completed click dismisses a comment card.
  addEventListener("click", (e) => {
    if (!e.isTrusted || e.button !== 0 || e.composedPath().includes(host)) return;
    if (!pop.hidden && !busy) cancel(false);
    if (!thread.hidden) closeThread();
    list.hidden = true;
  }, true);
  addEventListener("pointerdown", (e) => {
    if (e.composedPath().includes(host)) return;
    closeFolderList();
  }, true);
  // Pressed while the comments are hidden, like any mode the pill has on.
  function togglePins() {
    pinsShown = !pinsShown;
    layout();
    actions.update();
  }
  historyToggle.addEventListener("click", () => {
    historyToggle.ariaExpanded = String(historyToggle.ariaExpanded !== "true");
    renderList();
    $(".done", list)?.scrollIntoView({ block: "nearest" });
    markSeen();
  });

  $("[data-act=resolve]", thread).addEventListener("click", async () => {
    const item = threads.find((t) => t.n === openN);
    if (!item || busy) return;
    busy = true;
    try {
      await checked(hostCall(api + "/" + item.n, "PATCH", { resolved: !item.resolved }));
      item.resolved = !item.resolved;
      commented();
      if (item.resolved) closeThread();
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
      const path = api + "/" + item.n + "/replies", files = replyBox.files();
      const text = body.slice(0, 4000);
      const requestId = replyBox.draft.requestId(${page ? "session" : "drop, bridge.connection"}, targetId, path, text, ...files);
      const data = { body: text, requestId };
      await checked(files.length ? hostUpload(path, data, files.map(imageFile)) : hostCall(path, "POST", data));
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

  async function postComment(data, files, current) {
    const response = await newBox.draft.send({
      signal, current,
      post: () => hostUpload(api, data, files),
      lookup: () => landed(data.page, data.requestId),
      waiting() {
        unsend();
        newBox.show("Can't reach Drop. Trying again…");
      },
    });
    if (!response?.ok && !current()) throw new Error("The review session changed. Check the destination before sending again.");
    if (!response) throw new Error("Couldn't reach Drop. Your comment is still here: press Send to try again.");
    const answer = await response.json().catch(() => ({}));
    if (response.status === 401) { save(null); throw new Error("Your review session ended. Press Send to connect again."); }
    if (!response.ok) throw new Error(answer.message || "Drop didn't take the comment.");
    return answer;
  }

  async function landed(page, requestId) {
    try {
      const response = await hostList(page, false);
      if (response.status === 401) return response;
      if (!response.ok) return undefined;
      const answer = await response.json();
      if (!Array.isArray(answer.threads)) return undefined;
      const found = answer.threads.find((item) => item.requestId === requestId);
      return found ? Response.json({ n: found.n }) : null;
    } catch (e) {
      return undefined;
    }
  }

  // The note's pin, drawn as soon as it's sent. Keyed 0 until Drop gives it a number; it takes no clicks meanwhile.
  function showSending(data) {
    sending = {
      n: 0, requestId: data.requestId, body: data.body, author: { name: authorName() || "You", image: null },
      createdAt: Date.now(), resolved: false, mine: true, canResolve: false, page: pageKey(),
      element: data.selector ? { selector: data.selector, imageKey: data.imageKey, label: data.label || null } : null, spot: data.spot,
      box: { ox: data.ox, oy: data.oy, ow: data.ow, oh: data.oh }, fields: data.fields, screenshot: null, images: [], replies: [],
    };
    elementFor.delete(0);
    sendingBox = !box.hidden;
    pop.hidden = true; box.hidden = true; draw.hidden = true; pill.hidden = bar.hidden = false;
    releasePage();
    threads = [sending].concat(threads);
    render();
    actions.update();
    focusComments();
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
    pop.hidden = false; box.hidden = !sendingBox; draw.hidden = !area?.pick; pill.hidden = true;
    render();
    newBox.note.focus({ preventScroll: true });
  }

  function environment() {
    const buildMeta = document.querySelector('meta[name="${buildMetaName}"]')?.content;
    return {
      viewport: { width: innerWidth, height: innerHeight }, devicePixelRatio, userAgent: navigator.userAgent.slice(0, 512),
      ...(buildMeta && buildMeta.length <= 512 ? { buildMeta } : {}),
    };
  }
  async function markedFiles(shot, box) {
    try {
      const blob = await highlightedScreenshot(await createImageBitmap(shot), box, { type: "image/webp", quality: 0.85 });
      return blob.size <= MAX_IMAGE_BYTES ? [{ field: "marked", blob, name: "screenshot-marked" }] : [];
    } catch (e) {
      return [];
    }
  }

  function areaFields(area) {
    const r = area.rect, w = area.viewport.width, h = area.viewport.height;
    const at = (value, size) => clamp((value / size) * 1000);
    const ox = at(r.left, w), oy = at(r.top, h);
    return {
      selector: area.selector.slice(0, 2000), imageKey: area.imageKey, label: area.label.slice(0, 200), spot: area.spot,
      ox, oy, ow: Math.max(1, Math.min(1000 - ox, at(r.right, w) - ox)), oh: Math.max(1, Math.min(1000 - oy, at(r.bottom, h) - oy)),
      viewport: { width: w, height: h },
    };
  }

  pop.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!newBox.sendable()) return;
    const body = newBox.note.value.trim();
    if (!body || busy || !area) return;
    const unfilled = newFields.missing();
    if (unfilled.length) return newBox.show("Fill in " + unfilled.join(", ") + ".");
    busy = true; send.disabled = true; newBox.note.readOnly = true; nameButton(send, "Sending…"); newBox.show("");
    try {
      ${
        page
          ? ""
          : String.raw`
      if (bridge.commentError) throw new Error(bridge.commentError);
      const draft = area, withoutScreenshot = draft.wholePage || draft.noScreenshot;
      const shot = await draft.shot;
      if (area !== draft || (!shot && !withoutScreenshot)) return;`
      }
      // After a session ended, this click opens the popup again and the note is kept.
      await ensureToken(true);
      ${page ? "await loadFields();" : ""}
      if (newFields.missing().length) throw new Error("Fill in " + newFields.missing().join(", ") + ".");
      if (area.wholePage && !(${allowsWholePage})) throw new Error("This Drop doesn't support whole-page comments.");
      const data = {
        body: body.slice(0, 4000), page: reviewLocation().path,
        ...newFields.values(),
        ...(area.wholePage ? { kind: "page" } : areaFields(area)),
      };
      // The screenshot may still be drawing; the pin doesn't wait for it, or for Drop.
      const from = pageKey(), boxed = area.boxed;
      const submittedSession = session, submittedTarget = targetId, submittedArea = area;
      const current = () => session === submittedSession && targetId === submittedTarget && area === submittedArea;
      const attached = newBox.files();
      data.requestId = newBox.draft.requestId(${page ? "session, targetId, area" : "drop, bridge.connection, targetId, area.rect"}, JSON.stringify(data), ...attached);
      data.environment = environment();
      showSending(data);
      ${page ? "const shot = await area.shot;" : ""}
      const shots = shot ? [{ field: "screenshot", blob: shot, name: "screenshot" }, ...(boxed ? await markedFiles(shot, data) : [])] : [];
      const files = shots.concat(attached.map(imageFile));
      const answer = await postComment(data, files, current);
      const sameSession = session && session === submittedSession && targetId === submittedTarget;
      const saved = sameSession && from === pageKey() && answer.thread?.n === answer.n ? answer.thread : null;
      forgetSending();
      if (saved) { reads++; threads = [saved].concat(threads.filter((item) => item.n !== saved.n)); }
      commented();
      newBox.reset();
      newFields.reset();
      cancel();
      // A resend that found the earlier submission answers its number only.
      render();
      const pin = saved && pinFor.get(saved.n);
      const bounds = pin && !pinLayer.hidden && !pin.hidden && pin.getBoundingClientRect();
      const visiblePin = bounds && bounds.right > 0 && bounds.left < innerWidth && bounds.bottom > 0 && bounds.top < innerHeight;
      const missingShot = !${page} && !shot && data.kind !== "page";
      if (!visiblePin || missingShot) say("Sent as #" + answer.n + (!missingShot ? ". " : " without a screenshot. To include one next time, open Drop from the toolbar button. "), true);
      if (!saved) void refresh();
    } catch (error) {
      unsend();
      newBox.show((error && error.message) || "Couldn't reach Drop.");
    } finally {
      busy = false; newBox.note.readOnly = false; newFields.paint(); nameButton(send, ${page ? '"Send"' : 'area?.noScreenshot ? "Send without screenshot" : "Send"'});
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
    ${
      page
        ? ""
        : `bridge.pageChanged?.();
    if (signal.aborted) return;`
    }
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
      if (signal.aborted) return;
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
    const wasSharing = current.sharePointer;
    current.sharePointer = false;
    for (const person of people) {
      if (person.id === me) continue;
      const state = states.get(person.clientId) || {};
      if (state.active === false) continue;
      const typing = state.at === here && state.typing;
      const draft = typing && typing.spot;
      const target = typing && Number.isInteger(typing.thread) ? { thread: typing.thread } : draft && typeof draft.selector === "string" ? { selector: draft.selector } : null;
      if (!others.has(person.id) || target) others.set(person.id, { ...person, target });
      if (state.at !== here) continue;
      current.sharePointer = true;
      if (!cursorsShown && !draft) continue;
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
      if (!list.hidden) renderList();
      schedule();
    }
    if (wasSharing && !current.sharePointer) pointerLeft();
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
      const face = avatar(person, el(person.target ? "button" : "span", "face"), 1);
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
    if (!presence?.sharePointer || e.pointerType === "touch") return;
    pointerAt = { x: e.clientX, y: e.clientY };
    const wait = 50 - (Date.now() - pointerSent);
    if (wait <= 0) sendPointer();
    else if (!pointerTimer) pointerTimer = setTimeout(sendPointer, wait);
  }
  function sendPointer() {
    pointerTimer = 0;
    if (!presence?.sharePointer || !pointerAt) return;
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
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { lastInput = Date.now(); if (hasActiveLayout()) schedule(); } checkActive(); }, { signal });

  // Pins follow their elements: on scroll anywhere, on resize, and when the page changes under them.
  const hasActiveLayout = () => threads.some((item) => !item.resolved) || openN !== null || hoverN !== null || !list.hidden || Boolean(sending) || step >= 0 || !inked.hidden;
  const scheduleIfActive = () => { if (hasActiveLayout()) schedule(); };
  addEventListener("scroll", scheduleIfActive, { capture: true, passive: true });
  addEventListener("resize", scheduleIfActive, { passive: true });
  const OBSERVED_ATTRIBUTES = ["class", "style", "hidden", "open", "id", ...commentTargets.attributes];
  let mutateTimer = 0;
  const observer = new MutationObserver((records) => {
    if (!hasActiveLayout()) return;
    const changes = records.filter((record) => host !== record.target && !host.contains(record.target));
    if (!changes.length) return;
    const labels = new Set();
    let children = false, views = false;
    for (const record of changes) {
      if (record.type === "childList") {
        children = true;
        views ||= [...record.addedNodes, ...record.removedNodes].some((node) => node.nodeType === Node.ELEMENT_NODE);
      } else if (commentTargets.attributes.includes(record.attributeName)) views = true;
      if (record.type !== "attributes" || record.attributeName === "alt") {
        for (let node = record.target; node && !labels.has(node); node = node.parentNode) labels.add(node);
      }
    }
    for (const [n, known] of elementFor)
      if (labels.has(known.el) || (known.dynamic && (views || (children && !known.el)))) elementFor.delete(n);
    changedAt = performance.now();
    if (document.visibilityState === "hidden") return;
    if (!mutateTimer) {
      mutateTimer = setTimeout(() => {
        mutateTimer = 0;
        if (hasActiveLayout() && document.visibilityState !== "hidden") schedule();
      }, 50);
    }
  });
  observer.observe(document.documentElement, { childList: true, characterData: true, attributes: true, subtree: true, attributeFilter: OBSERVED_ATTRIBUTES });
  // A single-page app changes the address without a load: each new page has its own threads.
  every(() => {
    syncPresencePage();
    if (session && pageKey() !== here) {
      closeThread(); elementFor.clear(); void refresh();
    }
    else if (document.visibilityState !== "hidden" && hasActiveLayout()) schedule();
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
  function reportLocation() {
    const build = document.querySelector('meta[name="${buildMetaName}"]')?.content;
    parent.postMessage({ __drop: true, type: "location", path: reviewPath(), build }, drop);
  }
  function paletteToDrop(e) {
    if (!inDrop || !paletteKey(e)) return false;
    e.preventDefault();
    parent.postMessage({ __drop: true, type: "key", key: "meta_k" }, drop);
    return true;
  }
  addEventListener("keydown", paletteToDrop);
  // The toolbar's own fields stop their keys at its element (below), so they pass ⌘K on from there.
  host.addEventListener("keydown", paletteToDrop);
  host.addEventListener("keydown", pillKey);
  addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== parent || e.origin !== drop || !m || m.__drop !== true) return;
    if (m.type === "scroll-by" && inDrop && paint.hidden && Number.isFinite(m.delta)) scrollBy(0, m.delta);
    if (m.type === "scroll-key") keyScroll(m.key, m.shift === true);
    // Drop's own box over the frame: the element under it, named as a box drawn here would be (see compose).
    if (m.type === "describe" && inDrop) {
      const { left, top, right, bottom } = m.rect;
      const target = anchorFor(left, top, right, bottom, host);
      parent.postMessage({
        __drop: true, type: "described", id: m.id, selector: pathOf(target).slice(0, 2000), imageKey: commentTargets.imageKey(target),
        label: describe(target).slice(0, 200), spot: spotIn(target.getBoundingClientRect(), { x: left, y: top }),
      }, drop);
    }
    if (m.type === "hello" && !inDrop) {
      inDrop = true;
      paintFolder();
      reportLocation();
      navigation.addEventListener("currententrychange", reportLocation, { signal });
    }
    if (m.type === "hello") {
      clearDropBar(m.bar);
      if (dropAgent !== (m.agent === true)) { dropAgent = m.agent === true; actions.update(); }
    }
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
    cropResize.disconnect();
    leavePresence();
    cursors.set([]);
    captureRun++;
    clearTimeout(toastTimer); clearTimeout(pointerTimer); clearTimeout(mutateTimer);
    cancelAnimationFrame(frame); cancelAnimationFrame(gaugeFrame);
    imageUrls.forEach((loading) => loading.then((url) => URL.revokeObjectURL(url), () => {}));
    imageUrls.clear();
    host.remove();
    window.__dropReview = false;
  });
  ${page ? `addEventListener("drop-review:yield", () => life.abort());` : `bridge.signal.addEventListener("abort", () => life.abort(), { once: true });`}
  document.documentElement.appendChild(host);
  function beginReview() {
    void refresh();
    const index = tourLink.get("step");
    if (hasTour && session && /^\d+$/.test(index)) void startTour(Number(index), true);
    else if (!hasTour && session) void findTour();
  }
  ${page ? "beginReview();" : "render(); restoreDraft(); newFields.load(selectedTarget()?.fields); void resume().then(beginReview);"}
})();`
}

export const REVIEW_SCRIPT = reviewScript({ host: "page" })
