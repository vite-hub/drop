import ACTIVITY_CSS from "./comment-activity.css?raw"
import THEME from "./theme.css?raw"
import { prependToHead } from "./html-head"
import { CAPTURE } from "./viewport-capture"
import { MEASURE, MEASURE_CSS, measureColors } from "./measure"
import { COMMENT_ICON_SVG } from "./comment-icon"
import { REPLY_FACES, replyFacesCss } from "./reply-faces"
import { PRESENCE_CURSOR_STYLE, PRESENCE_CURSORS } from "./presence-cursors"
import { MAX_COMMENT_LABEL, MAX_INK_POINTS, MAX_INK_STROKES } from "./schemas"
import COMMENTS_CSS from "comark-comments/style.css?raw"
import MARKS_CSS from "@vite-hub/ui/comment-marks.css?raw"
import { commentLeaveMs } from "vite-hub/ui/headless"

const FONTS = `--font-sans: "Geist", ui-sans-serif, system-ui, sans-serif; --font-mono: "Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace;`

export const THEME_CSS = `@import url("https://fonts.googleapis.com/css2?family=Geist:wght@400..700&family=Geist+Mono:wght@400..600&display=swap");
${THEME}
:root { ${FONTS} }
html { background: var(--background); color: var(--foreground); font-family: var(--font-sans); font-size: 15px; line-height: 1.6; -webkit-font-smoothing: antialiased; }
body { margin: 0; }
code, kbd, pre, samp { font-family: var(--font-mono); }`

export const PLAN_AUTHORING_GUIDE = `Write one self-contained HTML document with inline <style> and <script>. Load libraries from a CDN (Chart.js, Mermaid, D3, KaTeX); they run as-is.
Drop shows the page full screen, so center a readable column (max-width ~760px) with its own padding.
When the page reads them, Drop injects its theme as CSS custom properties on :root and follows the reader's light/dark mode: --background, --foreground, --muted, --muted-foreground, --card, --border, --primary, --primary-foreground, --destructive, --code-background, --chart-1 … --chart-8 (use in order), --positive, --caution, --negative, --radius, --font-sans, --font-mono. Use them instead of fixed colors. Grayscale first: color only for chart series and status.
Readers comment by selecting text, or with the Comment tool by clicking an element or drawing a rectangle over any part of the page; clicks stay your page's own. Prefer real text, lists, and tables over text baked into images.
These are the same tokens T3 Code injects into HTML renders, so a page built for T3 looks the same here.`

export const ELEMENT_NAMING = String.raw`function pathOf(el, article) {
    const parts = [];
    while (el && el.nodeType === 1 && el !== document.documentElement && parts.length < 10) {
      let part = el.tagName.toLowerCase();
      if (el.id && /^[a-z][\w-]*$/i.test(el.id)) { parts.unshift("#" + el.id); break; }
      const same = el.parentElement ? Array.from(el.parentElement.children).filter((c) => c.tagName === el.tagName) : [];
      if (part === "table" && article && el.parentElement === article) part += ":nth-child(" + (same.indexOf(el) + 1) + " of table)";
      else if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(el) + 1) + ")";
      parts.unshift(part);
      el = el.parentElement;
    }
    return parts.join(" > ");
  }
  function labelOf(el) {
    const text = (el.innerText || el.getAttribute("alt") || "").trim().replace(/\s+/g, " ");
    const name = el.tagName.toLowerCase();
    return text ? name + ' "' + (text.length > 40 ? text.slice(0, 40) + "…" : text) + '"' : name;
  }

  function isDocumentHit(el, skip) {
    return el !== skip && el !== document.documentElement && !el.closest("drop-comments, drop-bubble, drop-ins, drop-edit");
  }

  // A rectangle anchors to the smallest element that holds it, never the script's own root (skip). What shows on top
  // counts first: the element on top and those it sits in. So a box drawn on an open tooltip or menu anchors to it, not
  // to a smaller row it covers. When only the page holds the box among those, any element under it counts.
  function anchorFor(left, top, right, bottom, skip) {
    const under = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2).filter((el) => isDocumentHit(el, skip));
    const smallest = (els) => {
      let best = null, bestArea = Infinity;
      for (const el of els) {
        const r = el.getBoundingClientRect(), area = r.width * r.height;
        if (r.width < 1 || r.height < 1 || r.left > left + 1 || r.top > top + 1 || r.right < right - 1 || r.bottom < bottom - 1) continue;
        if (area < bestArea) { best = el; bestArea = area; }
      }
      return best;
    };
    const front = under[0];
    const held = smallest(under.filter((el) => el !== document.body && front && el.contains(front))) || smallest(under) || front || document.body;
    // A box whose middle is on a sticky or fixed bar is about the bar, even where it spills past it: what holds the
    // box then is the page under the bar. When the pinned element is 0 tall, like Tailwind's sticky top-12 h-0 around
    // a bar, the bar is its outermost child under the box with a size.
    const layer = front && pinnedOf(front);
    if (!layer || layer === held || !held.contains(layer)) return held;
    let shown = front;
    for (let node = front; node && node !== layer; node = node.parentElement) {
      const r = node.getBoundingClientRect();
      if (r.width >= 1 && r.height >= 1) shown = node;
    }
    const r = layer.getBoundingClientRect();
    return r.width >= 1 && r.height >= 1 ? layer : shown;
  }

  // The sticky or fixed element that el is, or is in, which stays put while the page scrolls; null when there's none.
  // A fixed element that covers the whole viewport is the app's frame (the workspace), so it doesn't count.
  function pinnedOf(el) {
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
      const position = getComputedStyle(node).position;
      if (position !== "fixed" && position !== "sticky") continue;
      const r = node.getBoundingClientRect();
      if (position === "fixed" && r.left <= 0 && r.top <= 0 && r.right >= innerWidth - 1 && r.bottom >= innerHeight - 1) continue;
      return node;
    }
    return null;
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

export const INK = String.raw`const SVG = "http://www.w3.org/2000/svg";
  // The pointer is the tip: its size and colour, see-through for the marker. The arrow keeps the crosshair.
  function penCursor(pen) {
    if (pen.tool === "arrow") return "";
    if (pen.tool === "text") return "text";
    const d = Math.max(8, Math.ceil(pen.width) + 4), r = d / 2;
    const svg = '<svg xmlns="' + SVG + '" width="' + d + '" height="' + d + '"><circle cx="' + r + '" cy="' + r + '" r="' + Math.max(2, pen.width / 2) + '" fill="' + pen.color + '" fill-opacity="' + (pen.tool === "marker" ? 0.4 : 0.9) + '" stroke="#0a0a0a" stroke-opacity=".55"/></svg>';
    return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '") ' + r + " " + r + ", crosshair";
  }
  const pt = (p) => p[0].toFixed(1) + " " + p[1].toFixed(1);
  function smoothPath(points) {
    if (points.length === 1) return "M" + pt(points[0]) + "l0.1 0";
    let d = "M" + pt(points[0]);
    for (let i = 1; i < points.length - 1; i++) d += "Q" + pt(points[i]) + " " + pt([(points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2]);
    return d + "L" + pt(points[points.length - 1]);
  }
  // A hand-drawn arrow: the shaft bows a little unless Shift keeps it straight, and the head is two strokes along its end.
  function arrowPath(a, b, straight, width) {
    const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy) || 1, bow = straight ? 0 : Math.min(18, length * 0.08);
    const c = [(a[0] + b[0]) / 2 - (dy / length) * bow, (a[1] + b[1]) / 2 + (dx / length) * bow];
    const angle = Math.atan2(b[1] - c[1], b[0] - c[0]), head = Math.min(14, length * 0.4) + width;
    const side = (turn) => [b[0] - head * Math.cos(angle + turn), b[1] - head * Math.sin(angle + turn)];
    return "M" + pt(a) + "Q" + pt(c) + " " + pt(b) + "M" + pt(side(-0.5)) + "L" + pt(b) + "L" + pt(side(0.5));
  }
  const strokePath = (s) => (s.tool === "arrow" ? arrowPath(s.points[0], s.points[s.points.length - 1], s.straight, s.width) : smoothPath(s.points));
  // A label is a pill in the ink's colour, its words in system sans, white or near-black, whichever reads on that
  // colour. Its point is the middle of its left edge; its width is the stroke's size as a font size. Labels are measured
  // on a canvas, so the SVG on the page and the flattened screenshot agree, and a copy drawn off the page needs no layout.
  const labelFont = (size) => "600 " + size + "px ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif";
  let measurer = null;
  function labelBox(s) {
    measurer = measurer || document.createElement("canvas").getContext("2d");
    measurer.font = labelFont(s.width);
    const size = s.width, pad = Math.round(size * 0.45), h = Math.round(size * 1.5);
    const w = Math.ceil(measurer.measureText(s.text || "").width) + pad * 2;
    return { x: s.points[0][0], y: s.points[0][1] - h / 2, w, h, pad, r: Math.round(size * 0.35) };
  }
  function labelInk(hex) {
    const c = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] > 0.4 ? "#0a0a0a" : "#fff";
  }
  function paintLabel(group, s) {
    const b = labelBox(s), rect = document.createElementNS(SVG, "rect"), text = document.createElementNS(SVG, "text");
    rect.setAttribute("x", String(b.x)); rect.setAttribute("y", String(b.y));
    rect.setAttribute("width", String(b.w)); rect.setAttribute("height", String(b.h));
    rect.setAttribute("rx", String(b.r)); rect.setAttribute("fill", s.color);
    text.setAttribute("x", String(b.x + b.pad)); text.setAttribute("y", String(s.points[0][1]));
    text.setAttribute("dominant-baseline", "central"); text.setAttribute("fill", labelInk(s.color));
    text.setAttribute("style", "font: " + labelFont(s.width) + "; white-space: pre;");
    text.textContent = s.text;
    group.replaceChildren(rect, text);
  }
  function drawStroke(s, into) {
    if (s.tool === "text") {
      const group = document.createElementNS(SVG, "g");
      group.setAttribute("filter", "drop-shadow(0 1px 1.5px rgb(0 0 0 / .3))");
      paintLabel(group, s);
      into.appendChild(group);
      return group;
    }
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", strokePath(s));
    path.setAttribute("stroke", s.color);
    path.setAttribute("stroke-width", String(s.width));
    if (s.tool === "marker") path.setAttribute("class", "mk");
    into.appendChild(path);
    return path;
  }
  // The marker multiplies, so the words under it stay dark.
  function inkOn(g, list) {
    for (const s of list) {
      g.save();
      if (s.tool === "text") {
        const b = labelBox(s);
        const k = g.getTransform().a;
        g.shadowColor = "rgb(0 0 0 / .3)"; g.shadowBlur = 1.5 * k; g.shadowOffsetY = k;
        g.fillStyle = s.color;
        g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, b.r); g.fill();
        g.shadowColor = "transparent";
        g.font = labelFont(s.width); g.textBaseline = "middle"; g.fillStyle = labelInk(s.color);
        g.fillText(s.text, b.x + b.pad, s.points[0][1]);
        g.restore();
        continue;
      }
      g.globalAlpha = s.tool === "marker" ? 0.4 : 1;
      g.globalCompositeOperation = s.tool === "marker" ? "multiply" : "source-over";
      g.strokeStyle = s.color; g.lineWidth = s.width; g.lineCap = s.tool === "marker" ? "butt" : "round"; g.lineJoin = "round";
      g.stroke(new Path2D(strokePath(s)));
      g.restore();
    }
  }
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
        "left: " + b.x + "px; top: " + b.y + "px; width: " + (b.w + 2) + "px; height: " + b.h + "px; padding: 0 " + b.pad + "px;" +
        "border-radius: " + b.r + "px; background: " + s.color + "; color: " + labelInk(s.color) + "; caret-color: currentColor;" +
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
        if (x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 4 && y <= b.y + b.h + 4) return s;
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
      const p = pen();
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
      const p = [e.clientX, e.clientY], first = stroke.points[0];
      // Shift draws straight: a marker stays on its line, a pen and an arrow go point to point.
      if (stroke.tool === "arrow" || e.shiftKey) {
        stroke.straight = e.shiftKey;
        stroke.points = [first, stroke.tool === "marker" && e.shiftKey ? [p[0], first[1]] : p];
      } else {
        const last = stroke.points[stroke.points.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 2) stroke.points.push(p);
      }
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
      const s = stroke, a = s.points[0], b = s.points[s.points.length - 1];
      stroke = null;
      // An arrow this short is a slip.
      if (s.tool === "arrow" && Math.hypot(b[0] - a[0], b[1] - a[1]) < 10) return s.el.remove();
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
      chip.className = "chip"; chip.dataset.initials = initials(person.name); chip.style.background = faceTint(person.name);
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
    '.gp b{position:absolute;top:-6px;right:-6px;min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:8px;background:var(--background);color:var(--foreground);font:600 10px/16px var(--font-sans);font-variant-numeric:tabular-nums;box-shadow:0 0 0 1px var(--border)}' +
    // Who answered takes the count's place: their faces, ringed in the pin's own background.
    ${JSON.stringify(replyFacesCss(".rf", 16, "var(--background)", 7) + ".rf .chip[data-initials]::before{content:attr(data-initials)}.rf .more::before{content:attr(data-count)}")} +
    '[data-slot="comment-mark-pin"] > b.rf{position:absolute;display:flex;align-items:center;min-width:0;height:auto;padding:0;top:-8px;right:-8px;background:none;box-shadow:none}.rf .more{margin-left:2px;padding:0 4px;border-radius:8px;background:var(--background);color:var(--foreground);font:600 10px/16px var(--font-sans);box-shadow:0 0 0 1px var(--border)}' +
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
    '.ink path,.inkp path{fill:none;stroke-linecap:round;stroke-linejoin:round}.ink .mk,.inkp .mk{stroke-opacity:.4;stroke-linecap:butt}' +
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
    ${JSON.stringify(replyFacesCss("drop-bubble.cr-bub .rf", 14, "var(--foreground)", 7) + "drop-bubble.cr-bub .rf{pointer-events:none}drop-bubble.cr-bub .rf .chip[data-initials]::before{content:attr(data-initials)}drop-bubble.cr-bub .rf .more::before{content:attr(data-count)}")} +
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
  let covered = false;
  const highlights = typeof CSS !== "undefined" && CSS.highlights && typeof Highlight !== "undefined";

  ${ELEMENT_NAMING}
  ${PRESENCE_CURSORS}
  const query = (selector) => { try { return (selector && document.querySelector(selector)) || null; } catch (e) { return null; } };
  const BLOCK = /^(p|li|td|th|h[1-6]|blockquote|pre|figcaption|dd|dt|label|section|article|main|div)$/i;
  function blockOf(node) {
    let el = node.nodeType === 1 ? node : node.parentElement;
    while (el && el !== document.body && !BLOCK.test(el.tagName)) el = el.parentElement;
    return el || document.body;
  }

  function findRange(selector, quote) {
    for (const root of [query(selector), document.body]) {
      if (!root) continue;
      // Text that isn't drawn is never in a selection's quote: a <style> a block writes before itself, inside a
      // paragraph when it's an inline formula, a formula's TeX in its MathML's <annotation>, and its <mphantom> space.
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (node) => (node.parentElement && node.parentElement.closest("style, script, annotation, mphantom") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      const nodes = []; let text = "";
      while (walker.nextNode()) { nodes.push([walker.currentNode, text.length]); text += walker.currentNode.data; }
      let at = text.indexOf(quote), stop = at + quote.length;
      if (at < 0) {
        // A selection quotes a formula as it's drawn: a line between its symbols, and a letter such as k as the italic
        // 𝑘. The quote is matched again without whitespace and with each character in its plain form (NFKC), which
        // keeps where each one came from in the page's text. A character only a formula draws that way, such as 𝑘,
        // must land in a formula or match the original prose character exactly, so the k of "stock" doesn't take the
        // comment of the 𝑘 after it.
        const plain = (chars) => chars.normalize("NFKC").replace(/\s+/g, "");
        let bare = ""; const mathOnly = [];
        for (const char of quote) { const folded = plain(char); bare += folded; for (let k = 0; k < folded.length; k++) mathOnly.push(folded !== char ? char : null); }
        const starts = [], ends = [], inMath = [], originals = []; let squeezed = "";
        for (let n = 0; n < nodes.length; n++) {
          const [node, offset] = nodes[n], math = !!node.parentElement.closest("math");
          for (let i = 0; i < node.data.length; ) {
            const char = String.fromCodePoint(node.data.codePointAt(i)), folded = plain(char);
            for (let k = 0; k < folded.length; k++) { starts.push(offset + i); ends.push(offset + i + char.length); inMath.push(math); originals.push(char); }
            squeezed += folded; i += char.length;
          }
        }
        let from = bare ? squeezed.indexOf(bare) : -1;
        while (from >= 0 && mathOnly.some((only, k) => only && !inMath[from + k] && originals[from + k] !== only)) from = squeezed.indexOf(bare, from + 1);
        if (from < 0) continue;
        at = starts[from]; stop = ends[from + bare.length - 1];
      }
      const range = document.createRange();
      // Start snaps forward into the node that begins at the offset; end snaps back into the node that ends there.
      const locate = (offset, end) => { for (let i = nodes.length - 1; i >= 0; i--) if (end ? nodes[i][1] < offset : nodes[i][1] <= offset) return [nodes[i][0], offset - nodes[i][1]]; return [nodes[0][0], 0]; };
      const [sn, so] = locate(at, false), [en, eo] = locate(stop, true);
      range.setStart(sn, so); range.setEnd(en, Math.min(eo, en.data.length));
      return range;
    }
    return null;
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
  function drawInk(parentEl, box, m, left, top, width, height) {
    const sx = width / m.ink.w, sy = height / m.ink.h, k = Math.min(sx, sy);
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", m.resolved ? "inkp done" : "inkp");
    svg.style.left = left + "px"; svg.style.top = top + "px";
    for (const s of m.ink.strokes) drawStroke(Object.assign({}, s, { width: s.width * k, points: s.points.map(([x, y]) => [x * sx, y * sy]) }), svg);
    box.dataset.ink = "";
    parentEl.appendChild(svg);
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
    post({ type: "area", kind: "image", selector: pathOf(img, article), label: imageLabel(img), ox, oy, ow: thousandths(right, r.left, r.width) - ox, oh: thousandths(bottom, r.top, r.height) - oy, rect: { left, top, right, bottom } });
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

  function elementForMarker(marker, shapeRisk = legacyAreaRisk()) {
    if (!marker) return null;
    const exact = query(marker.selector);
    if (article && marker.kind === "area" && marker.areaLayout !== "plain" && (marker.earlier || (exact && shapeRisk(exact)))) return null;
    const wrapper = "div:is([data-wide], [data-fit]):has(> table)";
    const legacy = article && /^(.*\barticle) > table(?::nth-of-type\((\d+)\))?( > .+)?$/.exec(marker.selector || "");
    if (!legacy || query(legacy[1]) !== article || !article.querySelector(":scope > " + wrapper)) {
      return exact && (!marker.earlier || sameAnchor(exact, marker)) ? exact : null;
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
      if (candidate && sameAnchor(candidate, marker)) matches.push(candidate);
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
  // A tooltip that hides with visibility or opacity keeps its box, so its size alone doesn't tell.
  const shows = (el) => {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return false;
    return typeof el.checkVisibility !== "function" || el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  function standIn(el) {
    const variant = el.closest("[data-variant]");
    if (variant && !shows(variant)) return null;
    for (let node = el; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      if (shows(node)) return node;
      // The pin goes back once the element shows. A resize observer never reports an inline element such as a <b>, so
      // each hidden element around it is watched too: the one whose display changes is among them.
      resized.observe(node);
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
  function gutterPin(m, last, x) {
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
  // The page's pins from the last render, by comment: one that looks the same is moved, not drawn again, since a canvas
  // pan renders every frame and a new picture each time could flash.
  let lastPins = new Map();
  // ViteHub's pin is 28px (comment-marks.css). A point pin's bottom-left corner is the spot; a round one, for an area or
  // an image, is centered on it.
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
      return;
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
  }

  /** The comments that draw: all of them, or while the eye hides them, the ones Drop still shows (view.only). */
  const shownMarkers = () => (view.pins ? markers : markers.filter((m) => view.only.has(m.id)));
  function render() {
    lastPins = new Map(Array.from(marks.querySelectorAll(':scope > [data-slot="comment-mark-pin"][data-id]:not(.gp)'), (dot) => [dot.dataset.id, dot]));
    // Keep the margin and inline space when the eye hides comments, so the reader stays on the same line.
    const shown = shownMarkers();
    marks.style.display = view.pins || shown.length || drafting() ? "" : "none";
    const layer = zoom && zoomLayer(), zoomMarks = layer && layer.querySelector(".marks");
    const aside = zoomMarks && zoomAside(), asideMarks = aside && aside.querySelector(".marks");
    const unplaced = [], railed = [], standing = new Map();
    const pinOnStand = (marker, stand, rect) => {
      resized.observe(stand);
      const before = standing.get(stand) || 0;
      standing.set(stand, before + 1);
      placePin(marker, rect.right + scrollX + before * (PIN + 4), rect.top + scrollY, marks, true);
    };
    clearBubbles();
    // The quote is searched in its block first, then the whole page, so text that moved keeps its comment.
    const ranges = new Map(markers.filter((m) => m.kind === "text" && m.quote).map((m) => [m.id, findRange(m.selector, m.quote)]));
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
    // Every anchor is measured before anything draws: a read after a write lays the page out again, once per comment
    // on each frame of a canvas pan.
    const places = [];
    const shapeRisk = legacyAreaRisk();
    for (const m of markers) {
      if (m.kind === "image" || m.kind === "area") {
        // Placed from the anchor's current box, so areas and pins follow reflow.
        const el = elementForMarker(m, shapeRisk);
        if (!el) { unplaced.push(m.id); continue; }
        if (!shown.includes(m)) continue;
        resized.observe(el);
        const copy = zoom && zoomMarks && copyOf(el);
        if (zoom && (!copy || !shows(copy))) continue;
        // A hidden anchor keeps a pin, without its area, on what stands in for it until it shows again.
        if (!zoom && !shows(el)) {
          const stand = standIn(el);
          if (stand) places.push({ m, stand, rect: stand.getBoundingClientRect() });
          continue;
        }
        // While zoomed, only what the zoom shows draws, on its copy: the page's pins would float over the zoom.
        const r = (copy || el).getBoundingClientRect();
        const beside = copy && asideMarks && zoom.aside.contains(copy);
        const b = !copy ? { left: r.left + scrollX, top: r.top + scrollY, width: r.width, height: r.height } : beside ? inAside(r) : inLayer(r);
        places.push({ m, b, into: !copy ? marks : beside ? asideMarks : zoomMarks });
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
        // Outlined like an area, one box per line: a highlight alone can't draw a border, and its tint barely shows on
        // colored code. A line's pieces (one per token in highlighted code) join into one box.
        const lines = [];
        for (const r of rects) {
          if (!r.width) continue;
          const line = lines.find((l) => r.top < l.bottom && r.bottom > l.top);
          if (line) { line.left = Math.min(line.left, r.left); line.right = Math.max(line.right, r.right); line.top = Math.min(line.top, r.top); line.bottom = Math.max(line.bottom, r.bottom); }
          else lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
        }
        places.push({ m, range, last, lines, railedHere });
      }
    }
    const draftLines = drafting() && (pins || (wide && view.pins && !zoom)) ? drafted.getClientRects() : [];
    const pres = !zoom && !AUTHORED ? Array.from(document.querySelectorAll("pre:not(.mermaid)"), (pre) => [pre, pre.getBoundingClientRect()]) : [];
    const imgs = !zoom && article ? Array.from(article.querySelectorAll("img"), (img) => [img, img.getBoundingClientRect()]) : [];

    marks.innerHTML = "";
    if (zoomMarks) zoomMarks.innerHTML = "";
    if (asideMarks) asideMarks.innerHTML = "";
    for (const { m, b, into, stand, rect, range, last, lines, railedHere } of places) {
      // Side by side when several wait on the same element, so each can be clicked.
      if (stand) { pinOnStand(m, stand, rect); continue; }
      let x, y;
      if (b) {
        x = b.left + (m.ox / 1000) * b.width; y = b.top + (m.oy / 1000) * b.height;
        if (m.ow || m.oh) {
          const w = (m.ow / 1000) * b.width, h = (m.oh / 1000) * b.height, box = areaBox(into, x, y, w, h, m);
          if (m.ink) drawInk(into, box, m, x, y, w, h);
        }
      } else {
        if (railedHere) { railed.push({ m, last, lines }); continue; }
        if (pins && article.contains(range.commonAncestorContainer)) { gutterPin(m, last, gutterX); continue; }
        for (const l of lines) areaBox(marks, l.left + scrollX - 2, l.top + scrollY - 1, l.right - l.left + 4, l.bottom - l.top + 2, m, true);
        x = last.right + scrollX + 2; y = last.top + scrollY;
      }
      placePin(m, x, y, into || marks, false);
    }
    railHits = railed.map(({ m, lines }) => ({ id: m.id, boxes: lines.map((l) => ({ left: l.left + scrollX, right: l.right + scrollX, top: l.top + scrollY, bottom: l.bottom + scrollY })) }));
    if (pins && draftLines.length) gutterPin(null, draftLines[draftLines.length - 1], gutterX);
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
    const widths = chips.map(([chip]) => chip.offsetWidth);
    chips.forEach(([chip, r], i) => {
      chip.style.left = r.right + scrollX - widths[i] - 6 + "px";
      chip.style.top = r.top + scrollY + 6 + "px";
    });
    // The viewer lists the comments it couldn't place; it only says so when that changes, since this runs on resize.
    if (unplaced.join() !== lastUnplaced) { lastUnplaced = unplaced.join(); post({ type: "unplaced", ids: unplaced }); }
    emphasise();
    placeDraft();
  }

  // The rectangle or spot a comment is being written on (finishArea), as a share of the element it's on.
  let drawn = null;
  function setDrawn(next) {
    drawn = next;
    if (self.__dropPickerOn) document.dispatchEvent(new CustomEvent("drop:area-draft", { detail: next?.el || null }));
  }
  /** Draws it where its element is now, in viewport pixels too; hidden while its element doesn't show. */
  function placeDrawn() {
    const r = drawn.el.getBoundingClientRect(), node = drawn.node;
    const left = r.left + drawn.x * r.width, top = r.top + drawn.y * r.height, right = left + drawn.w * r.width, bottom = top + drawn.h * r.height;
    node.style.left = left + scrollX + "px"; node.style.top = top + scrollY + "px";
    if (drawn.w) { node.style.width = right - left + "px"; node.style.height = bottom - top + "px"; }
    node.style.display = shows(drawn.el) ? "" : "none";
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

  /**
   * The margin's cards, in comark-comments' markup: each is a hidden checkbox, a stand-in for its bubble (which is in the
   * page), and its card, so a checked box (emphasise) raises the card by the package's own rule. A card is level with
   * its line, below the card before it, and clear of the cards a doc's own threads float into the margin.
   */
  function drawRail(railed) {
    const box = article.getBoundingClientRect();
    const rail = document.createElement("div");
    rail.className = "cr rail";
    rail.style.cssText = "left:" + (box.left + scrollX) + "px;top:" + (box.top + scrollY) + "px;width:" + box.width + "px";
    marks.appendChild(rail);
    const taken = Array.from(document.querySelectorAll(".cr-card"), (card) => card.getBoundingClientRect())
      .filter((r) => r.height)
      .map((r) => ({ top: r.top - box.top, bottom: r.bottom - box.top }));
    let below = -Infinity;
    for (const { m, last } of railed.sort((a, b) => a.last.top - b.last.top || a.last.left - b.last.left)) {
      if (!m) {
        // The held selection's place: a card's width and a one-line composer's height, empty, under Drop's composer.
        const group = document.createElement("div"), slot = document.createElement("div");
        group.className = "g slot"; slot.className = "cr-card";
        slot.style.cssText = "visibility:hidden;height:3.5rem;right:0";
        group.appendChild(slot);
        rail.appendChild(group);
        let top = Math.max(last.top - box.top, below + 8);
        for (let moved = true; moved; ) {
          moved = false;
          for (const t of taken) if (top < t.bottom + 8 && top + slot.offsetHeight > t.top - 8) { top = t.bottom + 8; moved = true; }
        }
        slot.style.top = top + "px";
        below = top + slot.offsetHeight;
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
      card.className = "cr-card";
      const entry = document.createElement("span"), avatar = document.createElement("span"), name = document.createElement("b"), body = document.createElement("span");
      entry.className = "cr-entry"; avatar.className = "cr-av"; avatar.setAttribute("aria-hidden", "true");
      avatar.style.setProperty("--cr-hue", String([...(m.author || "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0)));
      if (m.image) { const img = document.createElement("img"); img.src = m.image; img.alt = ""; img.referrerPolicy = "no-referrer"; img.onerror = () => { img.remove(); avatar.textContent = initials(m.author).slice(0, 1); }; avatar.appendChild(img); }
      else avatar.textContent = initials(m.author).slice(0, 1);
      name.textContent = m.author || "Comment";
      // A suggestion sent without a note says what it suggests; the redline in the text shows the words.
      body.textContent = m.body || (m.suggestion == null ? "" : m.suggestion ? "Suggested an edit" : "Suggested deleting this");
      activityBadge(card, null, m.unread);
      activityBadge(name, m.activity, false, true);
      entry.append(avatar, name, body);
      card.appendChild(entry);
      if (m.waiting) { const wait = document.createElement("small"); wait.dataset.delivery = m.waiting === "failed" ? "failed" : "pending"; wait.textContent = waitingText(m); card.appendChild(wait); }
      else if (replies) { const more = document.createElement("small"); more.textContent = replies + (replies === 1 ? " reply" : " replies"); card.appendChild(more); }
      group.append(toggle, stand, card);
      rail.appendChild(group);
      const height = card.offsetHeight;
      let top = Math.max(last.top - box.top, below + 8);
      for (let moved = true; moved; ) {
        moved = false;
        for (const t of taken) if (top < t.bottom + 8 && top + height > t.top - 8) { top = t.bottom + 8; moved = true; }
      }
      card.style.right = "0"; card.style.top = top + "px";
      below = top + height;
      const point = (on) => () => { if (on) pointed = m.id; else if (pointed === m.id) pointed = null; emphasise(); };
      for (const el of [bubble, card]) {
        el.onmouseenter = point(true); el.onmouseleave = point(false);
        el.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const r = el.getBoundingClientRect(); post({ type: "marker", id: m.id, clientX: r.right, clientY: r.top }); };
      }
      bubble.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); bubble.click(); } };
    }
  }

  /** The comment Drop shows, the one a "focus" picked, and the one under the pointer: their highlight and card stand out. */
  function emphasise() {
    const on = new Set([active, opened, pointed, textPointed].filter(Boolean));
    marks.querySelectorAll(".rail .g:not(.slot)").forEach((group) => {
      group.firstElementChild.checked = on.has(group.dataset.id);
      group.toggleAttribute("data-covered", covered && group.dataset.id === opened);
    });
    for (const [id, bubble] of bubbles) bubble.toggleAttribute("data-on", on.has(id));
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
  function reportSelection() {
    const sel = getSelection();
    const range = sel && sel.rangeCount && !sel.isCollapsed && !host.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
    const rect = range && range.getBoundingClientRect();
    const text = range ? readQuote(sel, range).trim().replace(/\s+/g, " ") : "";
    if (!text) { if (lastQuote) post({ type: "selection", clear: true }); lastQuote = ""; return; }
    const block = blockOf(range.commonAncestorContainer);
    lastQuote = text.slice(0, 500);
    lastRange = range.cloneRange();
    post({ type: "selection", quote: lastQuote, selector: pathOf(block), label: labelOf(block), rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } });
  }
  let selectionTimer = 0;
  // A click on the page away from its pins puts away the open thread, and in the Pin style the composer beside a pin
  // (Drop keeps a draft with words).
  document.addEventListener("click", (e) => {
    if (e.target === host || (!opened && !(pinMode() && drafted))) return;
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
  document.addEventListener("scroll", () => { if (lastQuote) reportSelection(); placeDraft(); }, { passive: true });

  // A draft's Copy prompt asks Drop to copy, as code blocks do: Drop knows the doc's link, and the sandbox has no clipboard.
  // The button shows only where this runtime runs, not on the doc's plain /f/ page.
  document.documentElement.dataset.dropDrafts = "";
  document.addEventListener("click", (e) => {
    const button = e.target && e.target.closest ? e.target.closest("[data-draft-prompt]") : null;
    if (!button) return;
    e.stopPropagation();
    post({ type: "draft-prompt", id: button.dataset.draftPrompt });
  });
  // Use, Use notes, Edit and the trash, for people who can change the doc: Drop turns them on and publishes the change.
  document.addEventListener("click", (e) => {
    const button = e.target && e.target.closest ? e.target.closest("[data-draft-act]") : null;
    const section = button && button.closest("section.drop-draft[data-draft]");
    if (!section) return;
    e.preventDefault();
    e.stopPropagation();
    const act = button.dataset.draftAct;
    if (act === "edit-reply") return void (!draftOpen && editReply(section));
    if (!draftOpen) post({ type: "draft-act", act, id: section.dataset.draft });
  });
  // Draft mode (D, or Draft in Drop's bar): a click on a paragraph opens a draft under it, and a click on a draft's notes
  // edits them. Drop draws its Markdown editor over the box, so this page only holds the place: it reports where the box
  // is as the page scrolls, and grows the box to the editor's height. Drop saves the notes as a new version.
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
    if (!article || !document.documentElement.hasAttribute("data-drop-editable") || tool !== "browse" || draftMode || opened || drafted) return;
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
    box.innerHTML = '<span class="drop-draft-lead"><span class="drop-draft-tag">Draft</span></span><div class="drop-draft-body"><div class="drop-draft-notes"></div></div><span class="drop-draft-hint" aria-hidden="true">↵ Save · Esc</span>';
    after.after(box);
    openDraft({ op: "add", anchor }, box.querySelector(".drop-draft-notes"), "", { box });
  }
  function editDraft(section) {
    const body = section.querySelector(":scope > .drop-draft-body[data-draft-source]");
    const notes = body && body.querySelector(":scope > .drop-draft-notes");
    if (!notes) return false;
    section.dataset.draftEditing = "notes";
    openDraft({ op: "edit", id: section.dataset.draft }, notes, body.dataset.draftSource, { section });
    return true;
  }
  function editReply(section) {
    const reply = section.querySelector(":scope > .drop-draft-reply[data-draft-reply-source]");
    const text = reply && reply.querySelector(":scope > .drop-draft-reply-text");
    if (!text) return false;
    section.dataset.draftEditing = "reply";
    openDraft({ op: "reply", id: section.dataset.draft }, text, reply.dataset.draftReplySource, { section });
    return true;
  }
  function setDraftMode(on) {
    draftMode = on;
    if (on) { clearEditPreview(); document.documentElement.dataset.dropDraftMode = ""; }
    else delete document.documentElement.dataset.dropDraftMode;
    if (!on) closeDraft();
  }
  document.addEventListener("click", (e) => {
    if (!draftMode) return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.closest("[data-draft-prompt], [data-draft-act]")) return;
    e.preventDefault();
    e.stopPropagation();
    // While a draft is open, a click elsewhere only leaves it: Drop saves it when its editor loses focus.
    if (draftOpen) return;
    const article = draftArticle();
    let top = target;
    while (top && top.parentElement !== article) top = top.parentElement;
    if (!top) return;
    if (top.matches("section.drop-draft[data-draft]") && target.closest(".drop-draft-notes") && editDraft(top)) return;
    if (top.matches("section.drop-draft[data-draft]") && target.closest(".drop-draft-reply-text") && editReply(top)) return;
    newDraft(top);
  }, true);
  document.addEventListener("drop:morphed", () => { clearEditPreview(); draftOpen = null; draftResize?.disconnect(); setDraftMode(draftMode); });
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || !m.__drop || e.source !== parent) return;
    if (m.type === "editable") document.documentElement.toggleAttribute("data-drop-editable", m.on === true);
    if (article && m.type === "inline") showEditor(m.on, m.scroll);
    if (m.type === "edit-preview") updateEditPreview(m);
    if (m.type === "edit-point") post({ type: "edit-point", id: m.id, point: readEditPoint(m.id) });
    if (m.type === "draft-mode") setDraftMode(m.on === true);
    if (m.type === "draft-tools") {
      if (m.on === true) document.documentElement.dataset.dropDraftTools = "";
      else delete document.documentElement.dataset.dropDraftTools;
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
    post({ type: "image", src: img.currentSrc || img.src, alt: img.alt || "", selector: pathOf(img, article), label: labelOf(img), rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } });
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
  function finishArea(left, top, right, bottom) {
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
      const w = r.width || 1, h = r.height || 1;
      setDrawn({ el: under, node, x: (left - r.left) / w, y: (top - r.top) / h, w: (right - left) / w, h: (bottom - top) / h });
      placeDrawn();
    }
    const ow = right > left ? thousandths(right, r.left, r.width) - ox : 0, oh = right > left ? thousandths(bottom, r.top, r.height) - oy : 0;
    // Every comment on the page keeps a picture of its box, so whoever reads it later (an agent too) sees what it's about.
    const n = zoom ? undefined : ++shots;
    post({ type: "area", areaLayout: article ? "plain" : undefined, selector: pathOf(el, article), label: labelOf(under), ox, oy, ow, oh, rect: { left, top, right, bottom }, shot: n });
    placeDraft();
    if (n !== undefined) {
      const around = under.closest(TRANSIENT);
      shoot(n, around ? around.getBoundingClientRect() : { left, top, right, bottom }, left, top, right, bottom);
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
  async function shoot(n, around, left, top, right, bottom) {
    const ROOM = right > left ? 24 : 120;
    const cut = {
      left: Math.max(0, Math.min(left, around.left) - ROOM), top: Math.max(0, Math.min(top, around.top) - ROOM),
      right: Math.min(innerWidth, Math.max(right, around.right) + ROOM), bottom: Math.min(innerHeight, Math.max(bottom, around.bottom) + ROOM),
    };
    // Drop waits for it before it sends the comment, so a picture that can't be taken says so.
    let image = null;
    try {
      const viewport = await captureViewport(host);
      if (!viewport || cut.right <= cut.left || cut.bottom <= cut.top) return;
      const bitmap = await createImageBitmap(viewport), k = bitmap.width / innerWidth;
      const canvas = document.createElement("canvas");
      canvas.width = Math.round((cut.right - cut.left) * k); canvas.height = Math.round((cut.bottom - cut.top) * k);
      const g = canvas.getContext("2d");
      g.drawImage(bitmap, cut.left * k, cut.top * k, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      // Dark on a white edge, so the box shows on light and dark pages.
      if (right > left) for (const [color, width] of [["#fff", 4], ["#171717", 2]]) {
        g.strokeStyle = color; g.lineWidth = width * k;
        g.strokeRect((left - cut.left) * k, (top - cut.top) * k, (right - left) * k, (bottom - top) * k);
      }
      else for (const [color, radius] of [["#fff", 7], ["#171717", 5]]) {
        g.fillStyle = color; g.beginPath();
        g.arc((left - cut.left) * k, (top - cut.top) * k, radius * k, 0, 2 * Math.PI); g.fill();
      }
      image = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
    } catch {} finally {
      post({ type: "area-shot", shot: n, image });
    }
  }

  // The element under a point, past Drop's own layer.
  function elementAt(x, y) {
    return document.elementsFromPoint(x, y).find((el) => isDocumentHit(el, host)) || document.body;
  }

  let toolFrame = 0;
  function drawTools() {
    toolFrame = 0;
    fx.innerHTML = "";
    if (hovered && !hovered.isConnected) hovered = null;
    if (picked && !picked.isConnected) picked = null;
    if (tool === "measure") drawMeasure(picked, hovered && hovered !== picked ? hovered : null);
    drawRulers();
  }
  const redraw = () => { if (!toolFrame) toolFrame = requestAnimationFrame(drawTools); };

  // Under a tool, EVENT_HOLD stops the page's events at the window and hands them here. Each reaches the handlers of
  // Drop's own elements it passed through, from the one under the pointer out to Drop's root, and a guide being dragged.
  let dragging = null;
  // What the pointer was over when the hold began, and where it is since: null while it hasn't moved, "out" once it
  // left the page.
  let heldHover = [], pointer = null;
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
  /**
   * The page missed the pointer leaving what it was over when the hold began. Once the hold ends, each element the
   * pointer is no longer over hears it leave, so a tooltip that opened on hover closes as it would have.
   */
  function leaveHeld() {
    const was = heldHover;
    heldHover = [];
    if (pointer === null) return;
    const at = pointer === "out" ? null : elementAt(pointer.x, pointer.y), over = new Set();
    for (let node = at; node; node = node.parentElement) over.add(node);
    const left = was.filter((el) => el.isConnected && !over.has(el)).reverse();
    const init = { clientX: pointer === "out" ? -1 : pointer.x, clientY: pointer === "out" ? -1 : pointer.y, relatedTarget: at, pointerId: 1, pointerType: "mouse", isPrimary: true };
    if (left[0]) { left[0].dispatchEvent(new PointerEvent("pointerout", { ...init, bubbles: true })); left[0].dispatchEvent(new MouseEvent("mouseout", { ...init, bubbles: true })); }
    for (const el of left) { el.dispatchEvent(new PointerEvent("pointerleave", init)); el.dispatchEvent(new MouseEvent("mouseleave", init)); }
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

  function setTool(next) {
    if (next === tool) return;
    const wasHeld = tool !== "browse";
    if (tool === "mark") leaveMark();
    tool = next;
    if (tool !== "browse") clearEditPreview();
    self.__dropHold(tool === "browse" ? null : held);
    if (!wasHeld && tool !== "browse") { heldHover = Array.from(document.querySelectorAll(":hover")); pointer = null; freeze(); }
    // The picture each comment keeps (shoot) starts sooner with its module loaded.
    if (tool === "comment") loadScreenshot().catch(() => { screenshotModule = null; });
    hovered = picked = null;
    if (layer) {
      const root = layer.getRootNode();
      layer.remove(); layer = null;
      if (root !== shadow && root.host) root.host.remove();
    }
    if (wasHeld && tool === "browse") { unfreeze(); leaveHeld(); }
    if (tool === "mark") {
      getSelection().removeAllRanges();
      if (lastQuote) post({ type: "selection", clear: true });
      lastQuote = "";
      layer = markLayer();
      (modalShadow() || shadow).appendChild(layer);
    } else if (tool !== "browse") {
      getSelection().removeAllRanges();
      if (lastQuote) post({ type: "selection", clear: true });
      lastQuote = "";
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
        } else if (s.retry && s.retry === retryAt(e.clientX, e.clientY)) s.retry.dispatchEvent(new Event("drop:retry-preview"));
        else if (pointComments) finishArea(e.clientX, e.clientY, e.clientX, e.clientY);
        else if (clickComments) { const r = elementAt(e.clientX, e.clientY).getBoundingClientRect(); finishArea(r.left, r.top, r.right, r.bottom); }
        redraw();
      };
      layer.onpointerleave = () => { if (!start) { hovered = null; redraw(); } };
      layer.onpointercancel = () => { start = null; layer.dragging = false; if (box) { box.remove(); box = null; } };
      (modalShadow() || shadow).appendChild(layer);
    }
    redraw();
  }

  /**
   * The Marker: the reader marks up a still of the page and sends it as one comment. Like every tool, picking it freezes
   * the page as it is (freeze). The viewport's screenshot starts then,
   * and a layer over the page takes the strokes (marker, pen, or arrow, in viewport pixels) and holds the scroll still.
   * Done anchors the comment to the smallest element under the strokes, reads the words under them, draws the strokes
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
    for (const root of roots) {
      // Selectors and stylesheets are scoped to each root, including nested web components.
      for (const el of root.querySelectorAll("*")) if (el !== host && el.shadowRoot) roots.push(el.shadowRoot);
      const over = Array.from(root.querySelectorAll(":hover"));
      over.forEach((el) => el.setAttribute("data-drop-hover", ""));
      hovering.push(...over);
      // A stylesheet from another origin can't be read, so its hover looks go when the pointer moves.
      const rules = [];
      for (const sheet of new Set([...root.styleSheets, ...root.adoptedStyleSheets])) {
        let list = null;
        try { list = sheet.cssRules; } catch (e) { continue; }
        for (const rule of Array.from(list || [])) if (rule.cssText.includes(":hover")) rules.push(rule.cssText.replace(/:hover/g, "[data-drop-hover]"));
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
    shot = captureViewport(host).catch(() => null);
    strokes = [];
    const el = document.createElement("div");
    el.className = "draw mark";
    el.style.cursor = penCursor(pen);
    ink = document.createElementNS(SVG, "svg");
    ink.setAttribute("class", "ink");
    el.appendChild(ink);
    // The layer goes with the mark, and the stroke in progress with it.
    forgetInk = takeStrokes(el, ink, () => ({ ...pen }), (s) => {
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
  async function drawOn(picture, list, box) {
    const image = await createImageBitmap(picture), k = image.width / innerWidth;
    const grow = (from, to, min, max) => {
      let a = from - 120, b = to + 120;
      if (b - a < min) { a -= (min - (b - a)) / 2; b = a + min; }
      if (a < 0) { b -= a; a = 0; }
      if (b > max) { a -= b - max; b = max; }
      return [Math.max(0, a), Math.min(max, b)];
    };
    const [x0, x1] = grow(box.left, box.right, 640, innerWidth), [y0, y1] = grow(box.top, box.bottom, 360, innerHeight);
    const canvas = document.createElement("canvas");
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
  }
  // The strokes as the comment keeps them, for the page to draw: pixels from the corner of the area as the page will
  // place it (its thousandths of the anchor, rounded), to a tenth of a pixel. Past the limits, the comment keeps its
  // box and its picture only.
  function inkOf(list, left, top, width, height) {
    const at = (p) => [Math.round((p[0] - left) * 10) / 10, Math.round((p[1] - top) * 10) / 10];
    const strokes = list.map((s) => {
      const points = s.tool === "arrow" ? [s.points[0], s.points[s.points.length - 1]] : s.points;
      return Object.assign({ tool: s.tool, color: s.color, width: s.width, points: points.map(at) }, s.straight ? { straight: true } : {}, s.tool === "text" ? { text: s.text } : {});
    });
    const count = strokes.reduce((sum, s) => sum + s.points.length, 0);
    if (strokes.length > ${MAX_INK_STROKES} || count > ${MAX_INK_POINTS}) return undefined;
    return { w: Math.max(1, width), h: Math.max(1, height), strokes };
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
    const anchor = zoom ? originalOf(under) : under;
    if (!anchor) { finishing = false; post({ type: "mark-retry" }); return; }
    const r = under.getBoundingClientRect();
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
    post({ type: "area", areaLayout: article ? "plain" : undefined, selector: pathOf(anchor, article), label: labelOf(anchor), ox, oy, ow, oh, rect: { left, top, right, bottom }, quote: quote || undefined, ink: inkOf(list, r.left + (ox / 1000) * r.width, r.top + (oy / 1000) * r.height, (ow / 1000) * r.width, (oh / 1000) * r.height), shot: n });
    post({ type: "area-shot", shot: n, image: marked });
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
  printStyle.textContent = "@media print{drop-comments,drop-bubble,drop-ins{display:none!important}}";
  document.head.appendChild(printStyle);
  let printedDark = false;
  addEventListener("beforeprint", () => {
    printedDark = THEMED && document.documentElement.classList.contains("dark");
    if (printedDark) { document.documentElement.classList.remove("dark"); document.documentElement.classList.add("light"); }
  });
  addEventListener("afterprint", () => {
    if (printedDark) { document.documentElement.classList.add("dark"); document.documentElement.classList.remove("light"); }
  });

  // Export as PDF waits for what a doc loads late, so the PDF has it. A doc script that fills the page only near the
  // screen (DEFERRED_FILES_SCRIPT and EMBEDS_SCRIPT in shared/documents.ts) listens for "drop:print" on document,
  // passes event.detail.waitUntil a promise that settles once its part is on the page, and calls event.detail.progress
  // each time a piece of it arrives. Then the images decode and the dialog opens. It opens anyway once nothing has
  // moved for 10 s, or after 2 minutes, with whatever is still missing. The reader's own Ctrl+P can't wait.
  let printing = false;
  const exportPdf = async (title) => {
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
    const range = marker?.kind === "text" && marker.quote ? findRange(marker.selector, marker.quote) : null;
    const node = marker?.kind === "text" ? range?.startContainer : elementForMarker(marker);
    const anchor = node?.nodeType === 1 ? node : node?.parentElement;
    if (anchor) anchor.dispatchEvent(new Event("drop:reveal-anchor", { bubbles: true }));
    active = m.id; render();
    const pinOf = () => (typeof m.id === "string" && (marks.querySelector('[data-slot="comment-mark-pin"][data-id="' + CSS.escape(m.id) + '"]') || bubbles.get(m.id))) || null;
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
    if (m.type === "clear-selection") { getSelection().removeAllRanges(); if (lastQuote) post({ type: "selection", clear: true }); lastQuote = ""; draft.innerHTML = ""; setDrawn(null); zoomDraft(); if (highlights) CSS.highlights.delete("vh-comment-draft"); if (drafted) { drafted = null; quietUntil = Date.now() + 3000; render(); } }
    if (m.type === "hold-selection" && lastRange) { drafted = lastRange; if (highlights) CSS.highlights.set("vh-comment-draft", new Highlight(drafted)); render(); }
    // Answered once the page is held, so Drop can take focus without the page seeing it go (EVENT_HOLD).
    if (m.type === "tool" && /^(browse|comment|measure|mark)$/.test(m.tool)) { pointComments = m.pointComments === true; clickComments = m.clickComments === true; if (m.pen) setPen(m.pen); setTool(m.tool); post({ type: "tool", tool }); }
    if (m.type === "viewer-shortcuts") { viewerKeys = Array.isArray(m.keys) ? m.keys : []; viewerUndo = m.undo === true; }
    if (m.type === "pen") setPen(m);
    if (m.type === "swipe") { swipeOn = m.on === true; if (!swipeOn) stopSwipe(); }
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
    if (m.type === "view") setView(m);
    if (m.type === "clear-area") { draft.innerHTML = ""; setDrawn(null); zoomDraft(); }
    // How much of the right edge Drop's floating panel covers. Drop's own documents read it to stay clear.
    if (m.type === "inset") {
      document.documentElement.style.setProperty("--drop-inset", (Number(m.right) || 0) + "px");
      document.documentElement.style.setProperty("--drop-bottom", (Number(m.bottom) || 0) + "px");
      render();
    }
    // Export as PDF: the browser's print dialog for this document alone, under the drop's title (the PDF's file name).
    // Only Markdown frames may open it (previewSandbox in app/utils/feedback.ts); elsewhere the browser ignores it.
    if (m.type === "print") void exportPdf(m.title);
    // How wide a Markdown doc's text runs (DOC_WIDTHS in shared/documents.ts).
    if (m.type === "width" && typeof m.column === "string") { document.documentElement.style.setProperty("--drop-column", m.column); render(); }
    // A root class hides the outline and the properties box in Zen and tells comark-outline to recalculate its placement.
    if (m.type === "zen") { document.documentElement.classList.toggle("drop-zen", m.on === true); render(); }
    // The comment whose thread Drop shows, if any: its card stays raised and its text marked while it's open.
    if (m.type === "active") {
      opened = typeof m.id === "string" ? m.id : null;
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
      try { el = document.querySelector(m.selector); } catch { return; }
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
    if (e.key !== "Escape" || tool === "browse") return;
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
    // Shift+D is Download and D is Draft, so the frame keeps them apart.
    if (key === "d" && e.shiftKey) post({ type: "key", key: "D", tool });
    else if (/^[vrsuxbpatzjkld[1-9]$/.test(key) || (tool === "mark" && key === "]")) post({ type: "key", key, tool });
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
  window.addEventListener("resize", () => { render(); redraw(); });
  // A prototype's canvas moves its items with transforms, which no observer reports: its picker says when, each frame.
  document.addEventListener("canvasmove", () => { if (markers.length || drawn) render(); });
  // A web font that arrives late moves the words, and with them each comment's bubble and card.
  if (document.fonts) document.fonts.addEventListener("loadingdone", () => render());
  // So does a block that scrolls on its own, such as a wide table, under a comment in the margin.
  let scrollFrame = 0;
  addEventListener("scroll", (e) => {
    if (e.target === document || !railHits.length || scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; render(); });
  }, { capture: true, passive: true });
  // The page and every anchor: an area must follow its element even when the page keeps its size.
  const resized = new ResizeObserver(render);
  resized.observe(document.documentElement);
  if (article) article.addEventListener("drop-links-layout", () => { if (markers.length) render(); });
  // An element that shows or hides without changing size, such as a tooltip that fades, changes a class, a style, or
  // its hidden or open attribute, or ends a transition: pins on elements are placed again then. Drop's own changes
  // (the root's custom properties, its hosts and bubbles in the page) don't count: a bubble's hover ends a transition,
  // and drawing it again under the pointer would start the next one, many times a second.
  let reshowTimer = 0;
  const reshow = () => {
    if (reshowTimer || !markers.some((m) => m.kind !== "text")) return;
    reshowTimer = setTimeout(() => { reshowTimer = 0; render(); }, 100);
  };
  const ours = (el) => el === document.documentElement || Boolean(el.closest && el.closest("drop-comments, drop-bubble, drop-ins"));
  new MutationObserver((records) => {
    if (records.some((r) => !ours(r.target))) reshow();
  }).observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ["class", "style", "hidden", "open"] });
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
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== parent || !m || !m.__drop || m.type !== "swap-image" || typeof m.src !== "string") return;
    const img = document.querySelector("img[data-drop-page-image]");
    if (img) img.src = m.src;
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
  const text = (value) => {
    if (value instanceof Error) return value.name + ": " + value.message;
    if (typeof value === "string") return value;
    try { return JSON.stringify(value); } catch { return String(value); }
  };
  const report = (kind, message, source) => {
    message = String(message || "").slice(0, 500);
    const key = kind + message + (source || "");
    if (!message || seen.has(key) || seen.size >= 20) return;
    seen.add(key);
    parent.postMessage({ __drop: true, type: "runtime-error", kind, message, source: source ? String(source).slice(0, 300) : undefined }, "*");
  };
  addEventListener("error", (event) => {
    const target = event.target;
    if (target && target !== window && (target.src || target.href)) return report("load", "Failed to load " + String(target.src || target.href).replace(location.origin, ""), target.tagName && target.tagName.toLowerCase());
    report("error", event.error ? text(event.error) : event.message, event.filename ? event.filename.replace(location.origin, "") + ":" + event.lineno : undefined);
  }, true);
  addEventListener("unhandledrejection", (event) => report("rejection", "Unhandled rejection: " + text(event.reason)));
  const original = console.error;
  console.error = function (...args) {
    report("console", args.map(text).join(" "));
    return original.apply(this, args);
  };
})();`

const DROP_TOKEN =
  /var\(\s*--(?:background|foreground|muted|muted-foreground|card|border|primary|primary-foreground|destructive|code-background|chart-\d|positive|caution|negative)\s*[,)]/
const usesDropTheme = (html: string) => DROP_TOKEN.test(html) && !/--background\s*:/.test(html)

const PROTOTYPE = /<[a-z][^>]*\sdata-variant[\s=>]/i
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
let picker: string | undefined
let pickerLoad: Promise<string> | undefined
export function loadPicker(): Promise<string> {
  return (pickerLoad ??= import("../skills/prototype/assets/picker.js?raw").then(
    (module) => (picker = module.default),
    (error: unknown) => {
      pickerLoad = undefined
      throw error
    },
  ))
}
export const awaitsPicker = (html: string) => picker === undefined && PROTOTYPE.test(html)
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
  const theme = usesDropTheme(html) ? `<style data-drop-theme>${THEME_CSS}</style>` : ""
  return prependToHead(
    withPicker(html),
    `<script>${OPAQUE_ORIGIN_SHIM}</script>${theme}<script>document.documentElement.classList.toggle("dark", ${dark});</script>`,
  )
}

export function injectRuntime(html: string, dark: boolean, inset = 0, authored = false, viewerOrigin?: string): string {
  const theme =
    authored && !usesDropTheme(html)
      ? ""
      : `<style data-drop-theme>${THEME_CSS}</style><script>document.documentElement.classList.toggle("dark", ${dark});document.documentElement.classList.toggle("light", ${!dark});</script>`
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
  out = /<\/body>/i.test(out) ? out.replace(/<\/body>(?![\s\S]*<\/body>)/i, tail + "</body>") : out + tail
  return out
}
