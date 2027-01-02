import { picker, PROTOTYPE } from "./prototype-picker"
import { createCommentInk, createCommentTargets, createCommentText } from "vite-hub/comments/anchor"
import ACTIVITY_CSS from "./comment-activity.css?raw"
import THEME from "./theme.css?raw"
import { documentFontFaces } from "./document-fonts"
import { prependToHead } from "./html-head"
import { CAPTURE } from "./viewport-capture"
import { MEASURE, MEASURE_CSS, measureColors } from "./measure"
import { COMMENT_ICON_SVG } from "./comment-icon"
import { REPLY_FACES, replyFacesCss } from "./reply-faces"
import { PRESENCE_CURSOR_STYLE, PRESENCE_CURSORS } from "./presence-cursors"
import { MAX_COMMENT_LABEL, MAX_MOVE_CHANGES } from "./schemas"
import COMMENTS_CSS from "comark-comments/style.css?raw"
import MARKS_CSS from "@vite-hub/ui/comment-marks.css?raw"
import { commentLeaveMs } from "vite-hub/ui/headless"

const FONTS = `--font-sans: "Geist", ui-sans-serif, system-ui, sans-serif; --font-mono: "Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace;`

export const themeCss = () => `${documentFontFaces()}
${THEME}
:root { ${FONTS} }
html { background: var(--background); color: var(--foreground); font-family: var(--font-sans); font-size: 15px; line-height: 1.6; -webkit-font-smoothing: antialiased; }
body { margin: 0; }
code, kbd, pre, samp { font-family: var(--font-mono); }`

export const ELEMENT_NAMING = String.raw`const commentTargets = (${createCommentTargets.toString()})();
  const { pathOf, labelOf, pinnedOf, query } = commentTargets;
  function isDocumentHit(el, skip) {
    return el !== skip && el !== document.documentElement && !el.closest("drop-comments, drop-bubble, drop-ins, drop-edit");
  }
  function anchorFor(left, top, right, bottom, skip) {
    return commentTargets.areaTarget(left, top, right, bottom, (el) => isDocumentHit(el, skip));
  }`

export const KEY_SCROLL = String.raw`function keyScroller(still) {
  let target = 0, targetAt = -Infinity;
  return (key, shift) => {
    if (still()) return;
    const page = Math.max(40, innerHeight * 0.875);
    const step = { ArrowUp: -40, ArrowDown: 40, PageUp: -page, PageDown: page, " ": shift ? -page : page }[key];
    if (step === undefined && key !== "Home" && key !== "End") return;
    const end = (document.scrollingElement || document.documentElement).scrollHeight - innerHeight;
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = smooth && performance.now() - targetAt < 500 ? target : scrollY;
    target = Math.max(0, Math.min(end, key === "Home" ? 0 : key === "End" ? end : from + step));
    targetAt = performance.now();
    scrollTo({ top: target, behavior: smooth ? "smooth" : "auto" });
  };
}`

export const PALETTE_KEY = String.raw`function paletteKey(e) {
  if (e.defaultPrevented || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return false;
  const mac = /Macintosh;/.test(navigator.userAgent);
  return mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}`

export const HOVER_LEAVE = String.raw`// The page missed the pointer leaving these elements while its events were held. Each one the pointer is no longer
  // over hears it leave, so a tooltip that opened on hover closes as it would have. at is the element under the pointer
  // now, or null once it left the page.
  function leaveHover(was, at, x, y) {
    const over = new Set();
    for (let node = at; node; node = node.parentElement) over.add(node);
    const left = was.filter((el) => el.isConnected && !over.has(el)).reverse();
    const init = { clientX: x, clientY: y, relatedTarget: at, pointerId: 1, pointerType: "mouse", isPrimary: true };
    if (left[0]) { left[0].dispatchEvent(new PointerEvent("pointerout", { ...init, bubbles: true })); left[0].dispatchEvent(new MouseEvent("mouseout", { ...init, bubbles: true })); }
    for (const el of left) { el.dispatchEvent(new PointerEvent("pointerleave", init)); el.dispatchEvent(new MouseEvent("mouseleave", init)); }
  }`

export const INK = String.raw`const SVG = "http://www.w3.org/2000/svg";
  const commentInk = (${createCommentInk.toString()})();
  const { strokePath, labelFont, labelBox, labelInk, paintLabel, drawStroke, drawInk: inkOn, extendStroke, shortArrow } = commentInk;
  const penCursor = (pen) => commentInk.tipCursor(pen.tool, pen.color, pen.width);
  // The label being typed, if any: an input over the layer, styled like the pill it becomes. While it's open, the
  // hosts' Marker keys stand aside (typingLabel), and Done takes it as it is (commitLabel).
  let labelEditor = null;
  const typingLabel = () => labelEditor !== null;
  const commitLabel = () => { if (labelEditor) labelEditor.commit(); };
  // Run at window capture, before the page's document capture shortcuts. Stopping propagation still permits
  // native input editing; only paging and commit keys need their browser default prevented.
  function labelKey(e, finish) {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "PageUp" || e.key === "PageDown") { e.preventDefault(); return; }
    if (e.key === "Enter" || e.key === "Escape") {
      e.preventDefault();
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) finish();
      else if (!(e.metaKey || e.ctrlKey)) commitLabel();
    }
  }
  // A size or colour picked while a label is open goes to that label.
  const restyleLabel = (p) => { if (labelEditor && p.tool === "text") labelEditor.restyle(p); };
  function editLabel(layer, s, fresh, into, done, gone) {
    const input = document.createElement("input");
    input.type = "text"; input.maxLength = 200; input.value = s.text || ""; input.spellcheck = false;
    input.setAttribute("aria-label", "Label");
    input.setAttribute("enterkeyhint", "done");
    const fit = () => {
      const b = labelBox(Object.assign({}, s, { text: input.value || " " }));
      input.style.cssText = "position: fixed; z-index: 1; box-sizing: border-box; margin: 0; border: 0; outline: 0;" +
        "left: " + b.left + "px; top: " + b.top + "px; width: " + (b.width + 2) + "px; height: " + b.height + "px; padding: 0 " + b.padding + "px;" +
        "border-radius: " + b.radius + "px; background: " + s.color + "; color: " + labelInk(s.color) + "; caret-color: currentColor;" +
        "font: " + labelFont(s.width) + "; box-shadow: 0 1px 1.5px rgb(0 0 0 / .3), 0 0 0 2px rgb(255 255 255 / .9);";
    };
    fit();
    if (s.el) s.el.style.visibility = "hidden";
    const editor = {
      input,
      commit() {
        if (labelEditor !== editor) return;
        labelEditor = null;
        const text = input.value.trim();
        input.remove();
        if (fresh) {
          if (!text) return;
          s.text = text;
          s.el = drawStroke(s, into);
          return done(s);
        }
        if (!text) { s.el.remove(); return gone(s); }
        s.text = text;
        paintLabel(s.el, s);
        s.el.style.visibility = "";
      },
      restyle(p) {
        if (p.width !== undefined) s.width = p.width;
        if (p.color !== undefined) s.color = p.color;
        fit();
        input.focus({ preventScroll: true });
      },
      forget() {
        if (labelEditor !== editor) return;
        labelEditor = null;
        input.remove();
        if (s.el) s.el.style.visibility = "";
      },
    };
    labelEditor = editor;
    input.oninput = fit;
    input.onblur = () => editor.commit();
    layer.appendChild(input);
    input.focus({ preventScroll: true });
    if (!fresh) input.select();
  }
  const { strokeTarget } = commentTargets;
  function heldTarget(list, left, top, right, bottom) {
    const target = list[0].target;
    if (target && commentTargets.containsArea(target.rect, left, top, right, bottom)) return target;
  }
  // Draws the strokes made on a layer into an SVG, each with pen()'s tip, and hands each finished one to done. The text
  // tip types a label where it's clicked instead; with it, a click on a label edits it and a drag moves it, and a label
  // emptied is handed to gone. The page stays still under the layer. Handlers are on* properties: the frame hands held
  // events only to those (EVENT_HOLD). Returns a function that forgets the stroke or label in progress.
  function takeStrokes(layer, into, pen, done, gone) {
    let stroke = null, label = null;
    const labels = [];
    const labelAt = (x, y) => {
      for (let i = labels.length - 1; i >= 0; i--) {
        const s = labels[i];
        if (!s.el || !s.el.isConnected) { labels.splice(i, 1); continue; }
        const b = labelBox(s);
        if (x >= b.left - 4 && x <= b.left + b.width + 4 && y >= b.top - 4 && y <= b.top + b.height + 4) return s;
      }
      return null;
    };
    const keep = (s) => { if (s.tool === "text") labels.push(s); done(s); };
    layer.onpointerdown = (e) => {
      // The frame's hold calls each handler on the path itself, so a press in the label reaches here too: it's the input's.
      if (labelEditor && e.composedPath().includes(labelEditor.input)) return;
      if (e.button !== 0) return;
      e.preventDefault();
      // A click away from the label being typed puts it down, and that's all it does.
      if (labelEditor) return commitLabel();
      const p = pen(e);
      if (p.tool === "text") {
        const hit = labelAt(e.clientX, e.clientY);
        layer.setPointerCapture(e.pointerId);
        label = { s: hit, from: [e.clientX, e.clientY], at: hit ? hit.points[0].slice() : null, moved: false, pen: p };
        return;
      }
      layer.setPointerCapture(e.pointerId);
      stroke = Object.assign(p, { points: [[e.clientX, e.clientY]], straight: false });
      stroke.el = drawStroke(stroke, into);
    };
    layer.onpointermove = (e) => {
      if (label) {
        if (!label.s) return;
        const dx = e.clientX - label.from[0], dy = e.clientY - label.from[1];
        if (!label.moved && Math.hypot(dx, dy) < 3) return;
        label.moved = true;
        label.s.points = [[label.at[0] + dx, label.at[1] + dy]];
        paintLabel(label.s.el, label.s);
        return;
      }
      if (!stroke) return;
      extendStroke(stroke, [e.clientX, e.clientY], e.shiftKey);
      stroke.el.setAttribute("d", strokePath(stroke));
    };
    const end = (e) => {
      if (label) {
        const l = label;
        label = null;
        if (e.type === "pointercancel" || l.moved) return;
        if (l.s) return editLabel(layer, l.s, false, into, keep, gone);
        // The caret goes where it was clicked: the label's left edge, a little before it, and its middle.
        const s = Object.assign(l.pen, { points: [[e.clientX - Math.round(l.pen.width * 0.45), e.clientY]], text: "" });
        return editLabel(layer, s, true, into, keep, gone);
      }
      if (!stroke) return;
      const s = stroke;
      stroke = null;
      if (shortArrow(s)) return s.el.remove();
      done(s);
    };
    layer.onpointerup = layer.onpointercancel = end;
    layer.onwheel = layer.ontouchmove = (e) => e.preventDefault();
    return () => { stroke = null; label = null; if (labelEditor) labelEditor.forget(); };
  }
  function initials(name) {
    return String(name || "?").trim().split(/\s+/).slice(0, 2).map((word) => word[0] || "").join("").toUpperCase() || "?";
  }
  ${REPLY_FACES}
  /** The faces of those who answered, where the count goes: m.repliers are the ones to draw, m.answered how many there are. */
  function answeredFaces(m, includeActiveFace = true) {
    const replies = Array.isArray(m.repliers) ? m.repliers : [];
    const busy = includeActiveFace && m.activity && !replies.some((p) => p.name === m.activity.name);
    const people = busy ? [m.activity, ...replies] : replies, total = (m.answered || replies.length) + (busy ? 1 : 0);
    if (!people.length) return null;
    const into = document.createElement("b");
    into.className = "rf"; into.setAttribute("aria-hidden", "true");
    faceStack(into, people, total, (person) => {
      const chip = document.createElement("span");
      if (person.name === m.activity?.name) chip.dataset.busy = "";
      chip.className = "chip"; chip.dataset.initials = initials(person.name)[0]; chip.style.background = faceTint(person.name);
      if (person.image) { const img = document.createElement("img"); img.alt = ""; img.referrerPolicy = "no-referrer"; img.onload = () => { delete chip.dataset.initials; chip.style.background = "none"; chip.appendChild(img); }; img.src = person.image; }
      return chip;
    }, (n) => { const more = document.createElement("span"); more.className = "more"; more.dataset.count = "+" + n; return more; });
    return into;
  }
  const answeredBy = (m) => (m.unread ? ", unread reply" : "") + (m.activity ? ", " + m.activity.name + " " + m.activity.label : "") + (Array.isArray(m.repliers) && m.repliers.length ? ", answered by " + m.repliers.map((person) => person.name).join(", ") + (m.answered > m.repliers.length ? " and " + (m.answered - m.repliers.length) + " more" : "") : "");`

const ANNOTATOR_SCRIPT = String.raw`(() => {
  const AUTHORED = __AUTHORED__, THEMED = __THEMED__, DARK = __DARK__;
  const post = (message) => parent.postMessage(Object.assign({ __drop: true }, message), "*");
  const host = document.createElement("drop-comments");
  host.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;";
  // ViteHub's comment marks take their dark values from the shadow host.
  if (DARK) host.setAttribute("data-theme", "dark");
  const shadow = host.attachShadow({ mode: "open" });
  // ViteHub's comment marks (@vite-hub/ui/comment-marks.css) draw the pins and areas, as in the ViteHub pill. Drop gives
  // them its neutrals for the pin's face, ring, and resolved grey; the comment blue is ViteHub's. --vh-comment-zoom keeps
  // marks their size on screen over a scaled-up zoom (see zoomLayer).
  // A page without Drop's theme may lack its tokens, or hold its own under the same names: pins keep Drop's neutrals.
  const MARKS_CSS = __MARKS_CSS__;
  const STYLE = '<style>' + MARKS_CSS + (THEMED ? '' : ':host{--primary:#171717;--primary-foreground:#fafafa;--background:#fff;--foreground:#0a0a0a;--muted-foreground:#737373;--card:#fff;--border:#e5e5e5;--font-sans:ui-sans-serif,system-ui,sans-serif}') +
    ':host{--vh-ui-comment-pin:var(--primary);--vh-ui-comment-pin-text:var(--primary-foreground);--vh-ui-comment-surface:var(--background);--vh-ui-comment-muted:var(--muted-foreground)}' +
    '[data-slot="comment-mark-pin"]{z-index:2;font-family:var(--font-sans)}' +
    // The Pin comment style (view.style): an avatar pin in the gutter right of the text, level with the quote's last
    // line, with its thread's count.
    '.gp:active{scale:.96}.gp:focus-visible{outline:2px solid var(--foreground);outline-offset:2px}' +
    '.gp b{position:absolute;top:-6px;right:-6px;min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:8px;background:var(--background);color:var(--foreground);font:600 11px/16px var(--font-sans);font-variant-numeric:tabular-nums;box-shadow:0 0 0 1px var(--border)}' +
    // Who answered takes the count's place: their faces, ringed in the pin's own background.
    ${JSON.stringify(replyFacesCss(".rf", 16, "var(--background)", 11) + ".rf .chip[data-initials]::before{content:attr(data-initials)}.rf .more::before{content:attr(data-count)}")} +
    '[data-slot="comment-mark-pin"] > b.rf{position:absolute;display:flex;align-items:center;min-width:0;height:auto;padding:0;top:-8px;right:-8px;background:none;box-shadow:none}.rf .more{margin-left:2px;padding:0 4px;border-radius:8px;background:var(--background);color:var(--foreground);font:600 11px/16px var(--font-sans);box-shadow:0 0 0 1px var(--border)}' +
    '.gp.me{cursor:default}.gp.in{animation:gp-in 200ms cubic-bezier(.23,1,.32,1) both}@keyframes gp-in{from{opacity:0;scale:.7}}' +
    // A comment still in Drop's outbox: a clock in the corner where a pin's count goes, red once the server refused it.
    '.wt{position:absolute;top:-6px;right:-6px;display:grid;place-items:center;width:16px;height:16px;border-radius:8px;background:var(--background);color:var(--foreground);box-shadow:0 0 0 1px var(--border);pointer-events:none}.wt svg{width:10px;height:10px}' +
    '[data-delivery="failed"] .wt{color:var(--destructive,#dc2626)}' +
    '@media (prefers-reduced-motion:reduce){.gp.in{animation:none}}' +
    '.ec{position:absolute;width:1.5px;background:var(--foreground);pointer-events:none;z-index:3}@media(prefers-reduced-motion:no-preference){.ec{animation:ec-blink 1s steps(1) infinite}}@keyframes ec-blink{50%{opacity:0}}' +
    // On what opens a closed tooltip or menu (standIn), not on the thing itself.
    '.away{outline:1.5px dashed var(--foreground);outline-offset:2px}' +
    '.cp{position:absolute;display:grid;place-items:center;width:28px;height:28px;padding:0;border:0;border-radius:6px;background:var(--card);box-shadow:0 0 0 1px var(--border),0 1px 2px rgb(0 0 0/.06);color:var(--muted-foreground);cursor:pointer;opacity:0;transition:opacity 150ms ease-out,color 150ms ease-out}' +
    '.cp::before{content:"";position:absolute;inset:-6px}.cp svg{width:15px;height:15px}' +
    '.cp:hover,.cp:focus-visible,.cp.on{opacity:1}.cp:hover{color:var(--foreground)}@media (hover:none){.cp{opacity:1}}' +
    // The area being dragged out shows its size under it. The measuring tools keep their own blue (--hi).
    '[data-slot="comment-mark-area"]>.tag{position:absolute;left:-2px;top:calc(100% + 6px)}' +
    '.draw{position:fixed;inset:0;cursor:crosshair;touch-action:none}.draw [data-slot="comment-mark-area"]{position:fixed}.draw.measure{cursor:default}' +
    // The Marker's strokes: on the snapshot in viewport pixels, then on the page while their comment is written.
    '.draw.mark{cursor:crosshair}.ink{position:fixed;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}.inkp{position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none}' +
    // A Marker comment draws its strokes over its area, and its box only while its thread is open.
    '[data-slot="comment-mark-area"][data-ink]:not([data-active]){border-color:transparent;background:none;box-shadow:none;outline-color:transparent}.inkp.done{opacity:.4}' +
    // The spot a point comment is being written on.
    '.dp{position:absolute;scale:var(--vh-comment-zoom,1);width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:var(--vh-comment-mark);box-shadow:0 0 0 2px var(--vh-comment-surface),0 1px 4px rgb(0 0 0/.3);pointer-events:none}' +
    // The tools' drawings (setTool below), in Mesurer's look: its highlight and guide hues for lines, the same hues darker
    // (4.7:1 under white) behind labels, its white card and rulers in light mode and their dark cut in dark, and the box
    // model in DevTools' colors.
    ':host{' + (DARK ? ${JSON.stringify(measureColors(true))} : ${JSON.stringify(measureColors(false))}) + '}' +
    ${JSON.stringify(MEASURE_CSS)} +
    '.ru{position:fixed;z-index:1;display:block;background:var(--sf);box-shadow:0 0 0 .5px rgb(128 128 128/.35)}.ru.x{left:18px;top:0;cursor:row-resize}.ru.y{left:0;top:18px;cursor:col-resize}.ru.c{left:0;top:0;width:18px;height:18px;cursor:default}' +
    '.gd{position:absolute;background:var(--gd)}.gd::before{content:"";position:absolute;inset:-3px}.gd.h{height:1px;left:0}.gd.h::before{cursor:row-resize}.gd.v{width:1px;top:0}.gd.v::before{cursor:col-resize}' +
    ${JSON.stringify(PRESENCE_CURSOR_STYLE)} +
    '</style>';
  const LAYERS = '<div class="marks"></div><div class="draft"></div>';
  // comark-comments' own stylesheet for the cards of comments in the margin (see render), then where they go: each is
  // placed by hand, so it drops the package's floats and margins. The bubble each card follows is in the page (BUBBLES).
  const COMMENTS_CSS = __COMMENTS_CSS__;
  const RAIL_STYLE = '<style>' + COMMENTS_CSS +
    '.rail{position:absolute;height:0}.rail .g>.cr-bub{display:none}.rail .g>.cr-card{position:absolute;margin:0}.rail .cr-card{float:none;clear:none;cursor:pointer}' +
    '.rail .g:has(.cr-tg:checked)>*{z-index:1}.rail .g[data-covered]>.cr-card{visibility:hidden}.rail .cr-av{overflow:hidden}.rail .cr-av img{display:block;width:100%;height:100%;object-fit:cover}' +
    '.rail .cr-entry{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}' +
    '.rail .cr-entry:has(.drop-activity)>span:last-child{display:block;margin-top:3px}' +
    '.rail .cr-card small{display:block;margin-top:.25rem;color:var(--_comark-muted);font-size:.75rem}.rail .cr-card small[data-delivery="failed"]{color:var(--destructive,#dc2626)}' +
    '</style>';
  // While Comark's zoom holds this layer (see onZoom), the page's own marks, which sit at page coordinates, stay hidden
  // behind it as they were behind the top layer; the tool's layer, hover outlines, and rulers are fixed and work on it.
  // Ink kept from a Marker session on the zoom (.zink) is drawn at viewport coordinates and shows only there.
  const ZOOMED_STYLE = '<style>:host([data-zoomed]) :is(.marks,.leave,.pcs,.ec),:host([data-zoomed]) .draft>:not(.zink),:host(:not([data-zoomed])) .zink{display:none}</style>';
  shadow.innerHTML = STYLE + RAIL_STYLE + ZOOMED_STYLE + LAYERS;
  const marks = shadow.querySelector(".marks"), draft = shadow.querySelector(".draft");
  const leave = shadow.appendChild(Object.assign(document.createElement("div"), { className: "leave" }));

  // Live cursors: the people in the drop's presence room point here too. Drop says when this reader shares their pointer
  // ("cursors" with share), and it goes up at most every 50 ms, as the element under it and the spot inside it. The
  // reader's selection goes up too, and the others' show as a tint in their color.
  let selectionScope = 0;
  const cursors = mountCursors(shadow, elementAt, {
    selectionScope: () => self.origin === "null" ? null : location.pathname + location.search + location.hash,
    onSelect: (at, path) => post({ type: "selected", at, scope: selectionScope, path }),
  });
  // Input in this frame never bubbles to Drop's idle timer. Keep it active even while alone or hiding cursors.
  let activitySent = -Infinity;
  function presenceActivity() {
    const now = Date.now();
    if (now - activitySent < 1000) return;
    activitySent = now;
    post({ type: "activity" });
  }
  for (const type of ["pointermove", "pointerdown", "keydown", "scroll", "wheel", "touchstart", "touchmove"])
    addEventListener(type, presenceActivity, { capture: true, passive: true });
  let sharePointer = false, pointerSent = 0, pointerTimer = 0, pointerAt = null;
  function presenceMove(e) {
    if (!sharePointer || e.pointerType === "touch") return;
    pointerAt = { x: e.clientX, y: e.clientY };
    const wait = 50 - (Date.now() - pointerSent);
    if (wait <= 0) sendPointer();
    else if (!pointerTimer) pointerTimer = setTimeout(sendPointer, wait);
  }
  function sendPointer() {
    pointerTimer = 0;
    if (!pointerAt || !sharePointer) return;
    pointerSent = Date.now();
    const at = cursors.anchorAt(pointerAt.x, pointerAt.y);
    pointerAt = null;
    post({ type: "pointer", at });
  }
  function presenceLeave() {
    clearTimeout(pointerTimer);
    pointerTimer = 0;
    pointerAt = null;
    if (sharePointer) post({ type: "pointer", at: null });
  }
  addEventListener("pointermove", presenceMove, { capture: true, passive: true });
  document.documentElement.addEventListener("pointerleave", presenceLeave);
  addEventListener("blur", presenceLeave);
  // MingCute's copy and check, at the 1.75 stroke of Drop's own buttons (app.config icon.customize).
  const COPY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.75" d="M8 6V4a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-2M4 21h11a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1Z"/></svg>';
  const LINK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
  const CHECK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="m3.514 11.83l5.657 5.656L20.485 6.172"/></svg>';
  const pageStyle = document.createElement("style");
  // Commented text takes ViteHub's highlights (vh-comment and the others, in MARKS_CSS), a tint of Drop's text color.
  // Without Drop's theme they take a grey that shows on light and dark pages.
  pageStyle.textContent = MARKS_CSS + ":root{--vh-ui-comment-ink:" + (THEMED ? "var(--foreground)" : "#808080") + "}" + (AUTHORED ? "" : "img:not(a[href] img){cursor:zoom-in}") +
    // Drop's review dock floats over the frame's bottom edge (--drop-bottom), out of reach of the page's own layers, so
    // Comark's zoom ends above it and its thumbnails stay clickable. Its backdrop still runs under the dock.
    ".cz-dialog{padding-bottom:var(--drop-bottom,0px)}" +
    // A prototype canvas's Hand (EVENT_HOLD): the tools' layer lets the pointer through to the picker, which shows grab.
    "html[data-prototype-hand] drop-comments{pointer-events:none!important}" +
    "drop-edit{display:inline;white-space:pre-wrap}";
  // A margin comment's bubble sits in the page's own text after its quote, so it takes its room in the line as a doc's
  // thread does and covers nothing. It's a <drop-bubble> with no text of its own: quotes are found and elements named
  // (findRange, pathOf) as if it weren't there, and render() takes it out again. The bubble stays inline, so the word
  // joiner before its pill keeps it on its quote's line; the pill inside is a flex row, so the icon and the faces sit
  // in its middle whatever the page's font, and a face sits as near the pill's end as its top and bottom. The count is
  // generated. A CSS highlight marks the quote without adding nodes to it.
  const BUBBLE_ICON = ${JSON.stringify(COMMENT_ICON_SVG)};
  const BUBBLES = document.createElement("style");
  BUBBLES.textContent = COMMENTS_CSS + ${JSON.stringify(ACTIVITY_CSS)} +
    'html[data-drop-reading-quote] drop-bubble[data-drop-bubble]{display:none!important}' +
    'drop-bubble.cr-bub{margin-left:.25em;padding:0;border:0;background:none;vertical-align:baseline;line-height:0}drop-bubble.cr-bub::before{content:"\\2060"}' +
    // Drop's bubble stands out from the page, as its selection bar does: dark on a light theme, white on a dark one.
    'drop-bubble.cr-bub>.pl{position:relative;display:inline-flex;margin-block:-10px;min-width:36px;justify-content:center;align-items:center;gap:3px;height:20px;padding:0 3px 0 4px;box-sizing:border-box;vertical-align:middle;border-radius:10px;background:var(--foreground);color:var(--background);font:600 11px/1 var(--font-sans);font-variant-numeric:tabular-nums;transition:box-shadow .12s}' +
    'drop-bubble.cr-bub>.pl>svg{width:12px;height:12px;flex:none}' +
    'drop-bubble.cr-bub b{font:inherit;color:inherit}drop-bubble.cr-bub b::before{content:attr(data-n)}drop-bubble.cr-bub b:not(.rf){padding-right:2px}drop-bubble.cr-bub b.rf{display:flex;align-items:center}drop-bubble.cr-bub b.rf::before{content:none}' +
    ${JSON.stringify(replyFacesCss("drop-bubble.cr-bub .rf", 14, "var(--foreground)", 11) + "drop-bubble.cr-bub .rf{pointer-events:none}drop-bubble.cr-bub .rf .chip[data-initials]::before{content:attr(data-initials)}drop-bubble.cr-bub .rf .more::before{content:attr(data-count)}")} +
    // A display formula's box is a centered row: a mark at its end keeps its own size, beside the formula.
    ".cmh-display>drop-bubble,.cmh-display>drop-ins{flex:none;align-self:center}" +
    "drop-bubble.cr-bub:hover>.pl,drop-bubble.cr-bub[data-on]>.pl{box-shadow:0 0 0 2px color-mix(in srgb,var(--vh-comment-mark) 25%,transparent)}" +
    "::highlight(drop-margin){background-color:color-mix(in srgb,var(--vh-comment-mark) 15%,transparent)}" +
    "::highlight(drop-margin-active){background-color:color-mix(in srgb,var(--vh-comment-mark) 32%,transparent)}" +
    // A suggested edit, in the package's redline (.cr-sg del and ins): the quote struck through in red, as a highlight,
    // and the new words after it in green. They're generated from data-text, so the page gains no text of its own.
    "::highlight(drop-del){color:color-mix(in oklab,var(--destructive) 70%,var(--foreground));background-color:color-mix(in srgb,var(--destructive) 11%,transparent);text-decoration:line-through 1.5px color-mix(in srgb,var(--destructive) 75%,transparent)}" +
    "drop-ins.cr-sg{margin-left:.125rem;padding:.0625rem .1875rem;color:color-mix(in oklab,var(--_cr-ins) 60%,var(--_comark-foreground));background:color-mix(in srgb,var(--_cr-ins) 13%,transparent);-webkit-box-decoration-break:clone;box-decoration-break:clone;cursor:pointer}" +
    "drop-ins.cr-sg::after{content:attr(data-text)}";
  // active: the comment a "focus" picks for a moment; opened: the one whose thread Drop shows; pointed and textPointed:
  // the one under the pointer, over its bubble or card, or over its text.
  let markers = [], active = null, opened = null, pointed = null, textPointed = null;
  // covered: Drop floats the opened thread over its card, so the card hides under it rather than peek out at its corners.
  let covered = false, floating = false;
  const highlights = typeof CSS !== "undefined" && CSS.highlights && typeof Highlight !== "undefined";

  ${ELEMENT_NAMING}
  ${PRESENCE_CURSORS}
  const BLOCK = /^(p|li|td|th|h[1-6]|blockquote|pre|figcaption|dd|dt|label|section|article|main|div)$/i;
  function blockOf(node) {
    let el = node.nodeType === 1 ? node : node.parentElement;
    while (el && el !== document.body && !el.hasAttribute("data-comment-id") && !BLOCK.test(el.tagName)) el = el.parentElement;
    return el || document.body;
  }

  const commentText = (${createCommentText.toString()})();
  const quoteOptions = { trim: true, rendered: true, skip: "style, script, annotation, mphantom, drop-comments, drop-bubble, drop-ins, drop-edit" };
  function findRange({ selector, quote, quoteContext }) {
    const anchor = { exact: quote, prefix: quoteContext?.prefix || "", suffix: quoteContext?.suffix || "" };
    const fallback = commentTargets.scoped(selector) ? undefined : document.body;
    const match = commentText.locate(placed(selector), anchor, { ...quoteOptions, fallback });
    return match && !match.ambiguous ? match.range : null;
  }

  // A comment on a whole Human only block draws no frame or pin: the block's own border and its thread button show it.
  const draftAt = (el) => el ? el.closest("section.drop-draft[data-draft]") : null;
  const wholeArea = (m) => !m.ink && m.ox <= 5 && m.oy <= 5 && m.ow >= 990 && m.oh >= 990;
  let draftThreads = new Map(), pointedDraft = null;
  function visibleDraftThreads(block) {
    const threads = draftThreads.get(block) || [];
    return view.pins ? threads : threads.filter((m) => view.only.has(m.id));
  }
  function markDrafts() {
    for (const block of document.querySelectorAll("section.drop-draft[data-draft]")) {
      const threads = visibleDraftThreads(block);
      block.toggleAttribute("data-draft-picked", block === pointedDraft || Boolean(drawn && drawn.own && drawn.el === block) || threads.some((m) => m.id === opened || m.id === active));
      const button = block.querySelector(":scope > .drop-draft-actions > .drop-draft-thread");
      if (!button) continue;
      const count = threads.reduce((sum, m) => sum + 1 + (m.replies || 0), 0), unread = threads.some((m) => m.unread);
      const title = threads.length > 1 ? "Choose from " + threads.length + " threads" : count ? "Open the thread" : view.pins ? "Start a thread" : "Comment";
      const label = title + (count ? ", " + count + (count === 1 ? " message" : " messages") : "") + (unread ? ", new replies" : "");
      if (button.getAttribute("aria-label") === label) continue;
      button.setAttribute("aria-label", label);
      button.title = title;
      if (count) button.dataset.count = String(count); else delete button.dataset.count;
      button.querySelector("i")?.remove();
      if (unread) button.appendChild(document.createElement("i"));
    }
  }

  /**
   * An outlined rectangle at page coordinates: a comment's area, or a line of its quote (text), else the area being drawn
   * or commented on.
   */
  function areaBox(parentEl, left, top, width, height, m, text) {
    const box = document.createElement("div");
    box.dataset.slot = "comment-mark-area";
    if (!m) box.dataset.draft = "true";
    else {
      box.dataset.for = m.id;
      if (m.resolved) box.dataset.status = "resolved";
      if (m.id === active) box.dataset.active = "true";
      if (text) box.className = "t";
    }
    box.style.cssText = "left:" + left + "px;top:" + top + "px;width:" + width + "px;height:" + height + "px";
    parentEl.appendChild(box);
    return box;
  }
  /**
   * A Marker comment's strokes, over its area at page coordinates. They were saved in pixels of the area as drawn, so
   * they stretch with it when the anchor reflows, and their tips scale with its narrower side.
   */
  function drawInk(parentEl, box, m, left, top, width, height, variant) {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", m.resolved ? "inkp done" : "inkp");
    svg.style.left = left + "px"; svg.style.top = top + "px";
    const ink = m.ink;
    let scalable = variant && width && height && ink.strokes.every((s) => s.tool === "pen" || s.tool === "marker");
    const scale = scalable ? Math.min(width / ink.w, height / ink.h) : 1;
    const baseW = width / scale, baseH = height / scale;
    commentInk.replay(ink, svg, baseW, baseH);
    if (scalable) { svg.style.transformOrigin = "0 0"; svg.style.scale = String(scale); }
    function resize(w, h) {
      const next = w / baseW;
      if (scalable && Math.abs(h - baseH * next) < .01) {
        svg.style.scale = String(next);
        return;
      }
      scalable = false;
      svg.style.scale = "";
      svg.replaceChildren();
      commentInk.replay(ink, svg, w, h);
    }
    box.dataset.ink = "";
    parentEl.appendChild(svg);
    return { svg, resize };
  }

  // Comark's zoom (comark-zoom) shows a copy of an item, such as an annotated screenshot, with a layer over the copy.
  // While it's open, comments draw and are written on the copy and anchor to the original on the page; the zoom maps its
  // copies (the item's, and its notes beside it) to the page and back.
  let zoom = null;
  const copyOf = (el) => (zoom && el ? zoom.copyOf(el) : null);
  const originalOf = (el) => (zoom && el ? zoom.originalOf(el) : null);
  // A shadow root in the zoom: in its layer, which scales with the copy, so pins and areas follow it as it zooms in and
  // out; or in its aside, the notes beside the copy, which would cover the layer's pins there and doesn't scale.
  function zoomShadow(box) {
    if (!zoom || !box || !box.isConnected) return null;
    let host = Array.from(box.children).find((el) => el.localName === "drop-comments");
    if (!host) {
      host = document.createElement("drop-comments");
      host.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;";
      if (DARK) host.setAttribute("data-theme", "dark");
      host.attachShadow({ mode: "open" }).innerHTML = STYLE + LAYERS;
      box.appendChild(host);
    }
    if (box === zoom.layer) host.style.setProperty("--vh-comment-zoom", String(1 / (zoom.scale || 1)));
    return host.shadowRoot;
  }
  const zoomLayer = () => zoom && zoomShadow(zoom.layer);
  const zoomAside = () => zoom && zoom.aside && zoomShadow(zoom.aside);
  // A viewport rectangle in the layer's own pixels, before its scale.
  function inLayer(r) {
    const box = zoom.layer.getBoundingClientRect(), k = box.width / (zoom.layer.offsetWidth || 1) || 1;
    return { left: (r.left - box.left) / k, top: (r.top - box.top) / k, width: r.width / k, height: r.height / k };
  }
  // A viewport rectangle in the aside's pixels, which scroll with its notes.
  function inAside(r) {
    const aside = zoom.aside, box = aside.getBoundingClientRect();
    return { left: r.left - box.left + aside.scrollLeft, top: r.top - box.top + aside.scrollTop, width: r.width, height: r.height };
  }
  function overAside(x, y) {
    const box = zoom && zoom.aside && zoom.aside.getBoundingClientRect();
    return Boolean(box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom);
  }
  function zoomDraft(left, top, right, bottom) {
    const layer = zoomLayer(), aside = zoomAside();
    for (const root of [layer, aside]) if (root) root.querySelector(".draft").innerHTML = "";
    if (left === undefined) return;
    const r = { left, top, width: right - left, height: bottom - top };
    const beside = aside && overAside((left + right) / 2, (top + bottom) / 2);
    const b = beside ? inAside(r) : inLayer(r), root = beside ? aside : layer;
    if (root) areaBox(root.querySelector(".draft"), b.left, b.top, b.width, b.height);
  }
  // The zoomed screenshot under a point: an area drawn on it is a comment on the image, like the ones Drop's lightbox takes.
  function shotAt(x, y) {
    if (!zoom) return null;
    const images = zoom.content.matches("img") ? [zoom.content] : Array.from(zoom.content.querySelectorAll("img"));
    return images.find((img) => {
      const r = img.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }) || null;
  }
  const imageLabel = (img) => (img.getAttribute("alt") || "image").slice(0, ${MAX_COMMENT_LABEL});
  const thousandths = (value, start, size) => Math.min(1000, Math.max(0, Math.round(((value - start) / (size || 1)) * 1000)));
  function commentOnShot(shot, left, top, right, bottom) {
    const img = originalOf(shot);
    if (!img) return;
    const r = shot.getBoundingClientRect();
    [left, right] = [left, right].map((x) => Math.min(r.right, Math.max(r.left, x)));
    [top, bottom] = [top, bottom].map((y) => Math.min(r.bottom, Math.max(r.top, y)));
    const ox = thousandths(left, r.left, r.width), oy = thousandths(top, r.top, r.height);
    if (right > left || bottom > top) zoomDraft(left, top, right, bottom); else zoomDraft();
    post({ type: "area", kind: "image", selector: savedPath(img), imageKey: commentTargets.imageKey(img), label: imageLabel(img), ox, oy, ow: thousandths(right, r.left, r.width) - ox, oh: thousandths(bottom, r.top, r.height) - oy, rect: { left, top, right, bottom } });
  }
  /**
   * Whether an element still is what a comment from an earlier version pointed at. The selector is a position in the
   * page, so it also matches whatever took that place; the label (tag and first words, or the image's alt) tells.
   */
  function sameAnchor(el, m) {
    if (!m.label) return true;
    return m.kind === "image" ? imageLabel(el) === m.label : labelOf(el) === m.label;
  }

  function legacyAreaRisk() {
    let candidates, meetsMinimum;
    return (anchor) => {
      candidates ??= Array.from(article.querySelectorAll("p, li")).filter((block) =>
        !block.closest("pre, table, dl, nav, figure, .drop-embed, .drop-questions, [data-drop-added]") &&
        !block.querySelector("p, ul, ol, pre, table, blockquote, div, figure, dl")
      );
      if (!candidates.some((block) => block.contains(anchor) || anchor.contains(block))) return false;
      if (meetsMinimum !== undefined) return meetsMinimum;
      let words = 0, longBlock = false;
      for (const block of candidates) {
        let text = "";
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          text += node.parentElement.closest("code, kbd, math, svg") ? " " : node.data;
        }
        words += (text.match(/\p{L}+/gu) || []).length;
        longBlock ||= text.trim().length >= 200;
        if (words >= 40 && longBlock) break;
      }
      meetsMinimum = words >= 40 && longBlock;
      return meetsMinimum;
    };
  }

  function elementForMarker(marker, shapeRisk = legacyAreaRisk(), byLabel = new Map()) {
    if (!marker) return null;
    const exact = placed(marker.selector);
    if (article && marker.kind === "area" && marker.areaLayout !== "plain" && (marker.earlier || (exact && shapeRisk(exact)))) return null;
    const wrapper = "div:is([data-wide], [data-fit]):has(> table)";
    const legacy = article && /^(.*\barticle) > table(?::nth-of-type\((\d+)\))?( > .+)?$/.exec(marker.selector || "");
    if (!legacy || query(legacy[1]) !== article || !article.querySelector(":scope > " + wrapper)) {
      // A positional selector can point to a different block after a republish.
      if (marker.earlier && marker.kind === "area" && /^[a-z]/.test(marker.selector) && !marker.imageKey && marker.label?.includes(' "') && !marker.label.startsWith('img "')) {
        if (!byLabel.has(marker.label)) byLabel.set(marker.label, commentTargets.findTarget({ selector: "", label: marker.label }));
        return byLabel.get(marker.label);
      }
      const legacyLabel = AUTHORED && !commentTargets.scoped(marker.selector) ? marker.label : undefined;
      // An embedded image has no content hash an old comment could still match, so its label stands in for it.
      const embedded = exact && marker.label && exact.matches('img[data-comment-id^="drop-embed:"]') && sameAnchor(exact, marker);
      if (!exact || !(embedded || commentTargets.matchesImage(exact, marker.imageKey, legacyLabel))) return null;
      return marker.earlier && !sameAnchor(exact, marker) ? null : exact;
    }
    const [, parent, index, tail = ""] = legacy;
    if (!marker.label) return null;
    const siblings = Array.from(article.children);
    const tables = siblings.filter((entry) => entry.matches("table, " + wrapper));
    const bareCount = tables.filter((entry) => entry.localName === "table").length;
    const ordinal = index ? Number(index) : 1;
    const matches = [];
    let bareBefore = 0;
    tables.forEach((table, position) => {
      const bare = table.localName === "table";
      const firstPossible = bareBefore + 1;
      if (bare) bareBefore++;
      if (ordinal < firstPossible || ordinal > position + 1 || (!index && bareCount > Number(bare))) return;
      const prefix = parent + " > " + table.localName + ":nth-child(" + (siblings.indexOf(table) + 1) + ")";
      const candidate = query(prefix + (bare ? "" : " > table") + tail);
      if (candidate && commentTargets.matchesImage(candidate, marker.imageKey) && sameAnchor(candidate, marker)) matches.push(candidate);
    });
    return matches.length === 1 ? matches[0] : null;
  }

  /**
   * Where a comment's pin goes while its element doesn't show: a tooltip, menu, or popover that closed, or a tab not
   * picked. It's the element that opens it (named by aria-describedby, aria-controls, and the like, or a link to it),
   * else the nearest element around it that shows. None for a prototype's variant that isn't on, or for something
   * only the whole page holds: those draw nothing until they show again.
   */
  const OPENERS = ["aria-describedby", "aria-labelledby", "aria-controls", "aria-owns", "popovertarget", "for"];
  const shows = (el, r = el.getBoundingClientRect()) => Boolean((r.width || r.height) && (typeof el.checkVisibility !== "function" || el.checkVisibility({ opacityProperty: true, visibilityProperty: true })));
  const watched = new Set();
  let nextW;
  const watch = (el) => { nextW?.add(el); if (!watched.has(el)) { watched.add(el); resized.observe(el); } };
  function standIn(el) {
    const variant = el.closest("[data-variant]");
    if (variant && !shows(variant)) return null;
    for (let node = el; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      if (shows(node)) return node;
      watch(node);
      if (!node.id) continue;
      const id = CSS.escape(node.id);
      const named = OPENERS.map((name) => "[" + name + '~="' + id + '"]').concat('a[href="#' + id + '"]').join(",");
      const opener = Array.from(document.querySelectorAll(named)).find((other) => !host.contains(other) && shows(other));
      if (opener) return opener;
    }
    return null;
  }

  let lastUnplaced = null;
  // Open comments on a Markdown doc's text sit beside it, the way comark-comments draws a doc's own threads: a bubble
  // after the quote and a card in a margin on the right. The margin is --drop-rail, which widens the column
  // (shared/document-shell.css). It opens, as the package's does, once the text and the margin are 50rem together;
  // narrower, and for resolved comments or ones from earlier versions, each keeps its pin.
  const article = !AUTHORED && THEMED ? document.querySelector("main > article.typeset") : null;
  const inRail = (m) => Boolean(article) && m.kind === "text" && !m.resolved && !m.earlier;
  let textRanges = [], railHits = [];
  // The selection a comment is being written on ("hold-selection"): its quote stays marked (vh-comment-draft), and in the
  // margin it keeps a card's place, so the composer Drop floats over that place is where the card lands once it's sent.
  let drafted = null;
  const drafting = () => Boolean(drafted && article && article.contains(drafted.commonAncestorContainer));
  const bubbles = new Map();
  let inserts = [];
  // A suggestion on open text in a Markdown doc shows as a redline, with or without the margin, and on later versions
  // too while its words are still there: accepting one publishes a version, and the others mustn't lose theirs.
  const suggests = (m) => Boolean(article) && m.kind === "text" && !m.resolved && m.suggestion != null;
  function clearBubbles() {
    for (const bubble of bubbles.values()) {
      const parent = bubble.parentNode;
      bubble.remove();
      // Its insertion split a text node in two; joined again, the page's DOM is as it was.
      if (parent) parent.normalize();
    }
    bubbles.clear();
    for (const ins of inserts) { const parent = ins.parentNode; ins.remove(); if (parent) parent.normalize(); }
    inserts = [];
  }
  /** A suggestion's new words, after its quote and before its bubble. A deletion has none. */
  /**
   * Where a mark after a quote goes: the quote's end, or, when that's in a formula, right after its <math>, which holds
   * no HTML. That's still inside the formula's box, so a display formula's mark sits beside it, not on a line below.
   */
  function afterQuote(range) {
    const end = range.cloneRange();
    end.collapse(false);
    const node = end.startContainer, el = node.nodeType === 1 ? node : node.parentElement;
    const math = el && el.closest("math");
    if (math) { end.setStartAfter(math); end.collapse(true); }
    return end;
  }
  function insertSuggestion(m, range) {
    if (!m.suggestion) return;
    const ins = document.createElement("drop-ins");
    ins.className = "cr-sg"; ins.dataset.id = m.id; ins.dataset.text = m.suggestion; ins.title = "Suggested: " + m.suggestion;
    ins.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const r = ins.getBoundingClientRect(); post({ type: "marker", id: m.id, clientX: r.right, clientY: r.top }); };
    if (!view.pins && !view.only.has(m.id)) ins.style.visibility = "hidden";
    afterQuote(range).insertNode(ins);
    inserts.push(ins);
  }
  function insertBubble(m, range) {
    const bubble = document.createElement("drop-bubble");
    bubble.className = "cr-bub"; bubble.dataset.dropBubble = ""; bubble.dataset.id = m.id; bubble.tabIndex = 0; bubble.setAttribute("role", "button");
    const replies = m.replies || 0;
    // The redline is a highlight and generated text, which screen readers skip, so the bubble says what it suggests.
    const change = m.suggestion == null ? "" : m.suggestion ? ": replace \u201c" + m.quote + "\u201d with \u201c" + m.suggestion + "\u201d" : ": delete \u201c" + m.quote + "\u201d";
    bubble.setAttribute("aria-label", (m.suggestion == null ? "Comment" : "Suggestion") + " by " + (m.author || "someone") + change + (replies ? ", " + replies + (replies === 1 ? " reply" : " replies") : "") + answeredBy(m) + (m.waiting ? ", " + waitingText(m).toLowerCase() : ""));
    // Like the package's: the count only once the thread has more than its first comment.
    const pill = document.createElement("span");
    pill.className = "pl";
    pill.innerHTML = BUBBLE_ICON;
    const faces = answeredFaces(m, false);
    if (faces) pill.appendChild(faces);
    else if (replies) { const count = document.createElement("b"); count.dataset.n = String(replies + 1); pill.appendChild(count); }
    activityBadge(pill, m.activity, m.unread);
    bubble.appendChild(pill);
    if (!view.pins && !view.only.has(m.id)) { bubble.style.visibility = "hidden"; bubble.inert = true; }
    afterQuote(range).insertNode(bubble);
    bubbles.set(m.id, bubble);
  }
  function setRail(want) {
    const root = document.documentElement;
    if (!want) return root.removeAttribute("data-drop-rail"), false;
    if (!root.hasAttribute("data-drop-rail")) root.setAttribute("data-drop-rail", "reserved");
    // The article's own width, padding included, so opening the margin doesn't change the answer.
    const wide = article.getBoundingClientRect().width >= 50 * (parseFloat(getComputedStyle(root).fontSize) || 16);
    root.setAttribute("data-drop-rail", wide ? "open" : "reserved");
    return wide;
  }
  // The Pin style: comments on a Markdown doc's text get an avatar pin in the gutter right of the column instead of the
  // margin's cards. A pin pops in (scale .7 to 1) the first time it shows, but not when the page first draws its
  // comments, and not for the comment just sent from the draft's pin: that one takes the draft's place without a pop.
  const pinMode = () => Boolean(article) && view.style === "pin";
  const seenPins = new Set();
  let pinsPrimed = false, draftPinShown = false, quietUntil = 0;
  /** The right edge of the doc's text, and room for a pin beside it: a narrow page pads the column to make that room. */
  function gutter() {
    const root = document.documentElement, want = pinMode() && (drafting() || markers.some((m) => m.kind === "text"));
    if (!want) { root.removeAttribute("data-drop-pins"); return 0; }
    root.removeAttribute("data-drop-pins");
    let r = article.getBoundingClientRect(), pad = parseFloat(getComputedStyle(article).paddingRight) || 0;
    if (innerWidth - (r.right - pad) < 52) {
      root.setAttribute("data-drop-pins", "tight");
      r = article.getBoundingClientRect(); pad = parseFloat(getComputedStyle(article).paddingRight) || 0;
    }
    return Math.min(r.right - pad + 12, innerWidth - 34) + scrollX;
  }
  /** What a comment still in Drop's outbox says (m.waiting): on its way, or refused, which its thread explains. */
  function waitingText(m) {
    return m.waiting === "failed" ? "Not sent" : "Waiting to send";
  }
  /** The clock where a pin's count goes, on a comment that hasn't reached the server. */
  function waitingBadge(dot, m) {
    dot.dataset.delivery = m.waiting === "failed" ? "failed" : "pending";
    const clock = document.createElement("i");
    clock.className = "wt"; clock.setAttribute("aria-hidden", "true");
    clock.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
    dot.appendChild(clock);
  }
  function gutterPin(m, last, x, scrollY) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.dataset.slot = "comment-mark-pin"; dot.dataset.shape = "point";
    dot.className = m ? "gp" : "gp me";
    if (m && m.resolved) dot.dataset.status = "resolved";
    const who = m ? m.author : view.me && view.me.name;
    const image = m ? m.image : view.me && view.me.image;
    if (image) { const img = document.createElement("img"); img.src = image; img.alt = ""; img.referrerPolicy = "no-referrer"; img.onerror = () => { img.remove(); dot.prepend(initials(who)); }; dot.appendChild(img); }
    else dot.textContent = initials(who);
    dot.style.left = x + "px";
    dot.style.top = last.top + scrollY + (last.height - 28) / 2 + "px";
    if (!m) {
      dot.tabIndex = -1; dot.setAttribute("aria-hidden", "true"); dot.dataset.draft = "";
      if (!draftPinShown) { draftPinShown = true; dot.classList.add("in"); }
      marks.appendChild(dot);
      return;
    }
    const replies = m.replies || 0, faces = answeredFaces(m);
    if (m.waiting) waitingBadge(dot, m);
    else if (faces) dot.appendChild(faces);
    else if (replies) { const count = document.createElement("b"); count.textContent = String(replies + 1); count.setAttribute("aria-hidden", "true"); dot.appendChild(count); }
    activityBadge(dot, m.activity, m.unread);
    dot.setAttribute("aria-label", "Comment by " + (m.author || "someone") + (m.waiting ? ", " + waitingText(m).toLowerCase() : replies ? ", " + (replies + 1) + " comments" : "") + answeredBy(m));
    dot.setAttribute("aria-expanded", String(m.id === opened));
    if (m.id === opened) dot.dataset.active = "true";
    dot.dataset.id = m.id;
    if (!seenPins.has(m.id)) { seenPins.add(m.id); if (pinsPrimed && !drafted && Date.now() > quietUntil) dot.classList.add("in"); }
    dot.onclick = (e) => { e.stopPropagation(); const r = dot.getBoundingClientRect(); post({ type: "marker", id: m.id, clientX: r.right, clientY: r.top }); };
    marks.appendChild(dot);
  }
  let lastPins = new Map();
  const PIN = 28;
  function placePin(m, x, y, into, away) {
    const round = m.kind !== "text", look = [round, m.resolved, m.id === active, away, m.waiting, m.unread, JSON.stringify(m.activity), JSON.stringify(m.repliers || [])].join();
    const left = round ? x - PIN / 2 : x, top = round ? y - PIN / 2 : y - PIN;
    // A comment still in the outbox has no number yet.
    const title = (m.author || "Comment") + " · " + (m.waiting ? waitingText(m) : "#" + m.n) + (away ? " · on something that opens here" : "") + answeredBy(m);
    const last = into === marks && lastPins.get(m.id);
    if (last && last.look === look && last.title === title && last.dataset.image === (m.image || "")) {
      last.style.left = left + "px"; last.style.top = top + "px";
      into.appendChild(last);
      return last;
    }
    const dot = document.createElement("div");
    dot.look = look;
    dot.dataset.slot = "comment-mark-pin";
    dot.dataset.shape = round ? "round" : "point";
    if (m.resolved) dot.dataset.status = "resolved";
    if (m.id === active) dot.dataset.active = "true";
    if (away) dot.className = "away";
    // The author's picture, else their initials; the panel and the agent feedback keep the number.
    if (m.image) { const img = document.createElement("img"); img.src = m.image; img.alt = ""; img.referrerPolicy = "no-referrer"; img.onerror = () => { img.remove(); dot.prepend(initials(m.author)); }; dot.appendChild(img); }
    else dot.textContent = initials(m.author);
    const faces = answeredFaces(m);
    if (m.waiting) waitingBadge(dot, m);
    else if (faces) dot.appendChild(faces);
    activityBadge(dot, m.activity, m.unread);
    dot.title = title;
    dot.dataset.image = m.image || "";
    dot.style.left = left + "px"; dot.style.top = top + "px"; dot.dataset.id = m.id;
    dot.onclick = (e) => { e.stopPropagation(); const r = dot.getBoundingClientRect(); post({ type: "marker", id: m.id, clientX: r.right, clientY: r.top }); };
    into.appendChild(dot);
    return dot;
  }

  let moved = null;
  const vBox = (v, r = v.getBoundingClientRect()) => r.width && r.height ? { v, l: r.left + scrollX, t: r.top + scrollY, w: r.width, h: r.height } : null;
  const track = (vr, el, x, y, dx, dy, w, h, dw = 0, dh = 0, ink) => vr && moved.push([vr.v, el, (x - vr.l) / vr.w, (y - vr.t) / vr.h, dx, dy, w == null ? -1 : w / vr.w, h / vr.h, dw, dh, w + dw, h + dh, ink]);
  function repositionCanvas() {
    if (zoom || (markers.length && !moved)) return render();
    const rs = new Map();
    for (const t of moved || []) {
      if (!t[0].isConnected || !t[1].isConnected || (t[12] && !t[12].svg.isConnected)) return render();
      if (!rs.has(t[0])) { const b = vBox(t[0]); if (!b) return render(); rs.set(t[0], b); }
    }
    for (const t of moved || []) {
      const r = rs.get(t[0]), x = r.l + t[2] * r.w + t[4], y = r.t + t[3] * r.h + t[5], s = t[1].style;
      s.left = x + "px"; s.top = y + "px";
      if (t[6] >= 0) {
        const w = t[6] * r.w + t[8], h = t[7] * r.h + t[9];
        if (Math.abs(w - t[10]) > .1 || Math.abs(h - t[11]) > .1) {
          t[10] = w; t[11] = h; s.width = w + "px"; s.height = h + "px";
          if (t[12]) t[12].resize(w, h);
        }
        if (t[12]) { t[12].svg.style.left = x + "px"; t[12].svg.style.top = y + "px"; }
      }
    }
    placeDraft();
  }

  const shownMarkers = () => (view.pins ? markers : markers.filter((m) => view.only.has(m.id)));
  function quoteLines(rects) {
    const lines = [];
    for (const r of rects) {
      if (!r.width) continue;
      const line = lines.find((l) => r.top < l.bottom && r.bottom > l.top);
      if (line) { line.left = Math.min(line.left, r.left); line.right = Math.max(line.right, r.right); line.top = Math.min(line.top, r.top); line.bottom = Math.max(line.bottom, r.bottom); }
      else lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    }
    return lines;
  }
  const railOrder = (a, b) => a.last.top - b.last.top || a.last.left - b.last.left;
  const railHit = (id, range, last, lines) => ({
    id, range, last, top: last.top + scrollY,
    boxes: lines.map((l) => ({ left: l.left + scrollX, right: l.right + scrollX, top: l.top + scrollY, bottom: l.bottom + scrollY })),
  });
  function render() {
    nextW = new Set(); moved = [];
    const vRects = new Map(), vr = (el, r) => {
      const v = el?.closest?.("[data-variant]");
      return v ? (vRects.has(v) ? vRects.get(v) : (vRects.set(v, vBox(v, v === el ? r : undefined)), vRects.get(v))) : null;
    };
    lastPins = new Map(Array.from(marks.querySelectorAll(':scope > [data-slot="comment-mark-pin"][data-id]:not(.gp)'), (dot) => [dot.dataset.id, dot]));
    const shown = shownMarkers();
    marks.style.display = view.pins || shown.length || drafting() ? "" : "none";
    const layer = zoom && zoomLayer(), zoomMarks = layer && layer.querySelector(".marks");
    const aside = zoomMarks && zoomAside(), asideMarks = aside && aside.querySelector(".marks");
    const unplaced = [], railed = [], standing = new Map();
    const pinOnStand = (marker, stand, rect, v) => {
      watch(stand);
      const before = standing.get(stand) || 0, round = marker.kind !== "text";
      standing.set(stand, before + 1);
      track(v, placePin(marker, rect.right + scrollX + before * (PIN + 4), rect.top + scrollY, marks, true), rect.right + scrollX, rect.top + scrollY, before * (PIN + 4) - (round ? PIN / 2 : 0), round ? -PIN / 2 : -PIN);
    };
    clearBubbles();
    // The quote is searched in its block first, then the whole page, so text that moved keeps its comment.
    const ranges = new Map(markers.filter((m) => m.kind === "text" && m.quote).map((m) => [m.id, findRange(m)]));
    // Under a zoom the page's comments don't draw, so the column stays as it was.
    const pins = pinMode() && !zoom;
    const wide = zoom ? document.documentElement.getAttribute("data-drop-rail") === "open" : !pins && setRail(drafting() || markers.some((m) => inRail(m) && ranges.get(m.id)));
    if (pins) setRail(false);
    const gutterX = pins ? gutter() : 0;
    textRanges = [];
    if (wide && !zoom) {
      if (!BUBBLES.isConnected) document.head.appendChild(BUBBLES);
      for (const m of markers) if (inRail(m) && ranges.get(m.id)) insertBubble(m, ranges.get(m.id));
    }
    // After the bubbles: each is inserted at its quote's end, so the new words land between the quote and its bubble.
    const redlined = !zoom ? markers.filter((m) => suggests(m) && ranges.get(m.id)) : [];
    for (const m of redlined) insertSuggestion(m, ranges.get(m.id));
    // The strike's style is in BUBBLES too: a deletion with no margin open still needs it.
    if (redlined.length && !BUBBLES.isConnected) document.head.appendChild(BUBBLES);
    // Reading the scroll position after each pin insertion would force a layout per pin.
    const { scrollX, scrollY } = window;
    const places = [];
    const shapeRisk = legacyAreaRisk(), byLabel = new Map();
    draftThreads = new Map();
    for (const m of markers) {
      if (m.kind === "image" || m.kind === "area") {
        const el = elementForMarker(m, shapeRisk, byLabel);
        if (!el) { unplaced.push(m.id); continue; }
        const block = !m.resolved && wholeArea(m) && draftAt(el);
        if (block === el && block.querySelector(":scope > .drop-draft-actions")) { draftThreads.set(el, [...(draftThreads.get(el) || []), m]); continue; }
        if (!shown.includes(m)) continue;
        watch(el);
        const copy = zoom && zoomMarks && copyOf(el);
        if (zoom && (!copy || !shows(copy))) continue;
        if (!zoom && !shows(el)) {
          const stand = standIn(el);
          if (stand) { const rect = stand.getBoundingClientRect(); places.push({ m, stand, rect, v: vr(stand, rect) }); }
          continue;
        }
        const r = (copy || el).getBoundingClientRect();
        const beside = copy && asideMarks && zoom.aside.contains(copy);
        const b = !copy ? { left: r.left + scrollX, top: r.top + scrollY, width: r.width, height: r.height } : beside ? inAside(r) : inLayer(r);
        places.push({ m, b, into: !copy ? marks : beside ? asideMarks : zoomMarks, v: copy ? null : vr(el, r) });
      } else {
        const range = ranges.get(m.id);
        if (!range) { unplaced.push(m.id); continue; }
        if (!shown.includes(m)) continue;
        const railedHere = bubbles.has(m.id);
        textRanges.push({ id: m.id, range, resolved: m.resolved, rail: railedHere, suggest: suggests(m) });
        if (zoom) continue;
        if (article) {
          const end = range.endContainer;
          const element = end.nodeType === 1 ? end : end.parentElement;
          const folded = element?.closest(".drop-head a.cp.drop-folded");
          const toggle = folded && folded.parentElement.querySelector(':scope > .drop-links-toggle[aria-expanded="false"]');
          if (toggle) { places.push({ m, stand: toggle, rect: toggle.getBoundingClientRect() }); continue; }
        }
        const rects = range.getClientRects(), last = rects[rects.length - 1];
        if (!last) continue;
        const lines = quoteLines(rects);
        const tn = range.commonAncestorContainer;
        places.push({ m, range, last, lines, railedHere, v: railedHere || pins ? null : vr(tn.nodeType === 1 ? tn : tn.parentElement) });
      }
    }
    markDrafts();
    const draftLines = drafting() && (pins || (wide && view.pins && !zoom)) ? drafted.getClientRects() : [];
    const pres = !zoom && !AUTHORED ? Array.from(document.querySelectorAll("pre:not(.mermaid)"), (pre) => [pre, pre.getBoundingClientRect()]) : [];
    const imgs = !zoom && article ? Array.from(article.querySelectorAll("img"), (img) => [img, img.getBoundingClientRect()]) : [];

    marks.innerHTML = "";
    if (zoomMarks) zoomMarks.innerHTML = "";
    if (asideMarks) asideMarks.innerHTML = "";
    for (const { m, b, into, stand, rect, range, last, lines, railedHere, v } of places) {
      if (stand) { pinOnStand(m, stand, rect, v); continue; }
      let x, y;
      if (b) {
        x = b.left + (m.ox / 1000) * b.width; y = b.top + (m.oy / 1000) * b.height;
        if (m.ow || m.oh) {
          const w = (m.ow / 1000) * b.width, h = (m.oh / 1000) * b.height, box = areaBox(into, x, y, w, h, m);
          track(v, box, x, y, 0, 0, w, h, 0, 0, m.ink ? drawInk(into, box, m, x, y, w, h, v) : null);
        }
      } else {
        if (railedHere) { railed.push({ m, range, last, lines }); continue; }
        if (pins && article.contains(range.commonAncestorContainer)) { gutterPin(m, last, gutterX, scrollY); continue; }
        for (const l of lines) track(v, areaBox(marks, l.left + scrollX - 2, l.top + scrollY - 1, l.right - l.left + 4, l.bottom - l.top + 2, m, true), l.left + scrollX, l.top + scrollY, -2, -1, l.right - l.left, l.bottom - l.top, 4, 2);
        x = last.right + scrollX + 2; y = last.top + scrollY;
      }
      const round = m.kind !== "text";
      track(v, placePin(m, x, y, into || marks, false), b ? x : last.right + scrollX, b ? y : last.top + scrollY, round ? -PIN / 2 : 2, round ? -PIN / 2 : -PIN);
    }
    railHits = railed.map(({ m, range, last, lines }) => railHit(m.id, range, last, lines));
    if (pins && draftLines.length) gutterPin(null, draftLines[draftLines.length - 1], gutterX, scrollY);
    if (!drafted) draftPinShown = false;
    if (!pins && draftLines.length) railed.push({ m: null, last: draftLines[draftLines.length - 1], lines: [] });
    if (railed.length) drawRail(railed);
    // A copy button on each code block, shown while the pointer is over it: the block scrolls sideways under it, so an
    // always-on label would sit on top of the code. The sandbox has no clipboard access, so Drop copies. A Comark code
    // block already has Copy in its own bar, next to Wrap, so a second button would cover it.
    const chips = [];
    for (const [pre, r] of pres) {
      if (pre.parentElement && pre.parentElement.querySelector(":scope>.ck-bar>.ck-copy")) continue;
      if (r.height < 24) continue;
      const chip = document.createElement("button");
      chip.className = "cp";
      chip.setAttribute("aria-label", "Copy code");
      chip.title = "Copy code";
      chip.innerHTML = COPY_ICON;
      marks.appendChild(chip);
      chips.push([chip, r]);
      // Assigned, not added: this runs again on every resize and must not stack listeners.
      pre.onmouseenter = () => chip.classList.add("on");
      pre.onmouseleave = () => chip.classList.remove("on");
      if (pre.matches(":hover")) chip.classList.add("on");
      chip.onclick = (e) => {
        e.stopPropagation();
        post({ type: "copy", text: pre.innerText });
        chip.innerHTML = CHECK_ICON;
        chip.setAttribute("aria-label", "Copied");
        setTimeout(() => { chip.innerHTML = COPY_ICON; chip.setAttribute("aria-label", "Copy code"); }, 1400);
      };
    }
    // A link button in the corner of each image, shown while the pointer is over it: the viewer shows images from data:
    // URLs, so the browser's own Copy image address gives that. Annotated screenshots and Comark's zoom have their own
    // buttons.
    for (const [img, r] of imgs) {
      if (img.closest("[data-zoom], .cz-dialog, [data-comark-frame]")) continue;
      const src = img.dataset.dropSrc || img.getAttribute("src") || "";
      if (!src || src.startsWith("data:") || r.width < 64 || r.height < 40) continue;
      const label = "Copy image link";
      const chip = document.createElement("button");
      chip.className = "cp";
      chip.setAttribute("aria-label", label);
      chip.title = label;
      chip.innerHTML = LINK_ICON;
      marks.appendChild(chip);
      chips.push([chip, r]);
      img.onmouseenter = () => chip.classList.add("on");
      img.onmouseleave = () => chip.classList.remove("on");
      if (img.matches(":hover")) chip.classList.add("on");
      chip.onclick = (e) => {
        e.stopPropagation();
        // A srcdoc document resolves addresses against Drop's page, so a /f/ path becomes Drop's own link.
        post({ type: "copy", text: new URL(src, document.baseURI).href });
        chip.innerHTML = CHECK_ICON;
        chip.setAttribute("aria-label", "Copied");
        setTimeout(() => { chip.innerHTML = LINK_ICON; chip.setAttribute("aria-label", label); }, 1400);
      };
    }
    if (chips.length) {
      const widths = chips.map(([chip]) => chip.offsetWidth);
      const x = scrollX, y = scrollY;
      chips.forEach(([chip, r], i) => {
        chip.style.left = r.right + x - widths[i] - 6 + "px";
        chip.style.top = r.top + y + 6 + "px";
      });
    }
    for (const el of watched) if (el !== document.documentElement && !nextW.has(el)) { resized.unobserve(el); watched.delete(el); }
    nextW = null;
    if (unplaced.join() !== lastUnplaced) { lastUnplaced = unplaced.join(); post({ type: "unplaced", ids: unplaced }); }
    emphasise();
    placeDraft();
  }

  let drawn = null;
  function setDrawn(next) {
    drawn = next;
    markDrafts();
    if (self.__dropPickerOn) document.dispatchEvent(new CustomEvent("drop:area-draft", { detail: next?.el || null }));
  }
  function placeDrawn() {
    const r = drawn.el.getBoundingClientRect(), node = drawn.node, visible = shows(drawn.el, r);
    const left = r.left + drawn.x * r.width, top = r.top + drawn.y * r.height, right = left + drawn.w * r.width, bottom = top + drawn.h * r.height;
    node.style.left = left + scrollX + "px"; node.style.top = top + scrollY + "px";
    if (drawn.w) { node.style.width = right - left + "px"; node.style.height = bottom - top + "px"; }
    node.style.display = visible ? "" : "none";
    return { left, top, right, bottom };
  }

  /** Where the composer for the held selection goes: its place in the margin, else the quote, for Drop to float it under. */
  function placeDraft() {
    const box = (r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    // Where a pin is laid out, not as it's drawn: a pin popping in or pressed is scaled, and the bubble mustn't follow that.
    const pinBox = (dot) => {
      const left = parseFloat(dot.style.left) - scrollX, top = parseFloat(dot.style.top) - scrollY;
      return { left, top, right: left + dot.offsetWidth, bottom: top + dot.offsetHeight };
    };
    // Pin style: the composer and an open thread both sit beside their pin, so Drop hears where the pin is.
    if (pinMode()) {
      const draftPin = drafted && marks.querySelector(".gp[data-draft]");
      if (draftPin) return post({ type: "draft-place", rail: false, pin: true, rect: pinBox(draftPin) });
      const open = opened && marks.querySelector('.gp[data-id="' + CSS.escape(opened) + '"]');
      if (open) return post({ type: "draft-place", rail: false, pin: true, id: opened, rect: pinBox(open) });
    }
    // A drawn area or spot: the composer Drop floats under it moves with it as the page scrolls or a canvas pans.
    if (drawn && !drafted) return post({ type: "draft-place", rail: false, rect: placeDrawn() });
    // Any other style: the open thread is written in beside its pin, or over its card in the margin.
    if (opened && !drafted) {
      const id = CSS.escape(opened), card = marks.querySelector('.rail .g[data-id="' + id + '"] > .cr-card');
      if (card) return post({ type: "draft-place", rail: true, id: opened, rect: box(card.getBoundingClientRect()) });
      const dot = marks.querySelector('[data-slot="comment-mark-pin"][data-id="' + id + '"]');
      if (!dot) return;
      // A pin with an area: the thread goes beside both, so it never covers what the comment is about.
      const r = dot.getBoundingClientRect(), area = marks.querySelector('[data-slot="comment-mark-area"][data-for="' + id + '"]');
      const a = area ? area.getBoundingClientRect() : r;
      return post({ type: "draft-place", rail: false, pin: true, id: opened, rect: { left: Math.min(r.left, a.left), top: Math.min(r.top, a.top), right: Math.max(r.right, a.right), bottom: Math.max(r.bottom, a.bottom) } });
      return;
    }
    if (!drafted) return;
    const slot = marks.querySelector(".rail .slot > .cr-card"), r = (slot || drafted).getBoundingClientRect();
    post({ type: "draft-place", rail: Boolean(slot), rect: box(r) });
  }

  function drawRail(railed) {
    const box = article.getBoundingClientRect();
    const taken = Array.from(document.querySelectorAll(".cr-card"), (card) => card.getBoundingClientRect())
      .filter((r) => r.height)
      .map((r) => ({ top: r.top - box.top, bottom: r.bottom - box.top }));
    const rail = document.createElement("div");
    rail.className = "cr rail";
    rail.style.cssText = "left:" + (box.left + scrollX) + "px;top:" + (box.top + scrollY) + "px;width:" + box.width + "px";
    const entries = [];
    for (const { m, last } of railed.sort(railOrder)) {
      if (!m) {
        const group = document.createElement("div"), slot = document.createElement("div");
        group.className = "g slot"; slot.className = "cr-card";
        slot.style.cssText = "visibility:hidden;height:3.5rem;right:0";
        group.appendChild(slot); rail.appendChild(group);
        entries.push([slot, last]);
        continue;
      }
      const group = document.createElement("div");
      group.className = "g"; group.dataset.id = m.id;
      const toggle = document.createElement("input");
      toggle.type = "checkbox"; toggle.className = "cr-tg"; toggle.tabIndex = -1; toggle.setAttribute("aria-hidden", "true");
      const replies = m.replies || 0;
      const stand = document.createElement("span"), bubble = bubbles.get(m.id);
      stand.className = "cr-bub";
      const card = document.createElement("div");
      card.className = "cr-card"; card.style.right = "0";
      const entry = document.createElement("span"), avatar = document.createElement("span"), name = document.createElement("b"), body = document.createElement("span");
      entry.className = "cr-entry"; avatar.className = "cr-av"; avatar.setAttribute("aria-hidden", "true");
      avatar.style.setProperty("--cr-hue", String([...(m.author || "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0)));
      if (m.image) { const img = document.createElement("img"); img.src = m.image; img.alt = ""; img.referrerPolicy = "no-referrer"; img.onerror = () => { img.remove(); avatar.textContent = initials(m.author).slice(0, 1); }; avatar.appendChild(img); }
      else avatar.textContent = initials(m.author).slice(0, 1);
      name.textContent = m.author || "Comment";
      body.textContent = m.body || (m.suggestion == null ? "" : m.suggestion ? "Suggested edit" : "Suggested deletion");
      activityBadge(card, null, m.unread);
      activityBadge(name, m.activity, false, true);
      entry.append(avatar, name, body);
      card.appendChild(entry);
      if (m.waiting) { const wait = document.createElement("small"); wait.dataset.delivery = m.waiting === "failed" ? "failed" : "pending"; wait.textContent = waitingText(m); card.appendChild(wait); }
      else if (replies) { const more = document.createElement("small"); more.textContent = replies + (replies === 1 ? " reply" : " replies"); card.appendChild(more); }
      group.append(toggle, stand, card);
      rail.appendChild(group);
      entries.push([card, last]);
      const point = (on) => () => { if (on) pointed = m.id; else if (pointed === m.id) pointed = null; emphasise(); };
      for (const el of [bubble, card]) {
        el.onmouseenter = point(true); el.onmouseleave = point(false);
        el.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const r = el.getBoundingClientRect(); post({ type: "marker", id: m.id, clientX: r.right, clientY: r.top }); };
      }
      bubble.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); bubble.click(); } };
    }
    marks.appendChild(rail);
    const hs = entries.map(([c]) => c.offsetHeight);
    let below = -Infinity;
    entries.forEach(([card, last], i) => {
      let top = Math.max(last.top - box.top, below + 8);
      for (let moved = true; moved; ) { moved = false; for (const t of taken) if (top < t.bottom + 8 && top + hs[i] > t.top - 8) { top = t.bottom + 8; moved = true; } }
      card.style.top = top + "px";
      below = top + hs[i];
    });
  }

  /** The comment Drop shows, the one a "focus" picked, and the one under the pointer: their highlight and card stand out. */
  function emphasise() {
    const on = new Set([active, opened, pointed, textPointed].filter(Boolean));
    marks.querySelectorAll(".rail .g:not(.slot)").forEach((group) => {
      group.firstElementChild.checked = on.has(group.dataset.id);
      group.toggleAttribute("data-covered", covered && group.dataset.id === opened);
    });
    for (const [id, bubble] of bubbles) bubble.toggleAttribute("data-on", on.has(id));
    markDrafts();
    // Its area or quote outline too, on the page and on a zoom's copy.
    const roots = [marks];
    if (zoom) for (const box of [zoom.layer, zoom.aside]) { const host = box && Array.from(box.children).find((el) => el.localName === "drop-comments"); if (host) roots.push(host.shadowRoot); }
    for (const root of roots) root.querySelectorAll('[data-slot="comment-mark-area"][data-for]').forEach((box) => { if (on.has(box.dataset.for)) box.dataset.active = "true"; else delete box.dataset.active; });
    if (!highlights) return;
    // Only the comments that draw have ranges (render), so hidden ones lose their marks too.
    const show = (pick) => new Highlight(...textRanges.filter(pick).map((t) => t.range));
    const margin = (t) => t.rail && !t.suggest;
    CSS.highlights.set("drop-margin", show((t) => !on.has(t.id) && margin(t)));
    CSS.highlights.set("drop-margin-active", show((t) => on.has(t.id) && margin(t)));
    CSS.highlights.set("vh-comment", show((t) => !on.has(t.id) && !t.resolved && !t.rail && !t.suggest));
    // Under the others, so a picked suggestion takes their tint and keeps its strike.
    const struck = show((t) => t.suggest);
    struck.priority = -1;
    CSS.highlights.set("drop-del", struck);
    CSS.highlights.set("vh-comment-resolved", show((t) => !on.has(t.id) && t.resolved));
    CSS.highlights.set("vh-comment-active", show((t) => on.has(t.id) && !margin(t)));
  }
  // Over a margin comment's text, its card and bubble stand out too.
  let pointerFrame = 0;
  document.addEventListener("mousemove", (e) => {
    if ((!railHits.length && !textPointed) || pointerFrame) return;
    pointerFrame = requestAnimationFrame(() => {
      pointerFrame = 0;
      const x = e.clientX + scrollX, y = e.clientY + scrollY;
      const hit = railHits.find((h) => h.boxes.some((b) => x >= b.left - 2 && x <= b.right + 2 && y >= b.top && y <= b.bottom));
      const id = hit ? hit.id : null;
      if (id !== textPointed) { textPointed = id; emphasise(); }
    });
  }, { passive: true });
  function clearPointed() {
    // A queued hit from the last move must not restore hover after the pointer leaves the frame.
    cancelAnimationFrame(pointerFrame);
    pointerFrame = 0;
    if (!pointed && !textPointed) return;
    pointed = textPointed = null;
    emphasise();
  }
  document.addEventListener("mouseleave", clearPointed);
  window.addEventListener("blur", clearPointed);

  // The selection's range too: the page loses the selection once focus moves to Drop's composer, and "hold-selection"
  // keeps its text marked (vh-comment-draft) until the comment is sent or dropped.
  let lastQuote = "", lastRange = null;
  let restoredSelection = null;
  function readQuote(sel, range) {
    const root = document.documentElement;
    const crossed = [...bubbles.values()].filter((bubble) => range.intersectsNode(bubble));
    if (!crossed.length) return sel.toString();
    const startBubble = crossed.find((bubble) => bubble.contains(range.startContainer));
    const endBubble = crossed.find((bubble) => bubble.contains(range.endContainer));
    let original = null;
    if (startBubble || endBubble) {
      const quoteRange = range.cloneRange();
      if (startBubble) quoteRange.setStartAfter(startBubble);
      if (endBubble) quoteRange.setEndBefore(endBubble);
      if (quoteRange.collapsed) return "";
      original = [sel.anchorNode, sel.anchorOffset, sel.focusNode, sel.focusOffset];
      sel.setBaseAndExtent(quoteRange.startContainer, quoteRange.startOffset, quoteRange.endContainer, quoteRange.endOffset);
    }
    root.setAttribute("data-drop-reading-quote", "");
    try { return sel.toString(); }
    finally {
      root.removeAttribute("data-drop-reading-quote");
      if (original) {
        sel.setBaseAndExtent(...original);
        restoredSelection = original;
      }
    }
  }
  // Words selected while the page edits them (contenteditable, as a move tool's text editing) are being typed, not
  // read, so they get no Comment or Suggest bar.
  const editing = (node) => Boolean((node && node.nodeType === 1 ? node : node?.parentElement)?.isContentEditable);
  let articleSelection = null;
  function forgetSelection() {
    articleSelection = null;
    selectionChanges.disconnect();
  }
  const selectionChanges = new MutationObserver(forgetSelection);
  function reportSelection() {
    const sel = getSelection();
    const range = sel && sel.rangeCount && !sel.isCollapsed && !host.contains(sel.anchorNode) && !editing(sel.anchorNode) ? sel.getRangeAt(0) : null;
    const rect = range && range.getBoundingClientRect();
    const text = range ? readQuote(sel, range).trim().replace(/\s+/g, " ") : "";
    if (!text) { forgetSelection(); if (lastQuote) post({ type: "selection", clear: true }); lastQuote = ""; return; }
    const block = blockOf(range.commonAncestorContainer);
    const position = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    if (articleSelection && block === article && text === articleSelection.text &&
        !range.compareBoundaryPoints(Range.START_TO_START, lastRange) && !range.compareBoundaryPoints(Range.END_TO_END, lastRange)) {
      return post({ ...articleSelection.message, rect: position });
    }
    forgetSelection();
    const { exact, prefix, suffix } = commentText.capture(block, range, { ...quoteOptions, selectedText: text, maxLength: 500 });
    lastQuote = exact;
    lastRange = range.cloneRange();
    const message = { type: "selection", quote: lastQuote, quoteContext: { prefix, suffix }, selector: savedPath(block), label: labelOf(block) };
    if (block === article) {
      articleSelection = { text, message };
      selectionChanges.observe(article, { childList: true, characterData: true, attributes: true, subtree: true });
    }
    post({ ...message, rect: position });
  }
  let selectionTimer = 0;
  // A click on the page away from its pins puts away the open thread, and in the Pin style the composer beside a pin
  // (Drop keeps a draft with words).
  document.addEventListener("click", (e) => {
    if (e.target === host || (!floating && !(pinMode() && drafted))) return;
    const sel = getSelection();
    if (sel && !sel.isCollapsed) return;
    post({ type: "page-click" });
  });
  // A mouse let go: report the selection now rather than after selectionchange's wait.
  document.addEventListener("mouseup", () => setTimeout(reportSelection, 0));
  document.addEventListener("selectionchange", () => {
    const sel = getSelection();
    if (editPreview && !editPreview.el && sel && !sel.isCollapsed) clearEditPreview();
    if (restoredSelection && sel && sel.anchorNode === restoredSelection[0] && sel.anchorOffset === restoredSelection[1] &&
        sel.focusNode === restoredSelection[2] && sel.focusOffset === restoredSelection[3]) return;
    restoredSelection = null;
    clearTimeout(selectionTimer); selectionTimer = setTimeout(reportSelection, 250);
  });
  document.addEventListener("keyup", (e) => { if (e.shiftKey || e.key === "Shift") reportSelection(); });
  addEventListener("resize", forgetSelection);
  document.addEventListener("scroll", () => { if (lastQuote) reportSelection(); placeDraft(); }, { passive: true });

  // Human only blocks (::draft in the Markdown). Copy prompt and a suggestion's Copy ask Drop to copy, as code blocks do:
  // Drop knows the doc's link, and the sandbox has no clipboard. They show only where this runtime runs, not on the doc's
  // plain /f/ page.
  document.documentElement.dataset.dropDrafts = "";
  document.addEventListener("click", (e) => {
    const button = e.target && e.target.closest ? e.target.closest("[data-draft-prompt]") : null;
    if (!button) return;
    e.stopPropagation();
    post({ type: "draft-prompt", id: button.dataset.draftPrompt });
  });
  document.addEventListener("click", (e) => {
    const button = e.target && e.target.closest ? e.target.closest("[data-draft-copy]") : null;
    if (!button) return;
    e.stopPropagation();
    post({ type: "copy", text: button.dataset.draftCopy || button.closest(".drop-draft-reply").querySelector(".drop-draft-reply-text").innerText });
    if (button.dataset.copied !== undefined) return;
    const label = button.getAttribute("aria-label"), icon = button.innerHTML;
    button.dataset.copied = "";
    button.innerHTML = CHECK_ICON;
    button.setAttribute("aria-label", "Copied");
    setTimeout(() => { delete button.dataset.copied; button.innerHTML = icon; button.setAttribute("aria-label", label); }, 1400);
  });
  // The thread about a block: the button opens it, or picks the block for the message that starts one.
  document.addEventListener("click", (e) => {
    const button = e.target && e.target.closest ? e.target.closest("[data-draft-thread]") : null;
    const block = button && draftAt(button);
    if (!block) return;
    e.preventDefault();
    e.stopPropagation();
    const threads = visibleDraftThreads(block);
    const at = button.getBoundingClientRect(), r = block.getBoundingClientRect();
    const openThread = (thread) => post({ type: "marker", id: thread.id, clientX: at.right, clientY: at.top });
    if (!threads.length) return finishArea(r.left, r.top, r.right, r.bottom, true);
    if (threads.length === 1) return openThread(threads[0]);
    const choices = document.createElement("div");
    choices.popover = "auto";
    choices.className = "drop-draft-threads";
    choices.dataset.dropAdded = "";
    for (const thread of threads) {
      const row = document.createElement("button");
      row.type = "button";
      row.textContent = (thread.unread ? "Unread · " : "") + "#" + thread.n + (thread.body ? " " + thread.body : "");
      row.onclick = () => { choices.hidePopover(); openThread(thread); };
      choices.appendChild(row);
    }
    choices.addEventListener("toggle", (event) => { if (event.newState === "closed") choices.remove(); });
    document.body.appendChild(choices);
    choices.showPopover({ source: button });
  });
  // Promote and Discard, for people who can change the doc: Drop turns them on and publishes the change.
  document.addEventListener("click", (e) => {
    const button = e.target && e.target.closest ? e.target.closest("[data-draft-act]") : null;
    const section = button && button.closest("section.drop-draft[data-draft]");
    if (!section) return;
    e.preventDefault();
    e.stopPropagation();
    // Promote takes the text being written in the block: Drop saves it first.
    if (!draftOpen || draftOpen.section === section) post({ type: "draft-act", act: button.dataset.draftAct, id: section.dataset.draft });
  });
  // Draft mode (D, or Human only in Drop's menu): a click on a paragraph opens a block under it. A click on a block's text
  // edits it, in or out of the mode. Drop draws its Markdown editor over the text, so this page only holds the place: it
  // reports where the text is as the page scrolls, and grows it to the editor's height. Drop saves it as a new version.
  // A block is named by its text, so Drop can find it in the Markdown; its index helps when the text isn't enough.
  let draftMode = false, draftOpen = null, draftFrame = 0;
  const draftArticle = () => document.querySelector("article.typeset");
  const draftKey = (text) => String(text || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  // The words a reader sees, without what blocks carry for themselves: a link chip's styles, a code block's Copy button.
  const DRAFT_STRIP = "style, script, template, button, [aria-hidden='true'], drop-edit";
  const draftText = (el, hardBreaks = false) => {
    if (el instanceof Element) {
      if (!el.childElementCount) return el.textContent;
      if (!el.querySelector(hardBreaks ? DRAFT_STRIP + ", br" : DRAFT_STRIP)) return el.textContent;
    }
    const copy = el.cloneNode(true);
    for (const extra of copy.querySelectorAll(DRAFT_STRIP)) extra.remove();
    if (hardBreaks) for (const br of copy.querySelectorAll("br")) br.replaceWith("\n");
    return copy.textContent;
  };
  let headerObserver;
  function editLayout(block) {
    const first = article.querySelector(":scope > :not(dl.cfm, style, script, [hidden])");
    const box = article.getBoundingClientRect();
    const style = getComputedStyle(article);
    const top = (first?.getBoundingClientRect().top ?? box.top) + scrollY;
    const width = box.width - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
    post({ type: "edit-layout", top, left: box.left, width, blockTop: block?.getBoundingClientRect().top });
  }
  function showEditor(on, scroll) {
    const root = document.documentElement;
    if (on === root.hasAttribute("data-drop-inline")) return;
    headerObserver?.disconnect();
    if (on) {
      editLayout();
      scrollTo(0, 0);
      const header = article.querySelector(":scope > dl.cfm");
      headerObserver = new ResizeObserver(() => editLayout());
      headerObserver.observe(article);
      headerObserver.observe(document.documentElement);
      if (header) headerObserver.observe(header);
    }
    root.toggleAttribute("data-drop-inline", on);
    if (!on) scrollTo(0, scroll);
  }
  const EDIT_BLOCK = "p,h1,h2,h3,h4,h5,h6,:is(li,td,th):not(:has(p,h1,h2,h3,h4,h5,h6,pre)),pre";
  const EDIT_SKIP = "a, button, input, select, textarea, label, summary, [role=button], [contenteditable], [data-zoom], .drop-draft, drop-bubble, drop-ins";
  let editSeq = 0, editPreview = null;
  const editCaret = shadow.appendChild(Object.assign(document.createElement("div"), { className: "ec" }));
  editCaret.hidden = true;
  function placeEditCaret() {
    if (!editPreview?.focused) return;
    const { range, block } = editPreview;
    if (!article.contains(block)) return clearEditPreview();
    const rect = range.getBoundingClientRect();
    const box = rect.height ? rect : block.getBoundingClientRect();
    editCaret.style.left = box.left + scrollX + "px";
    editCaret.style.top = box.top + scrollY + "px";
    editCaret.style.height = (rect.height || parseFloat(getComputedStyle(block).lineHeight)) + "px";
    editCaret.hidden = false;
  }
  function clearEditPreview() {
    editCaret.hidden = true;
    if (editPreview?.el) {
      const parent = editPreview.el.parentNode;
      for (const cut of editPreview.cuts) cut.replaceWith(...cut.childNodes);
      editPreview.el.remove();
      if (editPreview.placeholder) parent?.append(editPreview.placeholder);
      parent?.normalize();
    }
    editPreview = null;
  }
  function previewStep(preview, key) {
    const back = key === "Backspace" || key === "ArrowLeft";
    if (!back && key !== "Delete" && key !== "ArrowRight") return false;
    const next = back ? "previousSibling" : "nextSibling";
    let node = preview.el[next];
    while (node && (node.localName === "drop-cut" || (node.nodeType === Node.TEXT_NODE && !node.length))) node = node[next];
    if (node?.nodeType !== Node.TEXT_NODE) return false;
    const segments = new Intl.Segmenter().segment(node.data);
    const part = segments.containing(back ? node.length - 1 : 0);
    const letter = node.splitText(part.index);
    letter.splitText(part.segment.length);
    if (key === "ArrowLeft") letter.before(preview.el);
    else if (key === "ArrowRight") letter.after(preview.el);
    else {
      const cut = document.createElement("drop-cut");
      cut.hidden = true;
      letter.replaceWith(cut);
      cut.append(letter);
      preview.cuts.push(cut);
    }
    return true;
  }
  function updateEditPreview({ id, text, caret, key }) {
    if (!editPreview || editPreview.id !== id) return;
    if (text === undefined) return clearEditPreview();
    editPreview.focused = caret !== undefined;
    if (!editPreview.focused) editCaret.hidden = true;
    // Inserting even an empty element would split the word before a double click selects it.
    if (!text && !key && !editPreview.el) return placeEditCaret();
    const { range } = editPreview;
    if (!editPreview.el) {
      editPreview.el = document.createElement("drop-edit");
      if (editPreview.block.matches(".empty-document")) {
        range.selectNodeContents(editPreview.block);
        editPreview.placeholder = range.extractContents();
      }
      range.insertNode(editPreview.el);
    }
    // Only the editor can replay moves across blocks or through previously queued text.
    if (key && editPreview.canStep) editPreview.canStep = !text && previewStep(editPreview, key);
    const node = editPreview.el.firstChild || editPreview.el.appendChild(document.createTextNode(""));
    if (node.data !== text) node.data = text;
    range.setStart(node, caret ?? text.length);
    range.collapse(true);
    placeEditCaret();
    if (editPreview?.focused) editCaret.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  addEventListener("resize", placeEditCaret);
  // A second click selects a word. Leave selections and interactive blocks in the reader.
  document.addEventListener("click", (e) => {
    if (!article || !document.documentElement.hasAttribute("data-drop-editable") || tool !== "browse" || draftMode || floating || drafted) return;
    if (e.defaultPrevented || e.detail !== 1 || e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !getSelection()?.isCollapsed) return;
    const target = e.target;
    if (!(target instanceof Element) || target.closest(EDIT_SKIP)) return;
    const block = target.closest(EDIT_BLOCK);
    if (!block || !article.contains(block)) return;
    if (block.closest(".drop-head, .drop-draft, drop-bubble, [hidden]")) return;
    clearEditPreview();
    const caret = document.caretPositionFromPoint(e.clientX, e.clientY);
    if (!caret || !block.contains(caret.offsetNode)) return;
    const before = document.createRange();
    before.setStart(block, 0);
    if (!block.matches(".empty-document")) before.setEnd(caret.offsetNode, caret.offset);
    const offset = draftText(before.cloneContents(), true).length;
    const id = ++editSeq;
    before.collapse(false);
    editPreview = { id, block, offset, range: before, cuts: [], canStep: true };
    post({ type: "edit-at", id });
  });
  // Only the synced editor needs the full sequence to distinguish repeated paragraphs.
  function readEditPoint(id) {
    if (editPreview?.id !== id) return;
    const { block, offset } = editPreview;
    editLayout(block);
    if (block.matches(".empty-document")) return { blocks: [["p", ""]], index: 0, offset: 0 };
    const blocks = [];
    let index = -1;
    for (const candidate of article.querySelectorAll(EDIT_BLOCK)) {
      if (candidate.closest(".drop-head, .drop-draft, drop-bubble, [hidden]")) continue;
      if (candidate === block) index = blocks.length;
      const container = candidate.closest("td, th, li, blockquote");
      const tag = candidate.localName;
      const kind = container ? container.localName + "/" + (candidate === container ? "p" : tag) : tag;
      blocks.push([kind, draftText(candidate, true)]);
    }
    if (index >= 0) return { blocks, index, offset };
  }
  const draftTops = () => {
    const article = draftArticle();
    return article ? [...article.children].filter((el) => !el.matches("style, script, template, [hidden], [data-draft-composer]")) : [];
  };
  function draftAnchor(el) {
    if (el.matches("section.drop-draft[data-draft]")) return { kind: "draft", id: el.dataset.draft };
    const tops = draftTops();
    const index = tops.indexOf(el);
    const key = draftKey(draftText(el));
    const nth = tops.slice(0, index).filter((top) => draftKey(draftText(top)) === key).length;
    return { kind: "block", key, nth, index: Math.max(0, index), count: Math.max(1, tops.length) };
  }
  const draftRect = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  };
  function placeDraftNotes() {
    draftFrame = 0;
    if (draftOpen) post({ type: "draft-rect", rect: draftRect(draftOpen.notes) });
  }
  const queueDraftPlace = () => { if (draftOpen && !draftFrame) draftFrame = requestAnimationFrame(placeDraftNotes); };
  const draftResize = typeof ResizeObserver === "function" ? new ResizeObserver(queueDraftPlace) : null;
  addEventListener("scroll", queueDraftPlace, { capture: true, passive: true });
  addEventListener("resize", queueDraftPlace);
  function closeDraft() {
    if (!draftOpen) return;
    const { box, section, notes } = draftOpen;
    draftResize?.disconnect();
    if (box) box.remove();
    if (section) delete section.dataset.draftEditing;
    notes.style.minHeight = "";
    draftOpen = null;
  }
  function openDraft(write, notes, source, extra) {
    draftOpen = { notes, ...extra };
    draftResize?.observe(notes);
    post({ type: "draft-open", write, source, rect: draftRect(notes) });
  }
  function newDraft(after) {
    const anchor = draftAnchor(after);
    const box = document.createElement("section");
    box.className = "drop-draft";
    box.dataset.draftComposer = "";
    box.innerHTML = '<div class="drop-draft-notes"></div><span class="drop-draft-hint" aria-hidden="true">↵ Save · Esc</span>';
    after.after(box);
    const write = { op: "add", anchor };
    if (anchor.kind === "block" && anchor.key.length >= 120) {
      const prefix = anchor.key.slice(0, 120);
      write.uniquePrefix = !draftTops().some((top) => {
        if (top === after || top.matches("section.drop-draft[data-draft]")) return false;
        const key = draftKey(draftText(top));
        return key !== anchor.key && key.startsWith(prefix);
      });
    }
    openDraft(write, box.querySelector(".drop-draft-notes"), "", { box });
  }
  function editDraft(section) {
    const notes = section.querySelector(":scope > .drop-draft-notes[data-draft-source]");
    if (!notes) return false;
    section.dataset.draftEditing = "";
    openDraft({ op: "edit", id: section.dataset.draft }, notes, notes.dataset.draftSource, { section });
    return true;
  }
  // Outside draft mode, a plain click on a block's text edits it, as one on the doc's own text does. Links still open.
  function draftTextClick(e, target) {
    return document.documentElement.hasAttribute("data-drop-editable") && tool === "browse" && !floating && !drafted && e.detail === 1 && !e.button
      && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && getSelection()?.isCollapsed
      && target.closest("section.drop-draft[data-draft] > .drop-draft-notes[data-draft-source]") && !target.closest("a, button");
  }
  function setDraftMode(on) {
    draftMode = on;
    if (on) { clearEditPreview(); document.documentElement.dataset.dropDraftMode = ""; }
    else delete document.documentElement.dataset.dropDraftMode;
    if (!on) closeDraft();
  }
  document.addEventListener("click", (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest("[data-draft-prompt], [data-draft-act], [data-draft-copy], [data-draft-thread]")) return;
    if (!draftMode && !draftOpen && !draftTextClick(e, target)) return;
    e.preventDefault();
    e.stopPropagation();
    // While a block is open, a click elsewhere only leaves it: Drop saves it when its editor loses focus.
    if (draftOpen) return;
    const article = draftArticle();
    let top = target;
    while (top && top.parentElement !== article) top = top.parentElement;
    if (!top) return;
    if (top.matches("section.drop-draft[data-draft]") && target.closest(".drop-draft-notes") && editDraft(top)) return;
    if (draftMode) newDraft(top);
  }, true);
  document.addEventListener("drop:morphed", () => { clearEditPreview(); draftOpen = null; draftResize?.disconnect(); setDraftMode(draftMode); });
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || !m.__drop || e.source !== parent) return;
    if (m.type === "editable") document.documentElement.toggleAttribute("data-drop-editable", m.on === true);
    if (article && m.type === "inline") showEditor(m.on, m.scroll);
    if (article && m.type === "edit-layout") editLayout();
    if (m.type === "edit-preview") updateEditPreview(m);
    if (m.type === "edit-point") post({ type: "edit-point", id: m.id, point: readEditPoint(m.id) });
    if (m.type === "draft-mode") setDraftMode(m.on === true);
    if (m.type === "draft-tools") {
      document.documentElement.toggleAttribute("data-drop-draft-tools", m.on === true);
      document.documentElement.toggleAttribute("data-drop-draft-comments", m.comments === true);
    }
    // Human only in the right-click menu: a block under the paragraph at the pointer.
    if (m.type === "draft-at" && !draftOpen) {
      const tops = draftTops(), top = tops.findLast((el) => el.getBoundingClientRect().top <= m.y) || tops[0];
      if (top) newDraft(top);
    }
    if (m.type === "draft-close") closeDraft();
    if (m.type === "draft-size" && draftOpen && typeof m.height === "number") {
      draftOpen.notes.style.minHeight = Math.max(0, Math.min(m.height, 100000)) + "px";
      queueDraftPlace();
    }
  });
  document.addEventListener("click", (e) => {
    const target = e.target && e.target.closest ? e.target : null;
    // Comark zooms its own blocks, such as annotated screenshots: its view keeps their marks and notes and pages
    // through a comparison, which Drop's lightbox of the bare image can't. The area tool still comments on them.
    const zoomed = target && target.closest("[data-zoom], .cz-dialog");
    const img = !AUTHORED && !zoomed && target && !target.closest("a[href]") && target.closest("img");
    // A heading's # (comark-links' .cl-anchor) points at Drop's address for its section once Drop sends it (page-link), so
    // the browser's Copy link address gives the real link. A click copies that link, and Drop's address keeps the section.
    const anchor = !img && target && target.closest("a.cl-anchor");
    if (anchor && !host.contains(anchor) && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      const hash = anchor.dataset.dropHash || anchor.getAttribute("href") || "";
      if (hash.startsWith("#")) {
        e.preventDefault();
        const id = decodeURIComponent(hash.slice(1));
        const to = document.getElementById(id);
        if (to) to.scrollIntoView({ block: "start" });
        post({ type: "heading", id, copy: true });
        return;
      }
    }
    // A srcdoc document resolves "#id" against Drop's page, so the frame would load Drop and be refused. Scroll here.
    // A file in the tree of a pull's scope is comark-diff's to show, and it doesn't follow the link.
    const link = !img && location.protocol === "about:" && target && !target.closest("[data-browser] > nav a[data-file]") && target.closest('a[href^="#"]');
    if (link && !host.contains(link)) {
      e.preventDefault();
      const id = decodeURIComponent(link.getAttribute("href").slice(1));
      const to = id && document.getElementById(id);
      if (to) to.scrollIntoView({ block: "start" }); else if (!id) scrollTo(0, 0);
      // Drop's address keeps the section, so it can be shared from the address bar.
      if (to && to.matches("h1, h2, h3, h4, h5, h6")) post({ type: "heading", id });
      return;
    }
    // A tour link starts the tour in Drop's preview of that site, and the link stays a plain one when Drop has none.
    const tour = !img && target && target.closest('a[href*="#drop-tour="]');
    if (tour && !host.contains(tour) && /^https?:$/.test(tour.protocol)) { e.preventDefault(); post({ type: "tour", href: tour.href }); return; }
    // A link to another site would load it inside the frame, where most sites (GitHub among them) refuse to show.
    const away = !img && target && target.closest("a[href]");
    if (away && !host.contains(away) && !away.target && /^https?:$/.test(away.protocol) && away.origin !== location.origin) {
      away.target = "_blank";
      away.relList.add("noopener");
      return;
    }
    // An image still on its way (data-drop-image) has nothing to zoom yet.
    if (!img || img.dataset.dropImage || img.closest("[data-drop-bubble]") || host.contains(img) || (getSelection() && !getSelection().isCollapsed)) return;
    e.preventDefault(); e.stopPropagation();
    // The viewport rect lets Drop zoom the image out of the page instead of popping it open.
    const r = img.getBoundingClientRect();
    const [commentKind, embedLink] = (img.getAttribute("data-comment-id") || "").split(":");
    post({ type: "image", src: img.currentSrc || img.src, alt: img.alt || "", embed: commentKind === "drop-embed" ? embedLink : undefined, selector: savedPath(img), imageKey: commentTargets.imageKey(img), label: labelOf(img), rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } });
  }, true);

  /**
   * Comment and measure tools: a layer over the page takes the pointer, so its clicks and hovers don't reach the page.
   * Comment draws an area; image drops also take point comments. Element inspection belongs to Measure.
   * Measure shows the element's size and box model, its type and colors, and, once one is picked, the distances from
   * it to whatever the pointer is over.
   */
  // clickComments: Drop's Comments mode, where a click without a drag comments on the element under the pointer.
  let tool = "browse", layer = null, hovered = null, picked = null, pointComments = false, clickComments = false;
  // style: how comments on a Markdown doc's text show ("card": the margin's cards, "pin": gutter pins); me: who the
  // reader is, for the draft's pin.
  const view = { rulers: false, xray: false, pins: true, style: "card", me: null, only: new Set() };
  const fx = document.createElement("div");
  fx.className = "fx";
  ${MEASURE}
  const { draw: drawMeasure, px, tag } = measureTool(fx, () => (view.rulers ? RULER : 0));
  /**
   * On a canvas (a prototype's), a rectangle across two items is held only by the page, which stays put while the plane
   * pans under it. It goes on the item it covers most instead, cut to that item, so it moves with the item.
   */
  function onItem(left, top, right, bottom) {
    let best = null, most = 0;
    for (const el of document.body.children) {
      if (el === host || getComputedStyle(el).transform === "none") continue;
      const r = el.getBoundingClientRect();
      const covered = Math.max(0, Math.min(right, r.right) - Math.max(left, r.left)) * Math.max(0, Math.min(bottom, r.bottom) - Math.max(top, r.top));
      if (covered > most) { best = el; most = covered; }
    }
    return best;
  }
  function finishArea(left, top, right, bottom, start) {
    // Over the zoom, an area on a screenshot is on that image; anywhere else it anchors to the original of the copy under it.
    const shot = zoom && shotAt((left + right) / 2, (top + bottom) / 2);
    if (shot) return commentOnShot(shot, left, top, right, bottom);
    let under = anchorFor(left, top, right, bottom, host);
    const item = !zoom && right > left && (under === document.body || under === document.documentElement) && onItem(left, top, right, bottom);
    if (item) {
      const b = item.getBoundingClientRect();
      [under, left, top, right, bottom] = [item, Math.max(left, b.left), Math.max(top, b.top), Math.min(right, b.right), Math.min(bottom, b.bottom)];
    }
    const el = zoom ? originalOf(under) : under;
    if (!el) return;
    const r = under.getBoundingClientRect();
    const ox = thousandths(left, r.left, r.width), oy = thousandths(top, r.top, r.height);
    // Keep the drawn rectangle, or the clicked spot, on the page or the zoom while the comment is written; Drop clears it.
    // On the page it's kept as a share of what it's on, like a saved area, so it moves with that and not with the screen.
    draft.innerHTML = "";
    if (zoom) { setDrawn(null); zoomDraft(left, top, right, bottom); }
    else {
      const node = right > left ? areaBox(draft, 0, 0, 0, 0) : draft.appendChild(Object.assign(document.createElement("div"), { className: "dp" }));
      const w = r.width || 1, h = r.height || 1, own = draftAt(under) === under && wholeArea({ ox, oy, ow: thousandths(right, r.left, r.width) - ox, oh: thousandths(bottom, r.top, r.height) - oy });
      if (own) node.style.visibility = "hidden";
      setDrawn({ el: under, own, node, x: (left - r.left) / w, y: (top - r.top) / h, w: (right - left) / w, h: (bottom - top) / h });
      placeDrawn();
    }
    const ow = right > left ? thousandths(right, r.left, r.width) - ox : 0, oh = right > left ? thousandths(bottom, r.top, r.height) - oy : 0;
    // Every comment on the page keeps a picture of its box, so whoever reads it later (an agent too) sees what it's about.
    const n = zoom ? undefined : ++shots;
    post({ type: "area", areaLayout: article ? "plain" : undefined, selector: savedPath(el), imageKey: commentTargets.imageKey(el), label: labelOf(under), ox, oy, ow, oh, rect: { left, top, right, bottom }, shot: n, start });
    placeDraft();
    if (n !== undefined) {
      const around = under.closest(TRANSIENT);
      shoot(n, around ? around.getBoundingClientRect() : null, under, left, top, right, bottom);
    }
  }

  ${CAPTURE}
  /**
   * A comment keeps a picture of what it's about: the viewport, cut to its box with some room around, with the box drawn
   * on and none of Drop's own pins or bubbles (captureViewport). On something that shows only for a while (a tooltip, a
   * menu, a popover, a dialog) the cut takes in that whole element, since the page won't show it once it closes. A
   * comment on a spot has no box, so it gets a dot and room around it. Drop adds the picture to the comment being
   * written ("area-shot", by the area's number). A page that blocks the screenshot module gets no picture and the
   * comment still goes.
   */
  const TRANSIENT = "[role=tooltip],[role=menu],[role=listbox],[role=dialog],[role=alertdialog],[popover],dialog,[data-state=open]";
  let shots = 0;
  // The shots still being taken. Drop cancels one by number, and a number from before a reload isn't one of these.
  const liveShots = new Set();
  async function shoot(n, around, under, left, top, right, bottom) {
    liveShots.add(n);
    const ROOM = right > left ? 24 : 120;
    const cutOut = () => ({
      left: Math.max(0, Math.min(left, around ? around.left : left) - ROOM), top: Math.max(0, Math.min(top, around ? around.top : top) - ROOM),
      right: Math.min(innerWidth, Math.max(right, around ? around.right : right) + ROOM), bottom: Math.min(innerHeight, Math.max(bottom, around ? around.bottom : bottom) + ROOM),
    });
    const placed = () => { const r = under.getBoundingClientRect(); return { left: r.left + scrollX, top: r.top + scrollY, width: r.width || 1, height: r.height || 1 }; };
    const moved = (a, b) => ["left", "top", "width", "height"].some((side) => Math.abs(a[side] - b[side]) > 1);
    let cut = cutOut(), was = placed();
    // Drop waits for it before it sends the comment, so a picture that can't be taken says so.
    let image = null;
    try {
      if (cut.right <= cut.left || cut.bottom <= cut.top) return;
      let taken = await captureViewportCanvas(host, () => !liveShots.has(n), cut);
      // The comment opens Drop's chat beside the page, which can lay the page out again under a picture being taken. It's
      // taken once more then, with the box where its element is now.
      if (taken && !around && under.isConnected && moved(was, placed())) {
        taken.canvas.width = taken.canvas.height = 0;
        const now = placed(), x = (at) => now.left - scrollX + ((at + scrollX - was.left) / was.width) * now.width, y = (at) => now.top - scrollY + ((at + scrollY - was.top) / was.height) * now.height;
        [left, top, right, bottom] = [x(left), y(top), x(right), y(bottom)];
        cut = cutOut();
        if (cut.right <= cut.left || cut.bottom <= cut.top) return;
        taken = await captureViewportCanvas(host, () => !liveShots.has(n), cut);
      }
      if (!taken) return;
      const canvas = document.createElement("canvas");
      try {
        if (!liveShots.has(n)) return;
        const k = taken.canvas.width / taken.width;
        canvas.width = Math.round((cut.right - cut.left) * k); canvas.height = Math.round((cut.bottom - cut.top) * k);
        const g = canvas.getContext("2d");
        g.drawImage(taken.canvas, cut.left * k, cut.top * k, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
        // Dark on a white edge, so the box shows on light and dark pages.
        if (right > left) for (const [color, width] of [["#fff", 4], ["#171717", 2]]) {
          g.strokeStyle = color; g.lineWidth = width * k;
          g.strokeRect((left - cut.left) * k, (top - cut.top) * k, (right - left) * k, (bottom - top) * k);
        }
        else for (const [color, radius] of [["#fff", 7], ["#171717", 5]]) {
          g.fillStyle = color; g.beginPath();
          g.arc((left - cut.left) * k, (top - cut.top) * k, radius * k, 0, 2 * Math.PI); g.fill();
        }
        const blob = (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
        image = await blob("image/webp", 0.9);
        if (!image || image.size > MAX_BYTES) image = await blob("image/jpeg", 0.8);
        if (image && image.size > MAX_BYTES) image = null;
      } finally {
        taken.canvas.width = taken.canvas.height = 0;
        canvas.width = canvas.height = 0;
      }
    } catch {} finally {
      liveShots.delete(n);
      post({ type: "area-shot", shot: n, image });
    }
  }

  // The element under a point, past Drop's own layer.
  function elementAt(x, y) {
    return document.elementsFromPoint(x, y).find((el) => isDocumentHit(el, host)) || document.body;
  }
  // What a click comments on: a Human only block goes whole.
  function commentAt(x, y) {
    const el = elementAt(x, y), r = (draftAt(el) || el).getBoundingClientRect();
    finishArea(r.left, r.top, r.right, r.bottom);
  }

  let toolFrame = 0;
  function drawTools() {
    toolFrame = 0;
    fx.innerHTML = "";
    if (hovered && !hovered.isConnected) hovered = null;
    if (picked && !picked.isConnected) picked = null;
    if (tool === "measure") drawMeasure(picked, hovered && hovered !== picked ? hovered : null);
    const over = tool === "comment" && clickComments && !layer.dragging ? draftAt(hovered) : null;
    if (over !== pointedDraft) { pointedDraft = over; markDrafts(); }
    drawRulers();
  }
  const redraw = () => { if (!toolFrame) toolFrame = requestAnimationFrame(drawTools); };

  // Under a tool, EVENT_HOLD stops the page's events at the window and hands them here. Each reaches the handlers of
  // Drop's own elements it passed through, from the one under the pointer out to Drop's root, and a guide being dragged.
  let dragging = null;
  // What the pointer was over when the hold began, and where it is since: null while it hasn't moved, "out" once it
  // left the page.
  let heldHover = [], pointer = null;
  ${HOVER_LEAVE}
  function held(e) {
    if (/^(pointermove|pointerdown|touchstart|touchmove)$/.test(e.type)) presenceActivity();
    const path = e.composedPath(), root = path.findIndex((node) => node.localName === "drop-comments");
    for (const node of path.slice(0, Math.max(0, root))) {
      const handler = node["on" + e.type];
      if (typeof handler === "function") handler.call(node, e);
    }
    if (dragging && /^pointer(move|up|cancel)$/.test(e.type)) dragging(e);
    if (e.type === "pointermove") { pointer = { x: e.clientX, y: e.clientY }; presenceMove(e); }
    if (e.type === "pointerout" && !e.relatedTarget) { pointer = "out"; presenceLeave(); }
  }
  // Once the hold ends, the page hears the pointer leave what it was over when the hold began.
  function leaveHeld() {
    const was = heldHover;
    heldHover = [];
    if (pointer === null) return;
    const out = pointer === "out";
    leaveHover(was, out ? null : elementAt(pointer.x, pointer.y), out ? -1 : pointer.x, out ? -1 : pointer.y);
  }
  function openLayer() {
    try { return document.querySelector(":popover-open, dialog:modal"); } catch { return null; }
  }
  // A modal dialog sits above the page, Drop's layer included, and makes the rest inert: under a tool, the layer goes in it.
  function modalShadow() {
    let modal = null;
    try { modal = document.querySelector("dialog:modal"); } catch {}
    if (!modal || modal.contains(host)) return null;
    const inner = document.createElement("drop-comments");
    inner.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;";
    inner.attachShadow({ mode: "open" }).innerHTML = STYLE;
    modal.appendChild(inner);
    return inner.shadowRoot;
  }

  // Move takes the pointer on a surface of its own and needs the page's focus events, so the page isn't held under it.
  const holds = (t) => t !== "browse" && t !== "move";
  function setTool(next) {
    if (next === tool) return;
    const wasHeld = holds(tool);
    if (tool === "mark") leaveMark();
    if (tool === "move") leaveMove();
    tool = next;
    if (tool !== "browse") clearEditPreview();
    self.__dropHold(holds(tool) ? held : null);
    if (!wasHeld && holds(tool)) { heldHover = Array.from(document.querySelectorAll(":hover")); pointer = null; freeze(); }
    // The picture each comment keeps (shoot) starts sooner with its module loaded.
    if (tool === "comment") loadScreenshot().catch(() => { screenshotModule = null; });
    hovered = picked = null;
    if (layer) {
      const root = layer.getRootNode();
      layer.remove(); layer = null;
      if (root !== shadow && root.host) root.host.remove();
    }
    if (wasHeld && !holds(tool)) { unfreeze(); leaveHeld(); }
    if (tool !== "browse") {
      getSelection().removeAllRanges();
      if (lastQuote) post({ type: "selection", clear: true });
      lastQuote = "";
    }
    if (tool === "mark") {
      layer = markLayer();
      (modalShadow() || shadow).appendChild(layer);
    } else if (tool === "move") enterMove();
    else if (tool !== "browse") {
      layer = document.createElement("div");
      layer.className = "draw" + (tool === "measure" ? " measure" : "");
      // In Comments mode a finger still scrolls and zooms the page: the browser takes the drag and cancels the pointer,
      // so only a tap comments. A mouse still drags out an area.
      if (tool === "comment" && clickComments) layer.style.touchAction = "pan-x pan-y pinch-zoom";
      const retryAt = (x, y) => self.__dropPickerOn && elementAt(x, y).closest("button[data-prototype-retry]");
      let start = null, box = null;
      layer.onpointerdown = (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        layer.setPointerCapture(e.pointerId);
        start = { x: e.clientX, y: e.clientY, retry: tool === "comment" && retryAt(e.clientX, e.clientY) };
      };
      layer.onpointermove = (e) => {
        if (!start || tool !== "comment") { hovered = elementAt(e.clientX, e.clientY); return redraw(); }
        const left = Math.min(start.x, e.clientX), top = Math.min(start.y, e.clientY), width = Math.abs(e.clientX - start.x), height = Math.abs(e.clientY - start.y);
        if (!box && Math.max(width, height) < 6) return;
        if (!box) {
          box = areaBox(layer, 0, 0, 0, 0);
          box.innerHTML = ["top-left", "top-right", "bottom-left", "bottom-right"].map((corner) => '<i data-slot="comment-mark-handle" data-corner="' + corner + '"></i>').join("") + '<span class="tag"></span>';
          layer.dragging = true; redraw();
          post({ type: "drawing", on: true });
        }
        box.style.cssText = "left:" + left + "px;top:" + top + "px;width:" + width + "px;height:" + height + "px";
        box.lastChild.textContent = Math.round(width) + " × " + Math.round(height);
      };
      layer.onpointerup = (e) => {
        if (!start) return;
        const s = start; start = null;
        if (tool === "measure") { const el = elementAt(e.clientX, e.clientY); picked = picked === el ? null : el; return redraw(); }
        layer.dragging = false;
        if (box) {
          box.remove(); box = null;
          finishArea(Math.min(s.x, e.clientX), Math.min(s.y, e.clientY), Math.max(s.x, e.clientX), Math.max(s.y, e.clientY));
          post({ type: "drawing", on: false });
        } else if (s.retry && s.retry === retryAt(e.clientX, e.clientY)) s.retry.dispatchEvent(new Event("drop:retry-preview"));
        else if (pointComments) finishArea(e.clientX, e.clientY, e.clientX, e.clientY);
        else if (clickComments) commentAt(e.clientX, e.clientY);
        redraw();
      };
      layer.onpointerleave = () => { if (!start) { hovered = null; redraw(); } };
      layer.onpointercancel = () => { start = null; layer.dragging = false; if (box) { box.remove(); box = null; post({ type: "drawing", on: false }); } };
      (modalShadow() || shadow).appendChild(layer);
    }
    redraw();
  }

  /**
   * The Marker: the reader marks up a still of the page and sends it as one comment. Like every tool, picking it freezes
   * the page as it is (freeze). The viewport's screenshot starts then,
   * and a layer over the page takes the strokes (marker, pen, or arrow, in viewport pixels) and holds the scroll still.
   * Done uses the held target or the smallest element under the strokes, reads the words under them, draws the strokes
   * on the screenshot, and posts the area, then the picture as its "area-shot", which Drop adds to the comment. The
   * strokes stay on the page while the comment is written; Drop clears them with the area. A page whose CSP blocks the
   * screenshot sends the area with no picture.
   */
  ${INK}
  let pen = { tool: "marker", color: "#ec4899", width: 14 }, strokes = [], shot = null, frozen = null, ink = null;
  let markSession = 0, finishing = false, forgetInk = () => {};
  function setPen(next) {
    if (/^(marker|pen|arrow|text)$/.test(next.tool)) pen.tool = next.tool;
    const style = { tool: pen.tool };
    if (/^#[0-9a-f]{6}$/i.test(next.color)) style.color = pen.color = next.color;
    if (typeof next.width === "number" && next.width >= 1 && next.width <= 64) style.width = pen.width = next.width;
    if (layer && tool === "mark") layer.style.cursor = penCursor(pen);
    restyleLabel(style);
  }
  /**
   * Any tool freezes the page as it is until Browse: the page hears no pointer while a tool is on (EVENT_HOLD), and
   * what was under the pointer keeps its hover look too, since each :hover rule also matches [data-drop-hover], which
   * those elements carry. So a tooltip, even one shown only by CSS, stays open under the Comment tool and the Marker.
   */
  function freeze() {
    const roots = [document], hovering = [], styles = [];
    const hoverRules = new Map();
    for (const root of roots) {
      // Selectors and stylesheets are scoped to each root, including nested web components.
      for (const el of root.querySelectorAll("*")) if (el !== host && el.shadowRoot) roots.push(el.shadowRoot);
      const over = Array.from(root.querySelectorAll(":hover"));
      over.forEach((el) => el.setAttribute("data-drop-hover", ""));
      hovering.push(...over);
      // A stylesheet from another origin can't be read, so its hover looks go when the pointer moves.
      const rules = [];
      for (const sheet of new Set([...root.styleSheets, ...root.adoptedStyleSheets])) {
        if (!hoverRules.has(sheet)) {
          let list;
          try { list = sheet.cssRules; } catch (e) { continue; }
          const matches = [];
          for (const rule of list) {
            const css = rule.cssText;
            if (css.includes(":hover")) matches.push(css.replace(/:hover/g, "[data-drop-hover]"));
          }
          hoverRules.set(sheet, matches.join("\n"));
        }
        const css = hoverRules.get(sheet);
        if (css) rules.push(css);
      }
      const style = document.createElement("style");
      style.textContent = rules.join("\n");
      (root === document ? document.head : root).appendChild(style);
      styles.push(style);
    }
    frozen = { hovering, styles };
  }
  function unfreeze() {
    if (!frozen) return;
    frozen.hovering.forEach((el) => el.removeAttribute("data-drop-hover"));
    frozen.styles.forEach((style) => style.remove());
    frozen = null;
  }
  function markLayer() {
    const session = markSession;
    shot = captureViewport(host, () => session !== markSession).catch(() => null);
    strokes = [];
    const el = document.createElement("div");
    el.className = "draw mark";
    el.style.cursor = penCursor(pen);
    ink = document.createElementNS(SVG, "svg");
    ink.setAttribute("class", "ink");
    el.appendChild(ink);
    // The layer goes with the mark, and the stroke in progress with it.
    forgetInk = takeStrokes(el, ink, ({ clientX: x, clientY: y }) => {
      const under = shotAt(x, y) || anchorFor(x, y, x, y, host);
      const anchor = zoom ? originalOf(under) : under, target = strokeTarget(under, anchor, article, labelOf);
      return { ...pen, target: target && { ...target, selector: savedPath(anchor) } };
    }, (s) => {
      strokes.push(s);
      post({ type: "marks", count: strokes.length });
    }, (s) => {
      strokes = strokes.filter((other) => other !== s);
      post({ type: "marks", count: strokes.length });
    });
    return el;
  }
  function leaveMark() {
    markSession++; finishing = false;
    forgetInk();
    strokes = []; shot = null; ink = null;
    post({ type: "marks", count: 0 });
  }
  function undoMark() {
    commitLabel();
    const s = strokes.pop();
    if (s) s.el.remove();
    post({ type: "marks", count: strokes.length });
  }

  // The words under the strokes, one phrase per block, in reading order: the marker's whole width, a pen's line, the
  // inside of a loop drawn with the pen, and the word an arrow points at.
  function caretAt(x, y) {
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p && { node: p.offsetNode, offset: p.offset }; }
    const r = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
    return r && { node: r.startContainer, offset: r.startOffset };
  }
  function wordAt(x, y, slack) {
    const c = caretAt(x, y);
    if (!c || !c.node || c.node.nodeType !== 3 || host.contains(c.node)) return null;
    const t = c.node.data;
    let start = Math.min(c.offset, t.length), end = start;
    while (start > 0 && /\S/.test(t[start - 1])) start--;
    while (end < t.length && /\S/.test(t[end])) end++;
    if (start === end) return null;
    const range = document.createRange();
    range.setStart(c.node, start); range.setEnd(c.node, end);
    const b = range.getBoundingClientRect();
    if (x < b.left - slack || x > b.right + slack || y < b.top - slack || y > b.bottom + slack) return null;
    return { node: c.node, start, end };
  }
  function along(points) {
    const out = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1], [x1, y1] = points[i], n = Math.max(1, Math.floor(Math.hypot(x1 - x0, y1 - y0) / 5));
      for (let k = 1; k <= n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
    }
    return out;
  }
  function inside(points) {
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const gap = Math.hypot(points[0][0] - points[points.length - 1][0], points[0][1] - points[points.length - 1][1]);
    if (points.length < 10 || x1 - x0 < 16 || y1 - y0 < 12 || gap > Math.max(28, 0.3 * Math.hypot(x1 - x0, y1 - y0))) return [];
    const out = [];
    for (let x = x0; x <= x1; x += 7) for (let y = y0; y <= y1; y += 7) {
      let hit = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i], [xj, yj] = points[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
      }
      if (hit) out.push([x, y]);
    }
    return out;
  }
  function markedText(list) {
    const words = new Map(), ids = new Map();
    const keyOf = (w) => { if (!ids.has(w.node)) ids.set(w.node, ids.size); return ids.get(w.node) + ":" + w.start; };
    const take = (x, y, slack) => { const w = wordAt(x, y, slack); if (w) words.set(keyOf(w), w); };
    for (const s of list) {
      if (s.tool === "text") continue;
      if (s.tool === "arrow") { const [x, y] = s.points[s.points.length - 1]; take(x, y, 10); continue; }
      const third = s.width / 3;
      for (const [x, y] of along(s.points)) {
        take(x, y, s.tool === "marker" ? s.width / 2 : 4);
        if (s.tool === "marker") { take(x, y - third, s.width / 2); take(x, y + third, s.width / 2); }
      }
      if (s.tool === "pen") for (const [x, y] of inside(s.points)) take(x, y, 2);
    }
    const sorted = Array.from(words.values()).sort((a, b) =>
      a.node === b.node ? a.start - b.start : a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    const groups = [];
    for (const w of sorted) {
      const block = blockOf(w.node), last = groups[groups.length - 1];
      if (last && last.block === block) last.to = w; else groups.push({ block, from: w, to: w });
    }
    return groups.map(({ from, to }) => {
      const range = document.createRange();
      range.setStart(from.node, from.start); range.setEnd(to.node, to.end);
      return range.toString().replace(/\s+/g, " ").trim();
    }).filter(Boolean).join(" … ").slice(0, 2000);
  }
  // The screenshot with the strokes on it, as the reader saw them, cut to the strokes and some of what's around them
  // (at least 640 by 360).
  const grow = (from, to, min, max) => {
    let a = from - 120, b = to + 120;
    if (b - a < min) { a -= (min - (b - a)) / 2; b = a + min; }
    if (a < 0) { b -= a; a = 0; }
    if (b > max) { a -= b - max; b = max; }
    return [Math.max(0, a), Math.min(max, b)];
  };
  async function drawOn(picture, list, box) {
    const image = await createImageBitmap(picture), k = image.width / innerWidth;
    const [x0, x1] = grow(box.left, box.right, 640, innerWidth), [y0, y1] = grow(box.top, box.bottom, 360, innerHeight);
    const canvas = document.createElement("canvas");
    try {
      canvas.width = Math.round((x1 - x0) * k); canvas.height = Math.round((y1 - y0) * k);
      const g = canvas.getContext("2d");
      g.drawImage(image, -x0 * k, -y0 * k);
      g.scale(k, k);
      g.translate(-x0, -y0);
      inkOn(g, list);
      const blob = (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
      let out = await blob("image/webp", 0.9);
      if (!out || out.size > MAX_BYTES) out = await blob("image/jpeg", 0.8);
      return out && out.size <= MAX_BYTES ? out : null;
    } finally {
      image.close();
      canvas.width = canvas.height = 0;
    }
  }
  async function finishMark() {
    if (tool === "mark") commitLabel();
    if (tool !== "mark" || !strokes.length || finishing) return;
    finishing = true;
    const list = strokes.slice(), picture = shot, session = markSession;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const s of list) {
      // The rendered path includes an arrow's bow and head, beyond its pointer endpoints.
      const b = s.el.getBBox(), pad = s.width / 2 + 2;
      left = Math.min(left, b.x - pad); top = Math.min(top, b.y - pad); right = Math.max(right, b.x + b.width + pad); bottom = Math.max(bottom, b.y + b.height + pad);
    }
    [left, right] = [Math.max(0, left), Math.min(innerWidth, right)];
    [top, bottom] = [Math.max(0, top), Math.min(innerHeight, bottom)];
    // The layer steps aside, so the hit tests reach the page under it.
    layer.style.pointerEvents = "none";
    const under = shotAt((left + right) / 2, (top + bottom) / 2) || anchorFor(left, top, right, bottom, host), quote = markedText(list);
    layer.style.pointerEvents = "";
    const held = heldTarget(list, left, top, right, bottom);
    const anchor = zoom ? originalOf(under) : under;
    if (!held && !anchor) { finishing = false; post({ type: "mark-retry" }); return; }
    const { selector, imageKey, label } = held || { selector: savedPath(anchor), imageKey: commentTargets.imageKey(anchor), label: labelOf(anchor) };
    const r = held ? held.rect : under.getBoundingClientRect();
    const ox = thousandths(left, r.left, r.width), oy = thousandths(top, r.top, r.height);
    const ow = Math.max(1, Math.min(1000 - ox, thousandths(right, r.left, r.width) - ox));
    const oh = Math.max(1, Math.min(1000 - oy, thousandths(bottom, r.top, r.height) - oy));
    draft.innerHTML = ""; setDrawn(null);
    const kept = document.createElementNS(SVG, "svg");
    const onZoomed = host.hasAttribute("data-zoomed");
    kept.setAttribute("class", onZoomed ? "inkp zink" : "inkp");
    const shift = onZoomed ? [0, 0] : [scrollX, scrollY];
    for (const s of list) drawStroke(Object.assign({}, s, { points: s.points.map(([x, y]) => [x + shift[0], y + shift[1]]) }), kept);
    // Ink kept on the zoom belongs to the screenshot it was drawn on, and shows only while that one is zoomed.
    if (onZoomed && zoom) kept.zoomOf = zoom.item;
    draft.appendChild(kept);
    // Done waits for the picture, so it shows the page as frozen, before the hold and the hover look end.
    let marked = null;
    try { const taken = await picture; marked = taken ? await drawOn(taken, list, { left, top, right, bottom }) : null; } catch (e) { marked = null; }
    // A canceled capture must not post or change a newer session's preview or in-flight Done.
    if (session !== markSession || tool !== "mark") return;
    finishing = false;
    const n = ++shots;
    post({ type: "area", areaLayout: article ? "plain" : undefined, selector, imageKey, label, ox, oy, ow, oh, rect: { left, top, right, bottom }, quote: quote || undefined, ink: commentInk.capture(list, { left: r.left + (ox / 1000) * r.width, top: r.top + (oy / 1000) * r.height, width: (ow / 1000) * r.width, height: (oh / 1000) * r.height }), shot: n });
    post({ type: "area-shot", shot: n, image: marked });
  }

  /**
   * Move (movemode): the reviewer drags the page's elements to where they want them, rewrites their text or deletes
   * them. The page keeps the edits once the tool is put down, and works as usual with them, until the reviewer resets
   * them ("move" reset) or the page loads again: nothing is saved. Done sends them all as one comment, which names each
   * change against the published page (the "area" and its changes, on the first element changed), with a picture of the
   * same part of the page before and after. Only a page someone authored has the tool, and Drop sends it with the first
   * "tool" message that asks for Move, as its source and stylesheet, so a page nobody rearranges never carries it.
   */
  let createMove = null;
  function loadMove(move) {
    const script = document.createElement("script");
    script.textContent = "document.currentScript.tool=" + move.code;
    document.head.appendChild(script).remove();
    createMove = script.tool;
    if (createMove) shadow.appendChild(document.createElement("style")).textContent = move.css;
  }
  function moveCover() {
    const cover = document.createElement("div");
    cover.className = "draw"; cover.style.cursor = "progress";
    return shadow.appendChild(cover);
  }
  // Covered from Drop's first ask for Move until the tool arrives, so a click in between misses the page.
  let moveWait;
  function waitMove(on) { moveWait?.remove(); moveWait = on ? moveCover() : null; }
  // The cover is there from Done until the tool is put down: nothing more changes while the two pictures are taken.
  let mover = null, moveSession = 0, moveBlock = null;
  function enterMove() {
    if (!mover) {
      const moveLayer = document.createElement("div");
      shadow.appendChild(moveLayer);
      mover = createMove({
        layer: moveLayer, labelOf,
        pathOf: (el) => pathOf(el),
        isPage: (el) => isDocumentHit(el, host),
        snap: 3,
        onChange: (state) => post({ type: "moves", undo: state.undo, redo: state.redo, rev: state.rev }),
        onLeave: () => post({ type: "key", key: "Escape" }),
      });
    }
    mover.start();
  }
  function leaveMove() {
    moveSession++;
    mover.stop();
    if (!moveBlock) return keepPaths(mover.changes());
    moveBlock.remove(); moveBlock = null;
  }
  function resetMove() {
    // The page may have loaded again while the reviewer confirmed.
    mover?.reset();
    // Reset restores design changes only. A page removal can still shift every sibling after it.
    if ([...publishedPaths].every(([el, path]) => el.isConnected && query(path) === el)) publishedPaths.clear();
  }
  // A selector counts an element's siblings, so an edit that moves, copies or rewrites elements changes the selectors
  // around it. Comments are saved for everyone, on the published page: these are the selectors there of every element
  // next to an edit, for a comment written while the edits show, and to find what an earlier comment is on.
  const publishedPaths = new Map();
  function keepPaths(entries) {
    // Page scripts can remove a sibling between sessions. Keep its slot and the surviving nodes’ original paths until reset.
    const around = new Set();
    const add = () => { for (const { element, change } of entries) if (change.move || change.cloned || change.text || change.format) { if (element.parentElement) around.add(element.parentElement); around.add(element); } };
    add();
    if (!around.size) return;
    mover.published(() => {
      add();
      for (const parent of around) for (const child of parent.children) if (!publishedPaths.has(child)) publishedPaths.set(child, pathOf(child, article));
    });
    // A copy isn't on the published page, so a comment on it goes on the element it copies.
    for (const { element, change } of entries) if (change.cloned) publishedPaths.set(element, change.target.selector);
  }
  function savedPath(el) {
    const tail = [];
    for (let node = el; publishedPaths.size && node; node = node.parentElement) {
      const path = publishedPaths.get(node);
      if (path) return [path, ...tail].join(" > ");
      if (node.hasAttribute("data-comment-id") || commentTargets.stableSelector(node, document)) break;
      tail.unshift(commentTargets.segment(node, article));
    }
    return pathOf(el, article);
  }
  function placed(selector) {
    let near = null, path = "";
    for (const [el, at] of publishedPaths) if (at.length > path.length && (selector === at || selector.startsWith(at + " > "))) { near = el; path = at; }
    if (!near) return query(selector);
    if (!near.isConnected) return null;
    return selector === path ? near : near.querySelector(":scope" + selector.slice(path.length));
  }
  // One change's marks on a picture of the page, in page pixels: a solid box on the element with the change's number,
  // and when it came from somewhere else, a dashed box there and a line between the two.
  function markMove(g, n, was, now, cut, spots) {
    g.strokeStyle = g.fillStyle = "#3b82f6"; g.lineWidth = 2;
    if (was && (was.x !== now.x || was.y !== now.y || was.w !== now.w || was.h !== now.h)) {
      g.globalAlpha = 0.08; g.fillRect(was.x, was.y, was.w, was.h); g.globalAlpha = 1;
      g.setLineDash([5, 4]); g.strokeRect(was.x - 1, was.y - 1, was.w + 2, was.h + 2); g.setLineDash([]);
      if (was.x + was.w < now.x || now.x + now.w < was.x || was.y + was.h < now.y || now.y + now.h < was.y) {
        // From one box's edge to the other's, along the line between their centers.
        const ax = was.x + was.w / 2, ay = was.y + was.h / 2, dx = now.x + now.w / 2 - ax, dy = now.y + now.h / 2 - ay;
        const reach = (b) => Math.min(dx ? (b.w / 2 + 1) / Math.abs(dx) : 1, dy ? (b.h / 2 + 1) / Math.abs(dy) : 1);
        const from = reach(was), to = 1 - reach(now), angle = Math.atan2(dy, dx), tx = ax + dx * to, ty = ay + dy * to;
        if (from < to) {
          g.beginPath(); g.moveTo(ax + dx * from, ay + dy * from); g.lineTo(tx, ty); g.stroke();
          g.beginPath(); g.moveTo(tx, ty);
          for (const turn of [-0.45, 0.45]) g.lineTo(tx - 9 * Math.cos(angle + turn), ty - 9 * Math.sin(angle + turn));
          g.fill();
        }
      }
    }
    g.strokeRect(now.x - 1, now.y - 1, now.w + 2, now.h + 2);
    let cx = Math.min(Math.max(now.x, cut.x + 11), cut.x + cut.w - 11), cy = Math.min(Math.max(now.y, cut.y + 11), cut.y + cut.h - 11);
    // A number never sits on another: elements that start at one corner, or off the cut's edge, step aside.
    for (let tries = 0; tries < 20 && spots.some(([x, y]) => Math.abs(x - cx) < 18 && Math.abs(y - cy) < 18); tries++) {
      cx += 20;
      if (cx > cut.x + cut.w - 11) { cx = cut.x + 11; cy = Math.min(cy + 20, cut.y + cut.h - 11); }
    }
    spots.push([cx, cy]);
    g.beginPath(); g.arc(cx, cy, 9, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#fff"; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = "#fff"; g.font = "600 11px ui-sans-serif, system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(n, cx, cy + 0.5);
  }
  // The same cut of the page as published and as the reviewer left it, each under its name: side by side when the cut
  // is taller than wide, else one over the other. Each change has its number on its element in both, and After
  // also shows where the element came from. One that was deleted is marked in Before alone.
  async function beforeAfter(before, after, [x0, x1], [y0, y1], changes, [sx, sy]) {
    const pair = [await createImageBitmap(before), await createImageBitmap(after)];
    const k = Math.min(pair[0].width, pair[1].width) / innerWidth;
    const w = Math.round((x1 - x0) * k), h = Math.round((y1 - y0) * k), bar = Math.round(24 * k), gap = Math.round(8 * k);
    const across = h > w, canvas = document.createElement("canvas");
    try {
      canvas.width = across ? w * 2 + gap : w; canvas.height = across ? bar + h : (bar + h) * 2 + gap;
      const g = canvas.getContext("2d");
      g.fillStyle = "#171717"; g.fillRect(0, 0, canvas.width, canvas.height);
      g.font = "600 " + 12 * k + "px ui-sans-serif, system-ui, sans-serif"; g.textBaseline = "middle";
      pair.forEach((shot, i) => {
        const x = across ? i * (w + gap) : 0, y = across ? 0 : i * (bar + h + gap), from = shot.width / innerWidth;
        g.fillStyle = "#fafafa"; g.fillText(i ? "After" : "Before", x + 8 * k, y + bar / 2);
        g.drawImage(shot, x0 * from, y0 * from, (x1 - x0) * from, (y1 - y0) * from, x, y + bar, w, h);
        g.save();
        g.beginPath(); g.rect(x, y + bar, w, h); g.clip();
        g.translate(x - (x0 + sx) * k, y + bar - (y0 + sy) * k); g.scale(k, k);
        const cut = { x: x0 + sx, y: y0 + sy, w: x1 - x0, h: y1 - y0 }, spots = [];
        changes.forEach(({ box, move, shift }, n) => {
          const now = box.after;
          if (!i) markMove(g, n + 1, null, box.before, cut, spots);
          // A nudge starts where the element would sit now without it: other changes may have moved its surroundings.
          else if (now) markMove(g, n + 1, shift && !move ? { x: now.x - shift.dx, y: now.y - shift.dy, w: now.w, h: now.h } : box.before, now, cut, spots);
        });
        g.restore();
      });
      const blob = (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
      let out = await blob("image/webp", 0.9);
      if (!out || out.size > MAX_BYTES) out = await blob("image/jpeg", 0.8);
      return out && out.size <= MAX_BYTES ? out : null;
    } finally {
      pair.forEach((shot) => shot.close());
      canvas.width = canvas.height = 0;
    }
  }
  async function finishMove() {
    if (tool !== "move" || moveBlock) return;
    const entries = mover.changes();
    // Nothing differs from the published page: Done leaves the tool.
    if (!entries.length) return post({ type: "key", key: "Escape" });
    if (entries.length > ${MAX_MOVE_CHANGES}) return post({ type: "move-over" });
    const session = ++moveSession, stale = () => session !== moveSession;
    mover.stop();
    moveBlock = moveCover();
    keepPaths(entries);
    const changes = entries.map((entry) => entry.change), target = changes[0].target;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const { box } of changes) for (const b of [box.before, box.after]) if (b) {
      left = Math.min(left, b.x - scrollX); top = Math.min(top, b.y - scrollY);
      right = Math.max(right, b.x + b.w - scrollX); bottom = Math.max(bottom, b.y + b.h - scrollY);
    }
    const across = grow(left, right, 640, innerWidth), down = grow(top, bottom, 360, innerHeight), at = [scrollX, scrollY];
    const r = entries[0].element.getBoundingClientRect();
    // A picture that can't be taken stays null: the comment still carries what changed.
    let image = null;
    try {
      const after = await captureViewport(host, stale);
      const before = after && !stale() ? await mover.published(() => captureViewport(host, stale)) : null;
      if (before && !stale()) image = await beforeAfter(before, after, across, down, changes, at);
    } catch (e) {}
    // Left before the pictures were done: nobody writes this comment.
    if (stale()) return;
    const n = ++shots;
    post({ type: "area", selector: target.selector, label: target.label.slice(0, ${MAX_COMMENT_LABEL}), ox: 0, oy: 0, ow: 1000, oh: 1000, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, changes, shot: n });
    post({ type: "area-shot", shot: n, image });
  }

  /**
   * Rulers along the top and left edges, in the page's own pixels, with guides: drag one out of a ruler, drag it to
   * move it, drag it back onto the ruler (or double-click it) to remove it. Guides sit in the page, so they scroll with it.
   */
  const RULER = 18;
  const rulerX = document.createElement("canvas"), rulerY = document.createElement("canvas"), corner = document.createElement("div");
  rulerX.className = "ru x"; rulerY.className = "ru y"; corner.className = "ru c";
  const guideLayer = document.createElement("div");
  let guides = [];
  function paintRuler(canvas, horizontal) {
    const dpr = devicePixelRatio || 1, length = (horizontal ? innerWidth : innerHeight) - RULER, offset = (horizontal ? scrollX : scrollY) + RULER;
    const w = horizontal ? length : RULER, h = horizontal ? RULER : length;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      canvas.style.width = w + "px"; canvas.style.height = h + "px";
    }
    const g = canvas.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const css = getComputedStyle(host), tick = css.getPropertyValue("--tick").trim(), label = DARK ? "#a1a1aa" : "#64748b";
    g.font = "9px ui-sans-serif, system-ui, sans-serif";
    g.textAlign = "center";
    for (let v = Math.ceil(offset / 10) * 10; v < offset + length; v += 10) {
      const at = Math.round(v - offset) + 0.5, size = v % 100 === 0 ? 6 : v % 50 === 0 ? 4 : 2;
      g.fillStyle = tick;
      if (horizontal) g.fillRect(at, RULER - size, 1, size); else g.fillRect(RULER - size, at, size, 1);
      if (v % 100) continue;
      g.fillStyle = label;
      if (horizontal) g.fillText(String(v), at, 9);
      else { g.save(); g.translate(9, at); g.rotate(-Math.PI / 2); g.fillText(String(v), 0, 0); g.restore(); }
    }
    // Mesurer's red: the guides (the top ruler marks the upright ones, the left one the level ones), and the extents of
    // the element the tool is on, each with its position over a fade of the ruler's surface.
    const red = "#ef4444", surface = css.getPropertyValue("--sf").trim();
    const mark = (page, labelled) => {
      const at = Math.round(page - offset) + 0.5;
      if (at < 0 || at > length) return;
      g.fillStyle = red;
      if (horizontal) g.fillRect(at - 0.5, 0, 1, RULER); else g.fillRect(0, at - 0.5, RULER, 1);
      if (!labelled) return;
      const text = String(Math.round(page)), width = g.measureText(text).width + 6;
      g.fillStyle = surface;
      if (horizontal) g.fillRect(at - width / 2, 0, width, 11); else g.fillRect(0, at - width / 2, 11, width);
      g.fillStyle = red; g.font = "600 9px ui-sans-serif, system-ui, sans-serif";
      if (horizontal) g.fillText(text, at, 9);
      else { g.save(); g.translate(9, at); g.rotate(-Math.PI / 2); g.fillText(text, 0, 0); g.restore(); }
      g.font = "9px ui-sans-serif, system-ui, sans-serif";
    };
    for (const guide of guides) if ((guide.axis === "v") === horizontal) mark(guide.at, false);
    const on = tool !== "browse" && (picked || hovered);
    if (on && on.isConnected) {
      const r = on.getBoundingClientRect(), scroll = horizontal ? scrollX : scrollY;
      mark((horizontal ? r.left : r.top) + scroll, true);
      mark((horizontal ? r.right : r.bottom) + scroll, true);
    }
  }
  function drawRulers() {
    const on = view.rulers;
    for (const el of [rulerX, rulerY, corner, guideLayer]) el.style.display = on ? "" : "none";
    if (!on) return;
    paintRuler(rulerX, true);
    paintRuler(rulerY, false);
    const doc = document.documentElement;
    guideLayer.innerHTML = "";
    for (const guide of guides) {
      const line = document.createElement("div");
      line.className = "gd " + guide.axis;
      line.style.cssText = guide.axis === "h" ? "top:" + guide.at + "px;width:" + doc.scrollWidth + "px" : "left:" + guide.at + "px;height:" + doc.scrollHeight + "px";
      line.onpointerdown = (e) => dragGuide(e, guide);
      line.ondblclick = () => { guides = guides.filter((g) => g !== guide); redraw(); };
      line.title = guide.axis === "h" ? "y " + px(guide.at) : "x " + px(guide.at);
      guideLayer.appendChild(line);
    }
  }
  // A guide follows the pointer until it's let go; over a ruler, or out of the page, it goes. The window listens, since
  // every redraw replaces the guide's line.
  function dragGuide(e, guide) {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    if (!guides.includes(guide)) guides.push(guide);
    const place = (ev) => {
      const client = guide.axis === "h" ? ev.clientY : ev.clientX;
      guide.at = client + (guide.axis === "h" ? scrollY : scrollX);
      guide.out = client < RULER || client > (guide.axis === "h" ? innerHeight : innerWidth);
      drawTools();
      tag((guide.axis === "h" ? "y " : "x ") + px(guide.at), ev.clientX + 12, ev.clientY + 12, "d");
    };
    const done = () => {
      dragging = null;
      removeEventListener("pointermove", place, true);
      removeEventListener("pointerup", done, true);
      removeEventListener("pointercancel", done, true);
      if (guide.out) guides = guides.filter((g) => g !== guide);
      redraw();
    };
    // Under a tool these window listeners hear nothing (held), so the drag goes through there too.
    dragging = (ev) => (ev.type === "pointermove" ? place(ev) : done());
    addEventListener("pointermove", place, true);
    addEventListener("pointerup", done, true);
    addEventListener("pointercancel", done, true);
    place(e);
  }
  rulerX.onpointerdown = (e) => dragGuide(e, { axis: "h", at: 0 });
  rulerY.onpointerdown = (e) => dragGuide(e, { axis: "v", at: 0 });
  shadow.append(guideLayer, fx, rulerX, rulerY, corner);
  guideLayer.style.cssText = "position:absolute;left:0;top:0";

  // X-ray: every element's box, outlined. Outlines take no room, so the layout doesn't move.
  const xrayStyle = document.createElement("style");
  xrayStyle.textContent = "*:not(drop-comments){outline:1px solid oklch(0.62 0.18 255) !important;outline-offset:-1px !important}";
  function setView(next) {
    const pins = next.pins !== false, only = new Set(Array.isArray(next.only) ? next.only.filter((id) => typeof id === "string") : []);
    // While the eye hides comments, one Drop stops showing on its own leaves with ViteHub's pop-out (data-leaving): a
    // copy of its pin and area plays it once the page drew without it.
    const gone = view.pins || pins ? [] : [...view.only].filter((id) => !only.has(id));
    const ghosts = gone.flatMap((id) => Array.from(marks.querySelectorAll('[data-id="' + CSS.escape(id) + '"],[data-for="' + CSS.escape(id) + '"]'), (el) => {
      const ghost = el.cloneNode(true);
      ghost.classList.remove("in");
      ghost.removeAttribute("data-id"); ghost.removeAttribute("data-for"); ghost.removeAttribute("data-active");
      ghost.dataset.leaving = "true";
      return ghost;
    }));
    view.pins = pins; view.only = only;
    view.rulers = Boolean(next.rulers);
    view.style = next.style === "pin" ? "pin" : "card";
    view.me = next.me && typeof next.me.name === "string" ? { name: next.me.name, image: typeof next.me.image === "string" ? next.me.image : null } : null;
    if (Boolean(next.xray) !== xrayStyle.isConnected) { if (next.xray) document.head.appendChild(xrayStyle); else xrayStyle.remove(); }
    view.xray = Boolean(next.xray);
    render(); redraw();
    if (pins) leave.replaceChildren();
    for (const ghost of ghosts) {
      leave.appendChild(ghost);
      setTimeout(() => ghost.remove(), ${commentLeaveMs});
    }
  }
  addEventListener("scroll", () => { if (tool !== "browse" || view.rulers) redraw(); }, { capture: true, passive: true });
  drawRulers();

  // Comark's zoom is a modal <dialog>, which makes the rest of the page inert, this layer included. While it's open the
  // layer lives in the dialog, so a tool still takes the pointer over the zoom, and it returns to the page on close.
  // The dialog is already gone by then (comark-zoom removes it rather than closing it), with the layer in it.
  const onZoom = (e) => {
    zoom = e.detail && e.detail.layer && e.detail.content && e.detail.item && e.detail.copyOf ? e.detail : null;
    const dialog = zoom && zoom.dialog;
    if (dialog && host.parentNode !== dialog) { host.setAttribute("data-zoomed", ""); dialog.appendChild(host); }
    for (const ink of draft.querySelectorAll(".zink")) ink.style.display = zoom && ink.zoomOf === zoom.item ? "" : "none";
    render();
  };
  document.addEventListener("comark-zoom:open", onZoom);
  document.addEventListener("comark-zoom:change", onZoom);
  document.addEventListener("comark-zoom:close", () => {
    zoom = null;
    host.removeAttribute("data-zoomed");
    if (host.parentNode !== document.documentElement) document.documentElement.appendChild(host);
    render();
  });

  // Paper is light and takes no pins: a dark doc prints in its light colors, and comments stay on screen. Any print of
  // the frame does this, the reader's own Ctrl+P too.
  const printStyle = document.createElement("style");
  printStyle.textContent = "@media print{drop-comments,drop-bubble,drop-ins{display:none!important}}@media screen{[data-drop-print]{display:none!important}}[data-drop-print] p{white-space:pre-wrap;overflow-wrap:anywhere}";
  document.head.appendChild(printStyle);
  let printedDark = false;
  addEventListener("beforeprint", () => {
    printedDark = THEMED && document.documentElement.classList.contains("dark");
    if (printedDark) { document.documentElement.classList.remove("dark"); document.documentElement.classList.add("light"); }
  });
  addEventListener("afterprint", () => {
    removePrintNotes();
    if (printedDark) { document.documentElement.classList.add("dark"); document.documentElement.classList.remove("light"); }
  });

  const removePrintNotes = () => document.querySelectorAll("[data-drop-print]").forEach((node) => node.remove());
  const addPrintNotes = (notes) => {
    removePrintNotes();
    if (!notes.length) return;
    const el = (tag, ...children) => { const node = document.createElement(tag); node.append(...children); return node; };
    const files = (list) => list.length ? [el("p", ...list.flatMap((file) => [Object.assign(el("a", file.name), { href: file.href }), " "]))] : [];
    const said = (message) => [el("p", el("strong", message.by + ": "), message.body), ...files(message.files)];
    const items = notes.map((note) => {
      const where = note.quote ? el("blockquote", el("p", note.quote)) : el("p", el("em", note.kind === "page" ? "Whole page" : note.label || "An element"));
      const suggestion = note.suggestion ? [el("p", el("em", note.suggestion))] : [];
      const replies = note.replies.length ? [el("ul", ...note.replies.map((reply) => el("li", ...said(reply))))] : [];
      return Object.assign(el("li", where, ...said(note), ...suggestion, ...replies), { value: note.n });
    });
    const shapeRisk = legacyAreaRisk(), byLabel = new Map();
    const places = notes.map((note) => {
      if (note.kind === "page") return null;
      if (note.kind === "text") {
        const range = note.quote && findRange(note);
        if (!range) return null;
        const end = range.cloneRange();
        end.collapse(false);
        return end;
      }
      const target = elementForMarker(note, shapeRisk, byLabel);
      if (!target) return null;
      const range = document.createRange();
      if (/^(img|video|svg|table|iframe|canvas)$/i.test(target.localName)) range.setStartAfter(target);
      else { range.selectNodeContents(target); range.collapse(false); }
      return range;
    });
    // Last first, so two threads on one passage read in order.
    for (let i = places.length - 1; i >= 0; i--) {
      if (!places[i]) continue;
      const mark = el("sup", "[" + notes[i].n + "]");
      mark.setAttribute("data-drop-print", "");
      places[i].insertNode(mark);
    }
    const section = el("section", el("h2", "Comments"), el("ol", ...items));
    section.setAttribute("data-drop-print", "");
    article.append(section);
  };

  // Export as PDF waits for what a doc loads late, so the PDF has it. A doc script that fills the page only near the
  // screen (DEFERRED_FILES_SCRIPT and EMBEDS_SCRIPT in shared/documents.ts) listens for "drop:print" on document,
  // passes event.detail.waitUntil a promise that settles once its part is on the page, and calls event.detail.progress
  // each time a piece of it arrives. Then the images decode and the dialog opens. It opens anyway once nothing has
  // moved for 10 s, or after 2 minutes, with whatever is still missing. The reader's own Ctrl+P can't wait.
  let printing = false;
  const exportPdf = async (title, notes = []) => {
    if (printing) return;
    printing = true;
    const started = Date.now();
    let moved = started;
    const progress = () => { moved = Date.now(); };
    const waits = [];
    const waitUntil = (promise) => { waits.push(Promise.resolve(promise).finally(progress)); };
    // Lazy images load as soon as their file comes, so the PDF has them even when another wait runs out the clock.
    for (const image of document.images) image.loading = "eager";
    document.dispatchEvent(new CustomEvent("drop:print", { detail: { waitUntil, progress } }));
    const decoded = Promise.allSettled(waits).then(() => Promise.allSettled([...document.images].map((image) => {
      image.loading = "eager";
      return image.decode().finally(progress);
    })));
    await new Promise((resolve) => {
      const done = () => { clearInterval(stalled); resolve(); };
      const stalled = setInterval(() => {
        if (Date.now() - moved >= 10000 || Date.now() - started >= 120000) done();
      }, 250);
      void decoded.then(done);
    });
    printing = false;
    if (typeof title === "string" && title) document.title = title;
    addPrintNotes(notes);
    print();
  };

  // The Marker holds the page still.
  ${KEY_SCROLL}
  const keyScroll = keyScroller(() => tool === "mark");
  ${PALETTE_KEY}
  let viewerKeys = [], viewerUndo = false;

  let pendingFocus;
  let focusTimer;
  const focusMarker = (m) => {
    const marker = markers.find((entry) => entry.id === m.id);
    const range = marker?.kind === "text" && marker.quote ? findRange(marker) : null;
    const node = marker?.kind === "text" ? range?.startContainer : elementForMarker(marker);
    const anchor = node?.nodeType === 1 ? node : node?.parentElement;
    if (anchor) anchor.dispatchEvent(new Event("drop:reveal-anchor", { bubbles: true }));
    active = m.id; render();
    const pinOf = () => (typeof m.id === "string" && (marks.querySelector('[data-slot="comment-mark-pin"][data-id="' + CSS.escape(m.id) + '"]') || bubbles.get(m.id)
      || (draftThreads.get(anchor)?.includes(marker) && anchor))) || null;
    const dot = pinOf();
    pendingFocus = anchor || dot ? null : m;
    if (dot) scrollTo({ top: Math.max(0, dot.getBoundingClientRect().top + scrollY - innerHeight / 3), behavior: "smooth" });
    if (dot && m.open) setTimeout(() => {
      const pin = pinOf();
      if (pin && active === m.id) { const r = pin.getBoundingClientRect(); post({ type: "marker", id: m.id, clientX: r.right, clientY: r.top, focused: true }); }
    }, 500);
    clearTimeout(focusTimer);
    focusTimer = setTimeout(() => { active = null; render(); }, 2200);
  };
  document.addEventListener("drop:anchors-ready", () => { if (pendingFocus) focusMarker(pendingFocus); });
  let pageLink = "";
  function linkAnchors() {
    if (!pageLink) return;
    document.querySelectorAll("a.cl-anchor").forEach((a) => {
      const hash = a.dataset.dropHash || a.getAttribute("href") || "";
      if (!hash.startsWith("#")) return;
      a.dataset.dropHash = hash;
      a.href = pageLink + hash;
    });
  }
  document.addEventListener("drop:morphed", () => { linkAnchors(); render(); });
  // A pull's scope shows another file (comark-diff): the pins of the file it hid must not stay where they were.
  document.addEventListener("comark:select", () => render());

  window.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || !m.__drop || e.source !== parent) return;
    if (m.type === "markers") { markers = m.markers; if (!pinsPrimed) { pinsPrimed = true; for (const x of markers) seenPins.add(x.id); } if (pendingFocus) focusMarker(pendingFocus); else render(); }
    if (m.type === "clear-selection") { getSelection().removeAllRanges(); if (lastQuote) post({ type: "selection", clear: true }); lastQuote = ""; if (highlights) CSS.highlights.delete("vh-comment-draft"); if (drafted) { drafted = null; quietUntil = Date.now() + 3000; render(); } }
    if (m.type === "hold-selection" && lastRange) { drafted = lastRange; if (highlights) CSS.highlights.set("vh-comment-draft", new Highlight(drafted)); render(); if (matchMedia("(pointer: coarse)").matches) { if (lastQuote) post({ type: "selection", clear: true }); lastQuote = ""; getSelection()?.removeAllRanges(); } }
    // Answered once the page is held, so Drop can take focus without the page seeing it go (EVENT_HOLD).
    if (m.type === "tool" && m.tool === "move" && m.move && AUTHORED && !createMove) loadMove(m.move);
    if (m.type === "tool") waitMove(m.tool === "move" && AUTHORED && !createMove && !m.move);
    if (m.type === "tool" && (/^(browse|comment|measure|mark)$/.test(m.tool) || (m.tool === "move" && createMove))) { pointComments = m.pointComments === true; clickComments = m.clickComments === true; if (m.pen) setPen(m.pen); setTool(m.tool); post({ type: "tool", tool }); }
    if (m.type === "viewer-shortcuts") { viewerKeys = Array.isArray(m.keys) ? m.keys : []; viewerUndo = m.undo === true; }
    if (m.type === "pen") setPen(m);
    if (m.type === "swipe") { swipeOn = m.on === true; if (!swipeOn) stopSwipe(); }
    if (m.type === "menu") menuOn = m.on === true;
    if (m.type === "pick-at") commentAt(m.x, m.y);
    // The only listener here that can stop a scroll, so it is on the page just while Drop takes the pull.
    if (m.type === "pull") {
      const zone = Number(m.zone) > 0 ? Number(m.zone) : 0;
      if (!zone !== !pullZone) window[zone ? "addEventListener" : "removeEventListener"]("touchmove", pullMove, { passive: false });
      pullZone = zone;
      if (!zone) pull = null;
    }
    if (m.type === "selection-scope" && m.scope !== selectionScope) { selectionScope = m.scope; cursors.resetSelection(); }
    // Other people's cursors on this page, from Drop's presence room, and whether this reader shares theirs.
    if (m.type === "cursors" && Array.isArray(m.cursors)) {
      const was = sharePointer;
      sharePointer = m.share === true;
      if (was && !sharePointer) presenceLeave();
      const spot = (c) => typeof c.selector === "string" && Number.isFinite(c.x) && Number.isFinite(c.y);
      const selection = (s) => s && typeof s.selector === "string" && Number.isInteger(s.start) && Number.isInteger(s.end) && s.start >= 0 && s.end > s.start;
      cursors.set(m.cursors.filter((c) => c && typeof c.key === "string" && typeof c.name === "string" && typeof c.color === "string" && (spot(c) || selection(c.selection))).slice(0, 50));
    }
    if (m.type === "mark" && m.do === "undo") undoMark();
    if (m.type === "mark" && m.do === "done") finishMark();
    if (m.type === "move" && tool === "move" && !moveBlock) {
      if (m.do === "undo") mover.undo();
      if (m.do === "redo") mover.redo();
      if (m.do === "done") finishMove();
    }
    if (m.type === "move" && m.do === "reset") resetMove();
    if (m.type === "view") setView(m);
    if (m.type === "clear-area") { draft.innerHTML = ""; setDrawn(null); zoomDraft(); }
    if (m.type === "cancel-shot" && typeof m.shot === "number") liveShots.delete(m.shot);
    // How much of the right edge Drop's floating panel covers. Drop's own documents read it to stay clear.
    if (m.type === "inset") {
      document.documentElement.style.setProperty("--drop-inset", (Number(m.right) || 0) + "px");
      document.documentElement.style.setProperty("--drop-bottom", (Number(m.bottom) || 0) + "px");
      render();
    }
    // Export as PDF: the browser's print dialog for this document alone, under the drop's title (the PDF's file name).
    // Only Markdown frames may open it (previewSandbox in app/utils/feedback.ts); elsewhere the browser ignores it.
    if (m.type === "print") void exportPdf(m.title, m.comments);
    // How wide a Markdown doc's text runs (DOC_WIDTHS in shared/documents.ts).
    if (m.type === "width" && typeof m.column === "string") { document.documentElement.style.setProperty("--drop-column", m.column); render(); }
    // A root class hides the outline and the properties box in Zen and tells comark-outline to recalculate its placement.
    if (m.type === "zen") { document.documentElement.classList.toggle("drop-zen", m.on === true); render(); }
    // The comment whose thread Drop shows, if any: its card stays raised and its text marked while it's open.
    if (m.type === "active") {
      opened = typeof m.id === "string" ? m.id : null;
      floating = Boolean(opened) && m.floating !== false;
      if (pendingFocus && pendingFocus.id !== opened) pendingFocus = null;
      covered = m.covered === true; emphasise(); if (pinMode()) render(); else placeDraft();
    }
    // Pin style: the composer opened below the fold scrolls the page until it shows.
    // The drop's own link: each heading's # points at it with the section's #id (see the click handler).
    if (m.type === "page-link" && typeof m.href === "string" && /^https?:\/\//.test(m.href)) {
      pageLink = m.href.split("#")[0];
      linkAnchors();
    }
    // A link to a section (Drop's address with #id): the page opens there.
    if (m.type === "heading" && typeof m.id === "string") { const to = document.getElementById(m.id); if (to) to.scrollIntoView({ block: "start" }); }
    if (m.type === "scroll-by" && typeof m.y === "number") scrollBy({ top: m.y, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    if (m.type === "scroll-key") keyScroll(m.key, m.shift === true);
    if (m.type === "focus") focusMarker(m);
    if (m.type === "focus-draft") {
      let el;
      try { el = placed(m.selector); } catch { return; }
      if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  });
  // Escape under a tool unpicks the measured element, else goes to Drop, which closes what's open or puts the tool down.
  // Caught first, so Comark's zoom under the layer stays open.
  window.addEventListener("keydown", (e) => {
    // A label being typed takes the keys, but ⌘Enter puts it down and sends, and ⌘K opens Drop's palette.
    if (tool === "mark" && typingLabel()) {
      if (paletteKey(e)) { e.preventDefault(); e.stopPropagation(); return post({ type: "key", key: "meta_k" }); }
      return labelKey(e, () => { commitLabel(); finishMark(); });
    }
    // The screenshot and ink use viewport coordinates, including when the page still has keyboard focus.
    if (tool === "mark" && /^( |ArrowUp|ArrowDown|ArrowLeft|ArrowRight|PageUp|PageDown|Home|End)$/.test(e.key)) {
      e.preventDefault(); e.stopPropagation(); return;
    }
    // Move reads the keyboard itself: Escape ends a drag, then lets go of the element, then leaves.
    if (e.key !== "Escape" || !holds(tool)) return;
    e.stopPropagation();
    if (picked) { picked = null; return redraw(); }
    post({ type: "key", key: "Escape" });
  }, true);
  window.addEventListener("keydown", (e) => {
    const t = e.composedPath()[0];
    const root = t instanceof Element ? t.getRootNode() : document;
    const fromPickerButton = t instanceof HTMLButtonElement && root instanceof ShadowRoot && root.host.localName === "prototype-picker";
    // ⌘K opens Drop's palette from a page field or the prototype's own controls (PALETTE_KEY).
    if ((root === document || fromPickerButton) && paletteKey(e)) { e.preventDefault(); return post({ type: "key", key: "meta_k" }); }
    if (root !== document) return;
    // Escape the page used itself, to close its own dialog or menu, stays in the page. A native popover or modal dialog
    // takes it after this listener, so one that's open counts as the page's too.
    if (e.key === "Escape" && !e.defaultPrevented && !openLayer()) post({ type: "key", key: "Escape" });
    // Drop's tool shortcuts, for when the page has focus. Never while typing, and never once the page used the key.
    const typing = t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName));
    const key = e.key.toLowerCase();
    // The Marker's own keys: Enter sends the snapshot, ⌘Z or Ctrl+Z takes back the last stroke.
    if (tool === "mark" && !typing && !e.altKey && !e.defaultPrevented) {
      if (key === "enter") { e.preventDefault(); return finishMark(); }
      if ((e.metaKey || e.ctrlKey) && key === "z") { e.preventDefault(); return undoMark(); }
    }
    // ⌘Enter sends what Move changed. Enter alone is Move's own key, for the element's text.
    if (tool === "move" && (e.metaKey || e.ctrlKey) && key === "enter" && !e.defaultPrevented) { e.preventDefault(); return finishMove(); }
    if ((viewerKeys.length || viewerUndo) && tool !== "mark" && !typing && !e.defaultPrevented && !e.isComposing && !e.altKey && !openLayer()) {
      const modified = e.metaKey || e.ctrlKey;
      const shortcut = (e.shiftKey ? "Shift+" : "") + key.toUpperCase();
      const forwarded = modified
        ? viewerUndo && !e.shiftKey && key === "z" && "undo"
        : !lastQuote && getSelection()?.isCollapsed !== false && viewerKeys.includes(shortcut) && shortcut;
      if (forwarded) {
        e.preventDefault();
        if (!e.repeat) post({ type: "viewer-shortcut", key: forwarded });
        return;
      }
    }
    if (e.metaKey || e.ctrlKey || e.altKey || typing || e.defaultPrevented) return;
    // With text selected, C comments on it and E suggests an edit to it: the bar over it is outside the page's focus.
    if (lastQuote && (key === "c" || key === "e")) { e.preventDefault(); return post({ type: "key", key }); }
    if (key === "c" && !e.shiftKey && !e.repeat && !e.isComposing && !openLayer()) return post({ type: "key", key, tool });
    // Shift+D is Download and D is Draft, so the frame keeps them apart.
    if (key === "d" && e.shiftKey) post({ type: "key", key: "D", tool });
    else if (/^[vrsuxbpatzjklmd?[1-9]$/.test(key) || (tool === "mark" && key === "]")) post({ type: "key", key, tool });
    // An image's page (the one Drop takes point comments on) has no use for ← and →: Drop moves to the folder's next image.
    if (pointComments && (e.key === "ArrowLeft" || e.key === "ArrowRight")) post({ type: "key", key: e.key });
  });
  // While Drop shows a folder, a sideways swipe moves to its next card: the page reports the finger, and Drop decides.
  // Never from something that takes a sideways drag itself, such as a field, a canvas, a slider or a block that scrolls
  // sideways, nor under a tool, in the zoomed image, while pinch-zoomed in or with text selected.
  let swipeOn = false, swiping = false;
  const SIDEWAYS = "input, textarea, select, [contenteditable]:not([contenteditable='false']), canvas, video, audio, iframe, embed, object, [draggable='true'], [role='slider'], :popover-open, dialog[open]";
  function takesSideways(start) {
    for (let el = start; el; el = el.parentElement || (el.parentNode instanceof ShadowRoot ? el.parentNode.host : null)) {
      if (!(el instanceof Element)) continue;
      try { if (el.matches(SIDEWAYS)) return true; } catch {}
      const style = getComputedStyle(el);
      if (!/auto|manipulation|pan-x/.test(style.touchAction)) return true;
      if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(style.overflowX)) return true;
    }
    const root = document.scrollingElement;
    return Boolean(root && root.scrollWidth > root.clientWidth + 1);
  }
  const touchAt = (e, phase) => {
    const t = e.touches[0] || e.changedTouches[0];
    if (t) post({ type: "touch", phase, x: t.clientX, y: t.clientY });
  };
  const stopSwipe = () => { if (swiping) post({ type: "touch", phase: "cancel", x: 0, y: 0 }); swiping = false; };
  window.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return stopSwipe();
    swiping = swipeOn && tool === "browse" && !zoom && (visualViewport?.scale ?? 1) <= 1 && getSelection().isCollapsed && !takesSideways(e.composedPath()[0]);
    if (swiping) touchAt(e, "start");
  }, { passive: true, capture: true });
  window.addEventListener("touchmove", (e) => {
    if (!swiping) return;
    if (e.defaultPrevented || e.touches.length !== 1 || !getSelection().isCollapsed) return stopSwipe();
    touchAt(e, "move");
  }, { passive: true });
  window.addEventListener("touchend", (e) => { if (swiping) touchAt(e, "end"); swiping = false; }, { passive: true, capture: true });
  window.addEventListener("touchcancel", stopSwipe, { passive: true, capture: true });
  // A right click opens Drop's menu, except on a link, a field or selected text, where the browser's own is of use. A
  // Mac selects the word under the pointer before it sends the event, so the selection counts as it was at the press.
  let menuOn = false, selectedAtPress = null;
  const OWN_MENU = "a[href], input, textarea, select, [contenteditable]:not([contenteditable='false']), video, audio";
  window.addEventListener("pointerdown", (e) => {
    selectedAtPress = e.button === 2 || e.ctrlKey ? !getSelection().isCollapsed : null;
  }, { capture: true, passive: true });
  window.addEventListener("keydown", () => { selectedAtPress = null; }, true);
  window.addEventListener("contextmenu", (e) => {
    const selected = selectedAtPress ?? !getSelection().isCollapsed;
    selectedAtPress = null;
    if (!menuOn || selected || e.defaultPrevented || tool !== "browse") return;
    if (e.composedPath().some((el) => el instanceof Element && el.matches(OWN_MENU))) return;
    e.preventDefault();
    getSelection().removeAllRanges();
    post({ type: "menu", x: e.clientX, y: e.clientY });
  });
  // On a phone, a finger that starts in the bottom of the page and goes up pulls Drop's chat over it, as the home
  // gesture does: the page reports the finger and gives up that scroll. A tap, a press, a sideways or downward drag
  // stay the page's, and so does a drag from a field, a canvas or a block that scrolls on its own.
  let pullZone = 0, pull = null;
  const PULLS = "input, textarea, select, [contenteditable]:not([contenteditable='false']), canvas, video, audio, iframe, embed, object, [draggable='true'], [role='slider'], :popover-open, dialog[open]";
  function takesPull(start) {
    for (let el = start; el; el = el.parentElement || (el.parentNode instanceof ShadowRoot ? el.parentNode.host : null)) {
      if (!(el instanceof Element)) continue;
      try { if (el.matches(PULLS)) return true; } catch {}
      if (el === document.scrollingElement || el === document.body) continue;
      const style = getComputedStyle(el);
      if (!/auto|manipulation|pan-y/.test(style.touchAction)) return true;
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(style.overflowY)) return true;
    }
    return false;
  }
  const pullAt = (phase, y, e) => post({ type: "pull", phase, y, at: e.timeStamp });
  const stopPull = (e) => { if (pull?.held) pullAt("cancel", 0, e); pull = null; };
  const pullMove = (e) => {
    if (!pull) return;
    const t = e.touches[0];
    if (e.touches.length !== 1 || !t) return stopPull(e);
    if (!pull.held) {
      const dx = t.clientX - pull.x, dy = t.clientY - pull.y;
      if (!dx && !dy) return;
      if (dy >= 0 || -dy < Math.abs(dx) || e.defaultPrevented || !e.cancelable) return void (pull = null);
      pull.held = true;
      stopSwipe();
      pullAt("start", pull.y, e);
    }
    if (e.cancelable) e.preventDefault();
    pullAt("move", t.clientY, e);
  };
  window.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    pull = pullZone && e.touches.length === 1 && t.clientY >= innerHeight - pullZone && tool === "browse" && !zoom && (visualViewport?.scale ?? 1) <= 1 && getSelection().isCollapsed && !takesPull(e.composedPath()[0])
      ? { x: t.clientX, y: t.clientY, held: false }
      : null;
  }, { passive: true, capture: true });
  window.addEventListener("touchend", (e) => { if (pull?.held) pullAt("end", e.changedTouches[0]?.clientY ?? 0, e); pull = null; }, { passive: true, capture: true });
  window.addEventListener("touchcancel", stopPull, { passive: true, capture: true });
  window.addEventListener("resize", () => { render(); redraw(); });
  // A prototype's canvas moves its items with transforms, which no observer reports: its picker says when, each frame.
  document.addEventListener("canvasmove", () => { if (markers.length || drawn) repositionCanvas(); });
  // A web font that arrives late moves the words, and with them each comment's bubble and card.
  if (document.fonts) document.fonts.addEventListener("loadingdone", () => render());
  // So does a block that scrolls on its own, such as a wide table, under a comment in the margin.
  function scrollRail() {
    if (drafted || railHits.length !== markers.length) return render();
    const next = [];
    for (const { id, range, top } of railHits) {
      const rects = range.getClientRects(), last = rects[rects.length - 1];
      if (!last || last.top + scrollY !== top) return render();
      next.push(railHit(id, range, last, quoteLines(rects)));
    }
    const before = railHits.toSorted(railOrder);
    if (next.toSorted(railOrder).some((hit, i) => hit.id !== before[i].id)) return render();
    railHits = next;
    if (drawn) placeDraft();
  }
  let scrollUpdate = null;
  addEventListener("scroll", (e) => {
    if (!(e.target instanceof Element) || !railHits.length) return;
    if (!scrollUpdate) requestAnimationFrame(() => { const update = scrollUpdate; scrollUpdate = null; update(); });
    if (e.target.querySelector("pre, img:not(drop-bubble img), .cr-card")) scrollUpdate = render;
    else scrollUpdate ||= scrollRail;
  }, { capture: true, passive: true });
  // The page and every anchor: an area must follow its element even when the page keeps its size.
  const resized = new ResizeObserver(render);
  resized.observe(document.documentElement);
  if (article) article.addEventListener("drop-links-layout", () => { if (markers.length) render(); });
  // A slide can change without resizing, either by swapping an image or by replacing the slide. Drop's own changes
  // (the root's custom properties, its hosts and bubbles in the page) don't count: a bubble's hover ends a transition,
  // and drawing it again under the pointer would start the next one, many times a second.
  let reshowTimer = 0;
  const reshow = () => {
    if (reshowTimer || !markers.some((m) => m.kind !== "text" || commentTargets.scoped(m.selector))) return;
    reshowTimer = setTimeout(() => { reshowTimer = 0; render(); }, 100);
  };
  const ours = (el) => el === document.documentElement || Boolean(el.closest && el.closest("drop-comments, drop-bubble, drop-ins, [data-drop-capture-sandbox]"));
  const noTf = (s) => (s || "").replace(/(?:^|;)\s*transform\s*:[^;]*/gi, "").replace(/^;+|;+$|(?<=;);+/g, "").trim();
  const canvasTf = (r) => r.attributeName === "style" && document.documentElement.dataset.prototypeLayout === "canvas" && r.target.parentElement === document.body && r.target.hasAttribute("data-variant") && noTf(r.oldValue) === noTf(r.target.getAttribute("style"));
  new MutationObserver((records) => {
    if (records.some((r) => !ours(r.target) && !canvasTf(r) && (r.type !== "childList" ||
      [...r.addedNodes, ...r.removedNodes].some((node) => node.nodeType === 1 && !ours(node))))) reshow();
  }).observe(document.documentElement, { attributes: true, attributeOldValue: true, childList: AUTHORED, subtree: true, attributeFilter: ["class", "style", "hidden", "open", ...commentTargets.attributes] });
  document.addEventListener("transitionend", (e) => { if (!ours(e.target)) reshow(); }, true);
  document.documentElement.appendChild(host);
  document.head.appendChild(pageStyle);

  // Each video and audio starts where this reader stopped it last time. Drop keeps the spots (the frame's own storage
  // is gone on reload) and sends them as media-times; the frame reports a player's spot as it plays, pauses or seeks.
  let mediaSpots = {};
  let mediaPath = null;
  const mediaReported = new WeakMap();
  let mediaResumed = new WeakMap();
  const mediaIndex = (el) => Array.prototype.indexOf.call(document.querySelectorAll("video, audio"), el);
  const mediaSource = (el) => {
    const url = el.currentSrc;
    if (!url || el.srcObject) return;
    if (url === el.dataset.dropMediaObject) return el.dataset.dropMediaSource;
    if (/^https?:/.test(url) && url.length <= 2048) return url;
  };
  const resumeMedia = (el) => {
    if (mediaPath !== null && mediaPath !== location.pathname) return;
    const spot = mediaSpots[mediaIndex(el)];
    const source = mediaSource(el);
    if (!source || mediaResumed.get(el) === source || spot?.source !== source || el.readyState < 1 || !(el.duration > 0)) return;
    mediaResumed.set(el, source);
    if (Math.abs(spot.duration - el.duration) <= 1 && el.currentTime < 1) el.currentTime = spot.at;
  };
  const reportMedia = (e) => {
    const el = e.target;
    if (!(el instanceof HTMLMediaElement) || !(el.duration > 0) || !Number.isFinite(el.duration)) return;
    if (e.type === "loadedmetadata") return resumeMedia(el);
    // While it plays, every few seconds is close enough.
    const now = performance.now();
    if (e.type === "timeupdate" && now - (mediaReported.get(el) || 0) < 2000) return;
    mediaReported.set(el, now);
    const index = mediaIndex(el);
    const source = mediaSource(el);
    if (source && index >= 0 && index < 100) post({ type: "media-time", index, source, at: e.type === "ended" ? 0 : el.currentTime, duration: el.duration });
  };
  for (const type of ["loadedmetadata", "timeupdate", "pause", "seeked", "ended"]) document.addEventListener(type, reportMedia, true);
  window.addEventListener("message", (e) => {
    if (e.source !== parent || !e.data || !e.data.__drop || e.data.type !== "media-times") return;
    const path = typeof e.data.path === "string" ? e.data.path : null;
    if (path !== null && path !== location.pathname) return;
    if (path !== mediaPath) mediaResumed = new WeakMap();
    mediaPath = path;
    mediaSpots = e.data.times && typeof e.data.times === "object" ? e.data.times : {};
    document.querySelectorAll("video, audio").forEach(resumeMedia);
  });
  // A new version loads hidden in a second frame. Drop reads where this page is scrolled, by the first element with an
  // id in view, else by fraction, and the new page scrolls there once its styles have loaded, then answers.
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== parent || !m || !m.__drop) return;
    const root = document.scrollingElement || document.documentElement;
    if (m.type === "scroll-read") {
      let anchor = null;
      if (root.scrollTop > 0)
        for (const el of document.body.querySelectorAll("[id]")) {
          const box = el.getBoundingClientRect();
          if (box.bottom <= 0 || box.top >= innerHeight || !box.height || /fixed|sticky/.test(getComputedStyle(el).position)) continue;
          if (!anchor) anchor = { id: el.id, top: box.top };
          if (box.top >= 0) { anchor = { id: el.id, top: box.top }; break; }
        }
      const span = root.scrollHeight - innerHeight;
      post({ type: "scroll-at", id: anchor ? anchor.id : "", top: anchor ? anchor.top : 0, fraction: span > 0 ? Math.min(1, root.scrollTop / span) : 0 });
    }
    if (m.type !== "settle") return;
    const at = m.at && typeof m.at.fraction === "number" ? m.at : null;
    const settle = () => {
      if (document.querySelector("style[data-drop-hold]")) return requestAnimationFrame(settle);
      const el = at && at.id ? document.getElementById(at.id) : null;
      if (at) root.scrollTo({ top: el ? root.scrollTop + el.getBoundingClientRect().top - at.top : at.fraction * (root.scrollHeight - innerHeight), behavior: "instant" });
      requestAnimationFrame(() => post({ type: "settled" }));
    };
    settle();
  });
  post({ type: "ready" });
  const documentLoaded = () => {
    if (document.querySelector("style[data-drop-hold]")) return requestAnimationFrame(documentLoaded);
    post({ type: "document-loaded" });
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => requestAnimationFrame(documentLoaded), { once: true });
  } else {
    requestAnimationFrame(documentLoaded);
  }
})();`

export const SWAP_IMAGE_SCRIPT = String.raw`(() => {
  let objectUrl = null;
  const revoke = () => {
    if (!objectUrl) return;
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  };
  addEventListener("pagehide", (event) => {
    if (!event.persisted) revoke();
  });
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== parent || !m || !m.__drop || m.type !== "swap-image") return;
    const img = document.querySelector("img[data-drop-page-image]");
    if (!img) return;
    if (m.data instanceof Blob) {
      const next = URL.createObjectURL(m.data);
      revoke();
      objectUrl = next;
      img.src = next;
    } else if (typeof m.src === "string") {
      revoke();
      img.src = m.src;
    }
  });
})()`

const EVENT_HOLD = String.raw`(() => {
  let hold = null;
  Object.defineProperty(self, "__dropHold", { value: (fn) => { hold = typeof fn === "function" ? fn : null; } });
  const POINTER = ["pointerdown", "pointerup", "pointermove", "pointerover", "pointerout", "pointerenter", "pointerleave", "pointercancel", "gotpointercapture", "lostpointercapture",
    "mousedown", "mouseup", "mousemove", "mouseover", "mouseout", "mouseenter", "mouseleave", "click", "dblclick", "auxclick", "contextmenu", "focus", "blur", "focusin", "focusout"];
  // While a prototype canvas's Hand is up (Space held, or a pan under way), its picker takes the pointer, so Space and a
  // drag pan under the comment tools too.
  const stop = (e) => { if (!hold || document.documentElement.hasAttribute("data-prototype-hand")) return; e.stopImmediatePropagation(); hold(e); };
  for (const type of POINTER) addEventListener(type, stop, true);
  // Passive, so scrolling never waits on them; Drop's layer takes pointer events, not these.
  for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"]) addEventListener(type, stop, { capture: true, passive: true });
})();`

export const OPAQUE_ORIGIN_SHIM = String.raw`(() => {
  if (self.origin !== "null") return;
  const memory = () => {
    const data = new Map();
    return {
      get length() { return data.size; },
      key: (index) => [...data.keys()][index] ?? null,
      getItem: (key) => (data.has(String(key)) ? data.get(String(key)) : null),
      setItem: (key, value) => { data.set(String(key), String(value)); },
      removeItem: (key) => { data.delete(String(key)); },
      clear: () => data.clear(),
    };
  };
  for (const name of ["localStorage", "sessionStorage"]) {
    try { window[name].length; } catch { Object.defineProperty(window, name, { value: memory(), configurable: true }); }
  }
  try { document.cookie; } catch {
    const jar = new Map();
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get: () => [...jar].map(([key, value]) => key + "=" + value).join("; "),
      set: (cookie) => {
        const [pair, ...attributes] = String(cookie).split(";");
        const at = pair.indexOf("=");
        const key = (at < 0 ? "" : pair.slice(0, at)).trim();
        const expired = attributes.some((attribute) => /^\s*max-age\s*=\s*(-\d+|0)\s*$/i.test(attribute) || (/^\s*expires\s*=/i.test(attribute) && Date.parse(attribute.split("=").slice(1).join("=")) < Date.now()));
        if (expired) jar.delete(key);
        else jar.set(key, (at < 0 ? pair : pair.slice(at + 1)).trim());
      },
    });
  }
  for (const method of ["pushState", "replaceState"]) {
    const original = history[method];
    history[method] = function (state, title, url) {
      try { return original.call(this, state, title, url); }
      catch { return original.call(this, state, title); }
    };
  }
})();`

const ERROR_REPORTER = String.raw`(() => {
  const seen = new Set();
  const full = () => seen.size >= 20;
  const text = (value) => {
    if (value instanceof Error) return value.name + ": " + value.message;
    if (typeof value === "string") return value;
    try { return JSON.stringify(value); } catch { return String(value); }
  };
  const report = (kind, message, source) => {
    message = String(message || "").slice(0, 500);
    const key = kind + message + (source || "");
    if (!message || seen.has(key) || full()) return;
    seen.add(key);
    parent.postMessage({ __drop: true, type: "runtime-error", kind, message, source: source ? String(source).slice(0, 300) : undefined }, "*");
  };
  addEventListener("error", (event) => {
    if (full()) return;
    const target = event.target;
    if (target && target !== window && (target.src || target.href)) return report("load", "Failed to load " + String(target.src || target.href).replace(location.origin, ""), target.tagName && target.tagName.toLowerCase());
    report("error", event.error ? text(event.error) : event.message, event.filename ? event.filename.replace(location.origin, "") + ":" + event.lineno : undefined);
  }, true);
  addEventListener("unhandledrejection", (event) => {
    if (!full()) report("rejection", "Unhandled rejection: " + text(event.reason));
  });
  const original = console.error;
  console.error = function (...args) {
    if (!full()) report("console", args.map(text).join(" "));
    return original.apply(this, args);
  };
})();`

const DROP_TOKEN =
  /var\(\s*--(?:background|foreground|muted|muted-foreground|card|border|primary|primary-foreground|destructive|code-background|chart-\d|positive|caution|negative)\s*[,)]/
const usesDropTheme = (html: string) => DROP_TOKEN.test(html) && !/--background\s*:/.test(html)

export { awaitsPicker, loadPicker } from "./prototype-picker"
const SCRIPT_SRC = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i
const PICKER_URL = /^(?:[^?#]*\/)?prototype\/assets\/picker\.js(?:[?#].*)?$/i
function isPastedPicker(source: string): boolean {
  return (
    /^\s*\/\/ Drop prototype picker\./.test(source) ||
    (/^\s*\(\s*\(\s*\)\s*=>\s*\{/.test(source) &&
      /\bdocument\.querySelectorAll\(\s*["'`]body\s*>\s*\[data-variant\]["'`]\s*\)/.test(source) &&
      /["'`]drop-prototype(?:-canvas)?:["'`]\s*\+\s*location\.pathname/.test(source))
  )
}
function withPicker(html: string): string {
  if (!PROTOTYPE.test(html)) return html
  if (picker === undefined) throw new Error("A prototype's frame needs the picker: await loadPicker() first.")
  const stripped = html.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi,
    (script, attributes: string, source: string) => {
      const src = SCRIPT_SRC.exec(attributes)
      const copy = src ? PICKER_URL.test(src[1] ?? src[2] ?? src[3] ?? "") : isPastedPicker(source)
      return copy ? "" : script
    },
  )
  const marked = prependToHead(stripped, "<script>self.__dropPicker = true;</script>")
  const script = `<script data-drop-picker>${picker.trimEnd()}</script>`
  return /<\/body>/i.test(marked)
    ? marked.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => script + "</body>")
    : marked + script
}

export const withVariantBar = (document: string, version?: string) =>
  prependToHead(
    document,
    `<script>self.__dropVariantBar = true;${version ? `self.__dropVersion = ${JSON.stringify(version)};` : ""}</script>`,
  )

export function embedDocument(html: string, dark: boolean): string {
  const theme = usesDropTheme(html) ? `<style data-drop-theme>${themeCss()}</style>` : ""
  return prependToHead(
    withPicker(html),
    `<script>${OPAQUE_ORIGIN_SHIM}</script>${theme}<script>document.documentElement.classList.toggle("dark", ${dark});</script>`,
  )
}

export function serverAppRuntime(): string {
  const annotator = ANNOTATOR_SCRIPT.replace("__COMMENTS_CSS__", () => JSON.stringify(COMMENTS_CSS))
    .replace("__MARKS_CSS__", () => JSON.stringify(MARKS_CSS))
    .replace("__AUTHORED__", "true")
    .replace("__THEMED__", "false")
    .replace("__DARK__", 'matchMedia("(prefers-color-scheme: dark)").matches')
  return String.raw`(() => {
  if (parent === window || parent.parent === parent) return;
  // A router's first replaceState drops the /preview/<port> prefix from the address, so each report strips it only when it is there.
  const report = () => parent.postMessage({ __drop: true, type: "location", path: (location.pathname.replace(/^\/preview\/\d+(?=\/|$)/, "") || "/") + location.search + location.hash }, location.origin);
  for (const method of ["pushState", "replaceState"]) {
    const original = history[method];
    history[method] = function (...args) {
      const result = original.apply(this, args);
      report();
      return result;
    };
  }
  addEventListener("popstate", report);
  addEventListener("hashchange", report);
  report();
  ${ERROR_REPORTER}
  ${EVENT_HOLD}
  const annotate = () => ${annotator};
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", annotate, { once: true });
  else annotate();
})();`
}

export function injectRuntime(html: string, dark: boolean, inset = 0, authored = false, viewerOrigin?: string): string {
  const theme =
    authored && !usesDropTheme(html)
      ? ""
      : `<style data-drop-theme>${themeCss()}</style><script>document.documentElement.classList.toggle("dark", ${dark});document.documentElement.classList.toggle("light", ${!dark});</script>`
  const pngBridge =
    viewerOrigin && viewerOrigin !== "null"
      ? `<script>document.addEventListener("drop:download-png", (event) => {
      if (parent === window || !event.cancelable || event.defaultPrevented) return;
      const { name, image } = event.detail || {};
      if (typeof name !== "string" || !(image instanceof Blob)) return;
      parent.postMessage({ __drop: true, type: "download-png", name, image }, ${JSON.stringify(viewerOrigin).replaceAll("<", "\\u003c")});
      event.preventDefault();
    });</script>`
      : ""
  const head = `<script>${ERROR_REPORTER}</script><script>${EVENT_HOLD}</script><script>${OPAQUE_ORIGIN_SHIM}</script>${pngBridge}${theme}<script>document.documentElement.style.setProperty("--drop-inset", "${inset || 0}px");</script>`
  const tail = `<script>${ANNOTATOR_SCRIPT.replace("__COMMENTS_CSS__", () => JSON.stringify(COMMENTS_CSS))
    .replace("__MARKS_CSS__", () => JSON.stringify(MARKS_CSS))
    .replace("__AUTHORED__", String(authored))
    .replace("__THEMED__", String(Boolean(theme)))
    .replace("__DARK__", String(dark))}</script>`
  let out = prependToHead(authored ? withPicker(html) : html, head)
  out = /<\/body>/i.test(out) ? out.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => tail + "</body>") : out + tail
  return out
}
