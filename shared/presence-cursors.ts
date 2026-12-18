import ACTIVITY_CSS from "./comment-activity.css?raw"

export const PRESENCE_CURSORS = String.raw`function mountCursors(root, under, { onSelect, selectionScope = () => null, signal } = {}) {
    const STILL_MS = 3000;
    const layer = document.createElement("div");
    layer.className = "pcs";
    layer.setAttribute("aria-hidden", "true");
    // First in the root, so the script's own pins and toolbar paint over cursors.
    root.prepend(layer);
    const nodes = new Map(), moved = new Map(), tints = new Map(), revealFrames = new Set();
    let list = [], frame = 0, stillTimer = 0, mutateTimer = 0, observing = false;

    function anchorAt(x, y) {
      const el = under(x, y);
      if (!el || el === document.documentElement) return null;
      const r = el.getBoundingClientRect();
      return { selector: pathOf(el), x: r.width ? Math.round(((x - r.left) / r.width) * 1000) : 0, y: r.height ? Math.round(((y - r.top) / r.height) * 1000) : 0 };
    }
    // The text a selection can cover: what the page draws, not its <style> and <script> text.
    function textIn(el) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (node) => (node.parentElement && node.parentElement.closest("style, script") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      const out = [];
      while (walker.nextNode()) out.push(walker.currentNode);
      return out;
    }
    // A selection goes up as the element around it and where it starts and ends in that element's text, so the others
    // find the same words in their copy of the page.
    function selectionOf(range) {
      let el = range.commonAncestorContainer;
      if (el.nodeType !== 1) el = el.parentElement;
      if (!el || el === document.documentElement) return null;
      const nodes = textIn(el);
      const offset = (container, at) => {
        const point = document.createRange();
        point.setStart(container, at);
        let n = 0;
        for (const node of nodes) {
          if (node === container) return n + at;
          if (point.comparePoint(node, node.data.length) > 0) break;
          n += node.data.length;
        }
        return n;
      };
      const start = offset(range.startContainer, range.startOffset), end = offset(range.endContainer, range.endOffset);
      return end > start ? { selector: pathOf(el), start, end } : null;
    }
    function rangeOf(selection) {
      let el = null;
      try { el = document.querySelector(selection.selector); } catch {}
      if (!el) return null;
      const range = document.createRange();
      let n = 0, started = false;
      for (const node of textIn(el)) {
        const length = node.data.length;
        if (!started && selection.start <= n + length) { range.setStart(node, selection.start - n); started = true; }
        if (started && selection.end <= n + length) { range.setEnd(node, selection.end - n); return range; }
        n += length;
      }
      return null;
    }
    // The reader's own selection, once it settles, whenever it changes.
    let selectTimer = 0, selected = "null";
    function resetSelection() {
      clearTimeout(selectTimer);
      selectTimer = 0;
      selected = "null";
    }
    function shareSelection(scope) {
      selectTimer = 0;
      if (scope !== selectionScope()) return;
      const sel = getSelection();
      const range = sel && sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
      const inside = range && (root.contains(range.commonAncestorContainer) || (root.host && root.host.contains(range.commonAncestorContainer)));
      const at = range && !inside ? selectionOf(range) : null;
      const key = JSON.stringify(at);
      if (key === selected) return;
      selected = key;
      onSelect(at, scope);
    }
    if (onSelect) document.addEventListener("selectionchange", () => {
      clearTimeout(selectTimer);
      const scope = selectionScope();
      selectTimer = setTimeout(() => shareSelection(scope), 150);
    }, { signal });
    // White or near-black, whichever reads better on the person's color (WCAG relative luminance).
    function inkOn(color) {
      const m = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color);
      if (!m) return "#fff";
      const [r, g, b] = m.slice(1).map((h) => { const c = parseInt(h, 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      return (l + 0.05) / 0.05 > 1.05 / (l + 0.05) ? "#0a0a0a" : "#fff";
    }
    function place() {
      frame = 0;
      const vw = innerWidth, vh = innerHeight;
      const clips = new Map();
      const tintWrites = [], cursorWrites = [], newNodes = [];
      for (const cursor of list) {
        const tint = tints.get(cursor.key);
        if (tint && tint.dirty) tintWrites.push({ tint, boxes: measureTint(cursor, tint, clips) });
        const node = nodes.get(cursor.key);
        if (!node) continue;
        let target = null;
        if (cursor.selector) {
          try { target = document.querySelector(cursor.selector); } catch {}
        }
        if (!target) {
          cursorWrites.push({ node, off: true, hasPos: false, x: 0, y: 0 });
          continue;
        }
        const r = target.getBoundingClientRect(), x = r.left + (cursor.x / 1000) * r.width, y = r.top + (cursor.y / 1000) * r.height;
        cursorWrites.push({ node, off: x < -16 || y < -16 || x > vw + 16 || y > vh + 16, hasPos: true, x, y });
      }
      for (const { tint, boxes } of tintWrites) {
        if (!boxes.length) {
          tint.node.textContent = "";
        } else {
          const fragment = document.createDocumentFragment();
          for (const box of boxes) {
            const mark = document.createElement("i");
            mark.style.cssText = "left:" + box.left.toFixed(1) + "px;top:" + box.top.toFixed(1) + "px;width:" + box.width.toFixed(1) + "px;height:" + box.height.toFixed(1) + "px";
            fragment.append(mark);
          }
          tint.node.replaceChildren(fragment);
        }
        if (!tint.node.isConnected) layer.prepend(tint.node);
        tint.dirty = false;
      }
      for (const { node, off, hasPos, x, y } of cursorWrites) {
        node.classList.toggle("off", off);
        if (hasPos) node.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)";
        if (node.classList.contains("new")) newNodes.push(node);
      }
      // A new cursor starts where it is: it fades in, and only glides from its next move on.
      if (newNodes.length && !signal?.aborted) {
        const id = requestAnimationFrame(() => {
          revealFrames.delete(id);
          for (const node of newNodes) node.classList.remove("new");
        });
        revealFrames.add(id);
      }
    }
    // Their selection, tinted in their color: one box per line of each text node it covers. A range's own rects would
    // add the boxes of whole elements inside it.
    function clipParent(el, position) {
      let parent = el.parentElement;
      if (position !== "absolute" && position !== "fixed") return parent;
      const root = document.documentElement;
      const effects = ["transform", "translate", "rotate", "scale", "perspective", "filter", "backdrop-filter"];
      for (; parent !== root; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        if (style.display === "contents") continue;
        if (position === "absolute" && style.position !== "static") break;
        const hasEffect = effects.some((property) => {
          const value = style.getPropertyValue(property);
          return value && value !== "none";
        });
        if (hasEffect || /\b(layout|paint|strict|content)\b/.test(style.contain) || style.contentVisibility === "auto") break;
        if (style.willChange.split(",").map((property) => property.trim()).some((property) => effects.includes(property) || property === "contain")) break;
      }
      return parent;
    }
    function clipFor(el, clips) {
      if (clips.has(el)) return clips.get(el);
      let clip;
      if (el === document.documentElement) {
        clip = { left: 0, top: 0, right: el.clientWidth, bottom: el.clientHeight };
      } else {
        const { display, position, overflowX, overflowY } = getComputedStyle(el);
        clip = { ...clipFor(clipParent(el, position), clips) };
        if (display !== "inline" && display !== "contents" && (overflowX !== "visible" || overflowY !== "visible")) {
          const rect = el.getBoundingClientRect();
          const scaleX = el.offsetWidth ? rect.width / el.offsetWidth : 1, scaleY = el.offsetHeight ? rect.height / el.offsetHeight : 1;
          const left = rect.left + el.clientLeft * scaleX, top = rect.top + el.clientTop * scaleY;
          if (overflowX !== "visible") { clip.left = Math.max(clip.left, left); clip.right = Math.min(clip.right, left + el.clientWidth * scaleX); }
          if (overflowY !== "visible") { clip.top = Math.max(clip.top, top); clip.bottom = Math.min(clip.bottom, top + el.clientHeight * scaleY); }
        }
      }
      clips.set(el, clip);
      return clip;
    }
    function measureTint(cursor, tint, clips) {
      if (!tint.range || !tint.range.commonAncestorContainer.isConnected) tint.range = rangeOf(cursor.selection);
      const range = tint.range;
      if (!range) return [];
      let el = range.commonAncestorContainer;
      if (el.nodeType !== 1) el = el.parentElement;
      if (!el) return [];
      const boxes = [];
      for (const text of textIn(el)) {
        if (!range.intersectsNode(text)) continue;
        if (getComputedStyle(text.parentElement).visibility !== "visible") continue;
        const clip = clipFor(text.parentElement, clips);
        const part = document.createRange();
        part.selectNodeContents(text);
        if (text === range.startContainer) part.setStart(text, range.startOffset);
        if (text === range.endContainer) part.setEnd(text, range.endOffset);
        for (const r of part.getClientRects()) {
          const left = Math.max(r.left, clip.left), top = Math.max(r.top, clip.top);
          const width = Math.min(r.right, clip.right) - left, height = Math.min(r.bottom, clip.bottom) - top;
          if (width < 1 || height < 1) continue;
          boxes.push({ left, top, width, height });
          if (boxes.length >= 300) return boxes;
        }
      }
      return boxes;
    }
    const schedule = () => { if (!frame && !signal?.aborted) frame = requestAnimationFrame(place); };
    function scheduleLayout() {
      for (const tint of tints.values()) tint.dirty = true;
      schedule();
    }
    addEventListener("scroll", scheduleLayout, { capture: true, passive: true, signal });
    addEventListener("resize", scheduleLayout, { signal });
    const observer = new MutationObserver((records) => {
      const host = root.host;
      const changes = records.filter((record) => record.target !== host);
      if (!changes.length) return;
      const structural = changes.filter((record) => record.type !== "attributes");
      for (const tint of tints.values()) {
        tint.dirty = true;
        if (!tint.range || !structural.length) continue;
        const container = tint.range.commonAncestorContainer;
        if (!container.isConnected || structural.some((record) => container.contains(record.target) || record.target.contains(container))) {
          tint.range = null;
        }
      }
      if (!mutateTimer && !signal?.aborted) {
        mutateTimer = setTimeout(() => {
          mutateTimer = 0;
          if (tints.size) schedule();
        }, 50);
      }
    });
    signal?.addEventListener("abort", () => {
      resetSelection();
      observer.disconnect();
      observing = false;
      cancelAnimationFrame(frame);
      frame = 0;
      for (const id of revealFrames) cancelAnimationFrame(id);
      revealFrames.clear();
      clearTimeout(mutateTimer);
      mutateTimer = 0;
      clearTimeout(stillTimer);
    }, { once: true });
    function markStill() {
      clearTimeout(stillTimer);
      const now = Date.now();
      let next = Infinity;
      for (const [key, at] of moved) {
        const still = now - at.t >= STILL_MS;
        nodes.get(key)?.classList.toggle("still", still);
        if (!still) next = Math.min(next, at.t + STILL_MS - now);
      }
      if (next !== Infinity) stillTimer = setTimeout(markStill, next + 20);
    }
    function set(next) {
      const keys = new Set(next.map((cursor) => cursor.key));
      for (const [key, node] of nodes) if (!keys.has(key)) { node.remove(); nodes.delete(key); moved.delete(key); }
      for (const [key, tint] of tints) if (!keys.has(key)) { tint.node.remove(); tints.delete(key); }
      for (const cursor of next) {
        const selection = cursor.selection ? JSON.stringify(cursor.selection) : "";
        let tint = tints.get(cursor.key);
        if (tint && tint.selection !== selection) { tint.node.remove(); tints.delete(cursor.key); tint = null; }
        if (selection && !tint) {
          tint = { selection, range: null, dirty: true, node: document.createElement("div") };
          tint.node.className = "ps";
          tints.set(cursor.key, tint);
        }
        if (tint && tint.color !== cursor.color) {
          tint.color = cursor.color;
          tint.node.style.setProperty("--pc", cursor.color);
        }
        let node = nodes.get(cursor.key);
        if (!node) {
          node = document.createElement("div");
          node.className = "pc new";
          node.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16"><path d="M1.5 1.5 14 6.6 8.3 8.3 6.6 14z"/></svg><span></span>';
          layer.append(node);
          nodes.set(cursor.key, node);
        }
        if (node.dataset.color !== cursor.color) {
          node.dataset.color = cursor.color;
          node.style.setProperty("--pc", cursor.color);
          node.style.setProperty("--pc-ink", inkOn(cursor.color));
        }
        const label = node.children[1];
        const typing = cursor.typing === true;
        if (typing && !node.classList.contains("typing")) {
          const face = document.createElement("b");
          face.textContent = cursor.name.slice(0, 1);
          if (cursor.image) {
            const img = document.createElement("img");
            img.alt = ""; img.referrerPolicy = "no-referrer";
            img.onload = () => face.replaceChildren(img);
            img.src = cursor.image;
          }
          label.replaceChildren(face, "Typing", activityDots(false));
        } else if (!typing && (node.classList.contains("typing") || label.textContent !== cursor.name)) {
          label.textContent = cursor.name;
        }
        node.classList.toggle("typing", typing);
        const at = cursor.selector + " " + cursor.x + " " + cursor.y, was = moved.get(cursor.key);
        if (!was || was.at !== at) moved.set(cursor.key, { at, t: Date.now() });
      }
      if (tints.size && !signal?.aborted) {
        if (!observing) {
          observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "style", "hidden", "open"] });
          observing = true;
        }
      } else if (observing) {
        observer.disconnect();
        observing = false;
        clearTimeout(mutateTimer);
        mutateTimer = 0;
      }
      list = next;
      if (list.length) schedule();
      else if (frame) { cancelAnimationFrame(frame); frame = 0; }
      markStill();
    }
    return { anchorAt, set, resetSelection };
  }`

export const PRESENCE_CURSOR_STYLE =
  ".pcs{position:fixed;inset:0;overflow:hidden;pointer-events:none}" +
  ".ps i{position:absolute;background:color-mix(in srgb,var(--pc) 28%,transparent);border-radius:2px}" +
  ".pc{position:absolute;left:0;top:0;display:flex;align-items:flex-start;gap:2px;transition:transform 80ms linear,opacity 200ms ease;will-change:transform}" +
  ".pc svg{flex:none;display:block;fill:var(--pc);stroke:#fff;stroke-width:1.25;stroke-linejoin:round;filter:drop-shadow(0 1px 1px rgb(0 0 0/.3))}" +
  ".pc>span{margin-top:12px;max-width:160px;padding:2px 6px;border-radius:4px 8px 8px 8px;background:var(--pc);color:var(--pc-ink);font:600 11px/16px ui-sans-serif,system-ui,-apple-system,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 1px 3px rgb(0 0 0/.2);transition:opacity 200ms ease}" +
  ".pc.typing svg{display:none}.pc.typing>span{display:inline-flex;align-items:center;gap:4px;padding:3px 7px 3px 3px;margin:4px;border-radius:20px;background:#fff;color:#27272a;box-shadow:0 1px 5px #0003}" +
  ".pc.typing .drop-dots{margin-left:-2px}.pc.typing b{display:grid;place-items:center;overflow:hidden;border-radius:50%;width:16px;height:16px;background:var(--pc);color:var(--pc-ink)}.pc.typing img{width:100%;height:100%;object-fit:cover}" +
  ".pc.still:not(.typing) span{opacity:0}.pc.off{opacity:0}.pc.new{transition:opacity 200ms ease;opacity:0}" +
  "@media (prefers-reduced-motion:reduce){.pc{transition:opacity 200ms ease}}" +
  ACTIVITY_CSS
