import { domToCanvas } from "modern-screenshot"
import * as v from "valibot"
import { createCommentTargets } from "vite-hub/comments/anchor"
import { measureColors } from "../../shared/measure"
import { createMoveTool, MOVE_CSS, type MoveEntry, type MoveState } from "../../app/lib/move"
import { formatMoveChange, MOVE_GUIDE, MoveChangeSchema, ordinal, type MoveChange } from "../../shared/move-change"

/**
 * The Move spike on a sample page, as one HTML file. The tool is app/lib/move.ts as Drop would embed it. This file
 * stands in for what Drop's viewer would own: the tool switch, the list of changes with their before and after
 * pictures and notes, and the text an agent would read through read_drop.
 */
const CSS = `
:host{all:initial;position:fixed;inset:0;z-index:2147483646;pointer-events:none;${measureColors(false)};color:var(--ink);font:13px/18px ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
*{box-sizing:border-box}
button{all:unset;box-sizing:border-box;cursor:pointer}button:disabled{opacity:.35;cursor:default}
button:focus-visible,textarea:focus-visible,summary:focus-visible{outline:2px solid var(--hi);outline-offset:1px}
svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.dock{position:fixed;left:50%;top:12px;translate:-50% 0;display:flex;flex-direction:column-reverse;align-items:center;gap:8px;transition:translate 220ms cubic-bezier(.645,.045,.355,1)}
:host([data-open]) .dock{translate:calc(-50% - min(208px,50vw - 50%)) 0}
.pill{display:flex;align-items:center;gap:2px;padding:4px;border-radius:12px;background:var(--sf);box-shadow:var(--float);pointer-events:auto;user-select:none;white-space:nowrap}
.pill i{width:1px;height:18px;margin:0 4px;background:color-mix(in oklab,var(--ink) 12%,transparent)}
.pill button{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:32px;height:32px;padding:0 8px;border-radius:8px;font-weight:500;transition:scale 150ms ease-out}
.pill button::before{content:"";position:absolute;inset:-6px 0}
.pill button:not(:disabled):active{scale:.97}
.pill button[aria-pressed=true]{background:var(--ink);color:var(--sf)}
.pill .review{padding:0 10px}.pill .review b{min-width:18px;padding:0 5px;border-radius:99px;background:var(--hi-fill);color:#fff;font:600 11px/18px ui-sans-serif,system-ui,sans-serif;font-variant-numeric:tabular-nums;text-align:center}
.pill .review b:empty{display:none}
kbd{padding:0 4px;border-radius:4px;background:color-mix(in oklab,currentColor 12%,transparent);font:500 11px/16px ui-monospace,SFMono-Regular,Menlo,monospace}
.coach{max-width:calc(100vw - 24px);padding:6px 10px;border-radius:9px;background:var(--ink);color:var(--sf);font-size:12px;text-align:center;text-wrap:balance;transition:opacity 200ms ease-out}
.coach[hidden]{display:block;opacity:0;visibility:hidden}
.panel{position:fixed;top:8px;right:8px;bottom:8px;width:min(400px,100vw - 16px);display:flex;flex-direction:column;border-radius:14px;background:var(--sf);box-shadow:var(--float);pointer-events:auto;translate:calc(100% + 16px) 0;visibility:hidden;transition:translate 220ms cubic-bezier(.645,.045,.355,1),visibility 0s 220ms}
:host([data-open]) .panel{translate:0 0;visibility:visible;transition-delay:0s}
.panel header{display:flex;align-items:center;gap:8px;padding:12px 12px 10px 16px;font-weight:600;font-size:14px}
.panel header span{margin-right:auto}
.icon{display:grid;place-items:center;width:28px;height:28px;border-radius:7px;color:var(--ink-muted)}
.scroll{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:0 12px 12px}
.empty{padding:20px 4px;color:var(--ink-muted)}.empty p{margin:0 0 12px}.empty dl{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;margin:0}.empty dt{color:var(--ink)}.empty dd{margin:0}
ol{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin:0;padding:0;list-style:none}
.card{padding:10px;border-radius:10px;box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--ink) 10%,transparent)}
.card-head{display:flex;align-items:flex-start;gap:8px}
.card-title{flex:1;min-width:0;border-radius:4px;font-weight:500;text-align:left;overflow-wrap:anywhere}
.card code{display:block;margin-top:2px;overflow:hidden;color:var(--ink-muted);font:11px/16px ui-monospace,SFMono-Regular,Menlo,monospace;text-overflow:ellipsis;white-space:nowrap}
.shots{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;margin-top:8px}.shots[data-side]{grid-template-columns:repeat(2,minmax(0,1fr))}
.shots figure{margin:0;padding:6px;border-radius:7px;background:color-mix(in oklab,var(--ink) 5%,transparent)}
.shots figcaption{margin-bottom:4px;color:var(--ink-muted);font-size:11px;line-height:14px}
.shots canvas{display:block;max-width:100%;height:auto;margin:0 auto;border-radius:3px}
.shots .wait{height:56px;border-radius:3px;background:color-mix(in oklab,var(--ink) 6%,transparent)}
textarea{display:block;width:100%;margin-top:8px;padding:6px 8px;border:0;border-radius:7px;background:color-mix(in oklab,var(--ink) 5%,transparent);color:inherit;font:inherit;resize:none;field-sizing:content;min-height:30px}
textarea::placeholder{color:var(--ink-muted)}
.reads{margin-top:14px}.reads h2{margin:0 0 6px;color:var(--ink-muted);font-size:12px;font-weight:500}
pre{margin:0;padding:10px;border-radius:10px;background:color-mix(in oklab,var(--ink) 5%,transparent);font:11.5px/17px ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}
details{margin-top:8px}summary{width:fit-content;border-radius:4px;color:var(--ink-muted);font-size:12px;cursor:pointer}details pre{margin-top:6px}
footer{display:flex;gap:8px;padding:10px 12px 12px;box-shadow:0 -1px 0 color-mix(in oklab,var(--ink) 8%,transparent)}
footer button{height:34px;padding:0 12px;border-radius:8px;font-weight:500;text-align:center;transition:scale 150ms ease-out}footer button:not(:disabled):active{scale:.97}
.primary{flex:1;background:var(--ink);color:var(--sf)}.quiet{box-shadow:inset 0 0 0 1px color-mix(in oklab,var(--ink) 14%,transparent)}
.cover{position:fixed;pointer-events:auto}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@media(hover:hover) and (pointer:fine){.pill button:not(:disabled):not([aria-pressed=true]):hover,.icon:hover,.quiet:hover{background:color-mix(in oklab,var(--ink) 7%,transparent)}.card-title:hover{text-decoration:underline}}
@media(max-width:720px){:host([data-open]) .dock{translate:-50% 0;visibility:hidden}.panel{top:auto;height:min(70vh,560px)}}
@media(prefers-reduced-motion:reduce){.dock,.panel,.coach,button{transition:none!important}}
`
const icon = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`
const UNDO = icon('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>')
const REDO = icon('<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>')
const CLOSE = icon('<path d="M18 6 6 18M6 6l12 12"/>')

const host = document.createElement("drop-move")
const shadow = host.attachShadow({ mode: "open" })
shadow.innerHTML = `<style>${CSS}${MOVE_CSS}</style>
<div class="layer"></div>
<div class="dock">
  <div class="coach" hidden>Click to select. Drag to move it. Double-click to change its text. <kbd>⌫</kbd> deletes.</div>
  <div class="pill" role="toolbar" aria-label="Review tools">
    <button type="button" data-tool="browse" aria-pressed="true">Browse</button>
    <button type="button" data-tool="move" aria-pressed="false">Move <kbd>M</kbd></button>
    <i></i>
    <button type="button" data-do="undo" aria-label="Undo" title="Undo (⌘Z)" disabled>${UNDO}</button>
    <button type="button" data-do="redo" aria-label="Redo" title="Redo (⇧⌘Z)" disabled>${REDO}</button>
    <i></i>
    <button type="button" class="review" data-do="review" aria-expanded="false">Changes <b></b></button>
  </div>
</div>
<aside class="panel" aria-label="Changes">
  <header><span>Changes</span><button type="button" class="icon" data-do="review" aria-label="Close">${CLOSE}</button></header>
  <div class="scroll">
    <div class="empty">
      <p>Nothing changed yet. Switch to Move and rearrange the page: it changes only here, and what you did is written up for the agent.</p>
      <dl>
        <dt>Click</dt><dd>Select an element</dd>
        <dt>Drag</dt><dd>Move it between its siblings or to another container</dd>
        <dt><kbd>⌘</kbd> drag</dt><dd>Drop it inside what is under the pointer</dd>
        <dt><kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd></dt><dd>Move it one place</dd>
        <dt><kbd>⌥</kbd> drag or arrows</dt><dd>Nudge it by pixels</dd>
        <dt>Double-click</dt><dd>Change its text</dd>
        <dt><kbd>⌫</kbd></dt><dd>Delete it</dd>
        <dt><kbd>⇧</kbd> <kbd>↵</kbd></dt><dd>Select the parent, for a whole group</dd>
        <dt><kbd>⌘</kbd> <kbd>Z</kbd></dt><dd>Undo</dd>
      </dl>
    </div>
    <ol></ol>
    <section class="reads" hidden>
      <h2>What the agent reads</h2>
      <pre class="text"></pre>
      <details><summary>As data</summary><pre class="json"></pre></details>
    </section>
  </div>
  <footer hidden>
    <button type="button" class="primary" data-do="copy">Copy for the agent</button>
    <button type="button" class="quiet" data-do="reset">Discard all</button>
  </footer>
</aside>
<div class="sr" role="status"></div>`
document.documentElement.append(host)

const $ = (selector: string) => shadow.querySelector<HTMLElement>(selector)!
const control = (act: string) => shadow.querySelector<HTMLButtonElement>(`[data-do=${act}]`)!
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text })
const status = $(".sr")
const list = $("ol")

const targets = createCommentTargets()
let moving = false
let state: MoveState = { rev: 0, undo: false, redo: false, selected: null }
let entries: MoveEntry[] = []
let shots: {
  rev: number
  before: HTMLCanvasElement
  after: HTMLCanvasElement
  scale: number
  x: number
  y: number
} | null = null
let shooting = 0
const notes = new WeakMap<Element, string>()

const tool = createMoveTool({
  layer: $(".layer"),
  pathOf: (element) => targets.pathOf(element),
  labelOf: targets.labelOf,
  // Drop's own overlay shares the page when this file is opened as a drop.
  isPage: (element) => element !== host && !element.closest("drop-comments, drop-bubble, drop-ins, drop-edit"),
  onChange(next) {
    const edited = next.rev !== state.rev
    state = next
    if (edited) entries = tool.changes()
    render(edited)
  },
  onLeave: () => setMoving(false),
  say: (text) => (status.textContent = text),
})

function setMoving(on: boolean) {
  moving = on
  if (on) tool.start()
  else tool.stop()
  render(false)
}
const isOpen = () => host.hasAttribute("data-open")
function setOpen(on: boolean) {
  host.toggleAttribute("data-open", on)
  render(false)
  if (on) void shoot()
}

const short = (text: string, max = 36) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)
function summary({ target, move, shift, text, removed }: MoveChange) {
  const name = short(target.label)
  if (removed) return `Deleted ${name}`
  const parts = [
    move &&
      (move.from.parent.selector === move.to.parent.selector
        ? `moved from ${ordinal(move.from.index)} to ${ordinal(move.to.index)} of ${move.to.of}`
        : `moved into ${short(move.to.parent.label, 28)}`),
    shift &&
      `nudged ${Math.abs(shift.dx)}px ${shift.dx < 0 ? "left" : "right"}, ${Math.abs(shift.dy)}px ${shift.dy < 0 ? "up" : "down"}`,
    text && `text changed to “${short(text.to, 40)}”`,
  ].filter(Boolean)
  return `${name} ${parts.join(", ")}`
}
/** One comment per change, as read_drop would print them: the lines made from checked fields, then the note. */
function agentText() {
  const blocks = entries.map(({ change, element }, i) => {
    const note = notes.get(element)?.replace(/\s+/g, " ").trim()
    return `${i + 1}. ${formatMoveChange(change).replaceAll("\n", "\n   ")}${note ? `\n   Reviewer's note: ${note}` : ""}`
  })
  const count = `${entries.length} ${entries.length === 1 ? "change" : "changes"}`
  return `${count} made in Move on ${JSON.stringify(document.title)}.\n${MOVE_GUIDE}\n\n${blocks.join("\n\n")}`
}
function writeUp() {
  $(".text").textContent = agentText()
  $(".json").textContent = JSON.stringify(
    entries.map(({ change, element }) => ({ ...change, note: notes.get(element)?.trim() || undefined })),
    null,
    1,
  )
}

function render(edited: boolean) {
  for (const button of shadow.querySelectorAll<HTMLButtonElement>("[data-tool]"))
    button.setAttribute("aria-pressed", String((button.dataset.tool === "move") === moving))
  control("undo").disabled = !state.undo
  control("redo").disabled = !state.redo
  $(".review b").textContent = entries.length ? String(entries.length) : ""
  $(".review").setAttribute("aria-expanded", String(isOpen()))
  $(".coach").hidden = !moving || entries.length > 0 || isOpen()
  if (!edited) return
  $(".empty").hidden = $(".reads").hidden = false
  $(".empty").hidden = entries.length > 0
  $(".reads").hidden = $("footer").hidden = entries.length === 0
  list.replaceChildren(
    ...entries.map(({ change, element }) => {
      const card = make("li", "card")
      const head = make("div", "card-head")
      const title = make("button", "card-title", summary(change))
      title.type = "button"
      title.addEventListener("click", () => {
        if (!moving) setMoving(true)
        if (!change.removed) tool.select(element)
      })
      const what = make("div")
      what.style.cssText = "flex:1;min-width:0"
      what.append(title, make("code", "", change.target.selector))
      const back = make("button", "icon")
      back.type = "button"
      back.innerHTML = UNDO
      back.title = "Put it back"
      back.setAttribute("aria-label", `Put back ${change.target.label}`)
      back.addEventListener("click", () => tool.revert(element))
      head.append(what, back)
      const note = make("textarea")
      note.rows = 1
      note.placeholder = "Add a note for the agent"
      note.setAttribute("aria-label", "Note for the agent")
      note.value = notes.get(element) ?? ""
      note.addEventListener("input", () => {
        notes.set(element, note.value)
        writeUp()
      })
      const ok = v.safeParse(MoveChangeSchema, change).success
      card.append(
        head,
        make("div", "shots"),
        note,
        ...(ok ? [] : [make("code", "", "This change does not fit the schema.")]),
      )
      return card
    }),
  )
  writeUp()
  paint()
  if (isOpen()) void shoot()
}

// ── Before and after pictures ────────────────────────────────────────────────────────────────────────────────────
const page = () => {
  const box = document.body.getBoundingClientRect()
  return { x: box.left + scrollX, y: box.top + scrollY, w: box.width, h: box.height }
}
function crop(from: HTMLCanvasElement, change: MoveChange, which: "before" | "after") {
  const { scale, x, y } = shots!
  const { before, after = before } = change.box
  const pad = 16
  const left = Math.max(x, Math.min(before.x, after.x) - pad),
    top = Math.max(y, Math.min(before.y, after.y) - pad)
  const right = Math.min(x + from.width / scale, Math.max(before.x + before.w, after.x + after.w) + pad)
  const bottom = Math.min(y + from.height / scale, Math.max(before.y + before.h, after.y + after.h) + pad)
  const canvas = make("canvas")
  canvas.width = Math.max(1, Math.round((right - left) * scale))
  canvas.height = Math.max(1, Math.round((bottom - top) * scale))
  canvas.style.width = `${right - left}px`
  const ctx = canvas.getContext("2d")!
  ctx.drawImage(
    from,
    (left - x) * scale,
    (top - y) * scale,
    canvas.width,
    canvas.height,
    0,
    0,
    canvas.width,
    canvas.height,
  )
  const box = which === "before" ? before : change.box.after
  if (box) {
    // Sized so the mark is about 2px wide however far the picture is scaled down to fit the card.
    const shown = Math.min(1, 340 / (right - left))
    ctx.lineWidth = (2 / shown) * scale
    ctx.strokeStyle = "oklch(0.62 0.18 255)"
    if (which === "before") ctx.setLineDash([(6 * ctx.lineWidth) / 2, (4 * ctx.lineWidth) / 2])
    ctx.strokeRect((box.x - left) * scale, (box.y - top) * scale, box.w * scale, box.h * scale)
  }
  return { canvas, wide: (right - left) / (bottom - top) > 1.6 }
}
function paint() {
  const fresh = shots?.rev === state.rev
  entries.forEach(({ change }, i) => {
    const slot = list.children[i]?.querySelector(".shots")
    if (!slot) return
    const figures = (["before", "after"] as const).map((which) => {
      const figure = make("figure")
      figure.append(make("figcaption", "", which === "before" ? "Before" : "After"))
      const picture = fresh ? crop(shots![which], change, which) : null
      figure.append(picture?.canvas ?? make("div", "wait"))
      return { figure, wide: picture?.wide ?? true }
    })
    slot.toggleAttribute("data-side", !figures[0]!.wide)
    slot.replaceChildren(...figures.map(({ figure }) => figure))
  })
}
/**
 * The after picture is the page as it stands. For the before picture the edits come off and go back on, behind the
 * after picture laid over the page, so the reviewer never sees it jump.
 */
async function shoot() {
  if (!entries.length || shots?.rev === state.rev) return
  const run = ++shooting
  await new Promise((resolve) => setTimeout(resolve, 350))
  if (run !== shooting) return
  const rev = state.rev
  const { x, y, w, h } = page()
  const scale = Math.min(devicePixelRatio, 2, Math.sqrt(10e6 / (w * h)))
  const take = () => domToCanvas(document.body, { scale, filter: (node) => node !== host })
  const after = await take()
  if (run !== shooting || rev !== state.rev) return
  const cover = make("canvas", "cover")
  cover.width = after.width
  cover.height = after.height
  cover.getContext("2d")!.drawImage(after, 0, 0)
  cover.style.cssText = `left:${x - scrollX}px;top:${y - scrollY}px;width:${w}px;height:${h}px`
  $(".layer").before(cover)
  const before = await tool.published(take).finally(() => cover.remove())
  shots = { rev, before, after, scale, x, y }
  paint()
}

async function copy(button: HTMLElement) {
  const text = agentText()
  // A drop's frame may not write to the clipboard, so there Drop's viewer does it.
  await navigator.clipboard.writeText(text).catch(() => parent.postMessage({ __drop: true, type: "copy", text }, "*"))
  button.textContent = "Copied"
  setTimeout(() => (button.textContent = "Copy for the agent"), 1600)
}

shadow.addEventListener("click", (event) => {
  const button = (event.target as Element).closest<HTMLElement>("[data-tool], [data-do]")
  if (!button || button.closest(".mv")) return
  if (button.dataset.tool) return setMoving(button.dataset.tool === "move")
  const act = button.dataset.do
  if (act === "undo") tool.undo()
  else if (act === "redo") tool.redo()
  else if (act === "review") setOpen(!isOpen())
  else if (act === "reset") tool.reset()
  else if (act === "copy") void copy(button)
})
addEventListener("keydown", (event) => {
  const from = event.composedPath()[0]
  if (from instanceof HTMLElement && /^(input|textarea|select)$/i.test(from.tagName)) return
  if (event.key.toLowerCase() !== "m" || event.metaKey || event.ctrlKey || event.altKey) return
  event.preventDefault()
  setMoving(!moving)
})

setMoving(true)
