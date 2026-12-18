const SCREENSHOT_MODULE = "/vendor/modern-screenshot/index.mjs?v=4.7.0"

export const COMMENT_UI =
  'drop-review, drop-comments, drop-bubble, drop-ins, [data-comments-ui], [data-slot="comment-layer-popover"]'

export const DESCRIBE_PINNED = String.raw`const PINNED_NAMES = { header: "header", nav: "navigation", footer: "footer", aside: "sidebar", button: "button", a: "link", dialog: "dialog" };
  // The element under a box, and the sticky or fixed one it's on with the CSS that pins it, so whoever fixes the page
  // finds the rule: like div "Combo 12,400 On hand" in a sticky element (its parent: top: 48px; z-index: 20; height: 0).
  function describe(el) {
    const label = labelOf(el), node = pinnedOf(el);
    if (!node) return label;
    const style = getComputedStyle(node), role = node.getAttribute("role"), r = node.getBoundingClientRect();
    const what = style.position + " " + (PINNED_NAMES[node.localName] || (role && /^[a-z]{3,20}$/.test(role) ? role : "element"));
    // A sticky element's insets as set in CSS; a fixed one's come back in pixels even where they're auto, so they're left out.
    const sides = style.position === "sticky" ? ["top", "right", "bottom", "left"] : [];
    const css = sides.filter((side) => style[side] !== "auto").map((side) => side + ": " + style[side]);
    if (style.zIndex !== "auto") css.push("z-index: " + style.zIndex);
    if (r.height < 1) css.push("height: 0");
    let up = 0;
    for (let n = el; n !== node; n = n.parentElement) up++;
    if (!up) return label + " (" + what + (css.length ? ": " + css.join("; ") : "") + ")";
    return label + " in a " + what + " (" + (up === 1 ? "its parent" : up + " levels up") + (css.length ? ": " + css.join("; ") : "") + ")";
  }`

export const CAPTURE = String.raw`const MAX_BYTES = 4 * 1024 * 1024, LOAD_WAIT_MS = 300, MAX_REDRAWS = 2, SLICE_MS = 30;
  let screenshotModule = null, screenshotOrigin = "";
  if (typeof drop !== "string" && parent !== window) addEventListener("message", (e) => {
    if (e.source === parent && e.data && e.data.__drop && e.origin && e.origin !== "null") screenshotOrigin = e.origin;
  });
  const screenshotUrl = () => {
    let base = (typeof drop === "string" && drop) || screenshotOrigin;
    if (!base && parent !== window && document.referrer) { try { base = new URL(document.referrer).origin; } catch {} }
    if (!base && location.origin !== "null") base = location.origin;
    return base + ${JSON.stringify(SCREENSHOT_MODULE)};
  };
  // Loaded when someone presses Comment, so the box's screenshot can start the moment it's drawn.
  const loadScreenshot = () => (screenshotModule = screenshotModule || import(screenshotUrl()).catch((error) => { screenshotModule = null; throw error; }));
  const painted = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  // modern-screenshot reads default styles from an iframe it adds, which starts loading its srcdoc then, and a clone
  // that pauses would see its document swap midway. This one has loaded first; null when it didn't within a second,
  // and that clone doesn't pause.
  function sandbox() {
    if (self.origin === "null") return Promise.resolve(shadowSandbox());
    const frame = document.createElement("iframe");
    frame.setAttribute("data-drop-capture-sandbox", "");
    frame.width = "0"; frame.height = "0"; frame.style.visibility = "hidden"; frame.style.position = "fixed";
    frame.srcdoc = '<!DOCTYPE html><meta charset="UTF-8"><title></title><body>';
    return new Promise((resolve) => {
      const timer = setTimeout(() => { frame.remove(); resolve(null); }, 1000);
      // Chrome fires a load for the frame's first, blank document as it's added; that one gets replaced.
      frame.onload = () => {
        if (frame.contentDocument && frame.contentDocument.URL === "about:srcdoc" && frame.contentDocument.body) { clearTimeout(timer); resolve(frame); }
      };
      document.body.appendChild(frame);
    });
  }
  // In an opaque-origin sandbox, such as Drop's frame without a content origin, every iframe the page adds gets an origin
  // of its own, so modern-screenshot can't read the one it would add. It only reads default styles there, from elements
  // it adds and measures, so it gets a shadow root instead: no style of the page reaches in, and nothing is inherited.
  function shadowSandbox() {
    const host = document.createElement("div");
    host.setAttribute("data-drop-capture-sandbox", "");
    host.style.cssText = "all:initial;display:block;position:fixed;left:0;top:0;width:0;height:0;overflow:hidden";
    const root = host.attachShadow({ mode: "closed" });
    document.documentElement.appendChild(host);
    const doc = { body: root, createElement: (name) => document.createElement(name), createElementNS: (ns, name) => document.createElementNS(ns, name) };
    return { contentWindow: { document: doc, getComputedStyle: (el, pseudo) => getComputedStyle(el, pseudo) }, remove: () => host.remove() };
  }
  // modern-screenshot writes each cloned element's computed style inline, about a kilobyte each, and Chromium keeps
  // every SVG image it decodes until the tab closes: 34 MB of SVG and 65 MB of the tab per comment on a 3,000-row
  // table (drop#163). Rows, cells and inline SVG icons share their styles, so each distinct style becomes a class
  // instead. SVG definitions and SVG <style> retain authored CSS, whose important ID rules would beat a class but not an
  // important inline override, so definitions stay inline, and every SVG does when the page has such a <style>.
  function shareStyles(svg) {
    // An SVG <style> applies to the whole clone, not just its own icon.
    const authored = Array.from(svg.querySelectorAll("style")).some((style) => style.parentElement.closest("svg") !== svg);
    const names = new Map();
    let rules = "";
    for (const node of svg.querySelectorAll("[style]")) {
      if (node.closest("defs, symbol")) continue;
      if (node.namespaceURI !== "http://www.w3.org/1999/xhtml" && (authored || node.closest("svg") === svg)) continue;
      const text = node.getAttribute("style");
      let name = names.get(text);
      if (name === undefined) {
        const style = node.style;
        let body = "";
        for (let i = 0; i < style.length; i++) {
          const value = style.getPropertyValue(style[i]);
          // A longhand set through a shorthand with var() has no value of its own; that style stays inline.
          if (!value) { body = null; break; }
          body += style[i] + ":" + value + "!important;";
        }
        name = body === null ? null : "_s" + names.size.toString(36);
        names.set(text, name);
        if (name) rules += "." + name + "{" + body + "}\n";
      }
      if (!name) continue;
      node.removeAttribute("style");
      node.classList.add(name);
    }
    const sheet = svg.firstElementChild && svg.firstElementChild.localName === "style" ? svg.firstElementChild : svg.insertBefore(document.createElement("style"), svg.firstChild);
    sheet.appendChild(document.createTextNode(rules));
  }
  // Live captures run one at a time so rapid comments don't compete for memory or scroll position; a stale capture never
  // blocks a new one. Each measures the page before it waits its turn, so its picture is where its box was drawn.
  let activeCapture = null;
  function captureViewportCanvas(skip, stale, bounds) {
    const prev = activeCapture;
    const entry = { done: null, stale };
    const run = (async () => {
      const pins = pinsNow(skip, bounds), drawn = [scrollX, scrollY];
      try {
        if (prev && !(prev.stale && prev.stale())) await prev.done.catch(() => {});
        if (stale && stale()) return null;
        return await captureViewportNow(skip, stale, pins, drawn);
      } finally {
        pins.release();
        if (activeCapture === entry) activeCapture = null;
      }
    })();
    entry.done = run;
    activeCapture = entry;
    return run;
  }
  async function captureViewport(skip, stale) {
    const taken = await captureViewportCanvas(skip, stale);
    if (!taken) return null;
    // One clone and one canvas: a shot too big as WebP is encoded again from it, at one pixel per CSS pixel, as JPEG.
    // Each canvas is emptied once encoded, so its pixels don't wait for garbage collection.
    const encode = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    try {
      if (stale && stale()) return null;
      let shot = await encode(taken.canvas, "image/webp", 0.85);
      if (!shot || shot.size > MAX_BYTES) {
        const small = document.createElement("canvas");
        small.width = taken.width; small.height = taken.height;
        small.getContext("2d").drawImage(taken.canvas, 0, 0, small.width, small.height);
        shot = await encode(small, "image/jpeg", 0.75);
        small.width = small.height = 0;
      }
      return shot && shot.size <= MAX_BYTES ? shot : null;
    } finally {
      taken.canvas.width = taken.canvas.height = 0;
    }
  }
  // stale() says the comment the screenshot was for is gone, and the clone stops there.
  async function captureViewportNow(skip, stale, pins, drawn) {
    const { createContext, domToCanvas } = await loadScreenshot();
    if (stale && stale()) return null;
    await painted();
    if (stale && stale()) return null;
    // If the page scrolled since the box was drawn, the clone is taken where it was drawn, and the page goes back
    // once it's cloned. That clone doesn't pause, so nobody sees the jump.
    const take = async (scale, sliced = true) => {
      const frame = sliced ? await sandbox() : null;
      sliced = Boolean(frame);
      // The elements whose clones are still open, outermost first: the filter sees each one as its clone starts.
      const open = [], parents = [];
      // A still image needs the computed values, not the motion or scroll rules. Only <use> and definition subtrees
      // can inherit custom properties across shadow boundaries; ordinary inline SVG icons already have resolved styles.
      const properties = Array.from(getComputedStyle(document.documentElement)).filter((name) => !/^(--|animation-|transition-|view-transition-|scroll-|overscroll-)/.test(name));
      const keepVars = (node) => node instanceof SVGElement && (node.localName === "use" || Boolean(node.closest("defs, symbol")));
      let cut = false, slice = performance.now();
      const filter = (node) => {
        // Drop's comment layer (pins, bubbles, suggested insertions) and our capture sandbox stay out.
        if (node === skip || (node.nodeType === 1 && node.matches('${COMMENT_UI}, [data-drop-capture-sandbox]'))) return false;
        if (pins.skipped.has(node) || pins.empty.has(node.parentElement)) return false;
        if (node.nodeType === 1) {
          context.includeStyleProperties = keepVars(node) ? null : properties;
          parents.push(context.currentNodeStyle);
          open.push(node);
        }
        return true;
      };
      const each = async (cloned) => {
        if (stale && stale()) throw new Error("No longer needed");
        pins.apply(cloned);
        const done = open.pop();
        // Otherwise modern-screenshot treats the last sibling's styles as inherited by the next one.
        context.currentNodeStyle = parents.pop();
        if (!sliced || away || performance.now() - slice < SLICE_MS) return;
        await new Promise((resolve) => setTimeout(resolve, 0));
        slice = performance.now();
        if ((done && !done.isConnected) || open.some((node) => !node.isConnected)) cut = true;
      };
      const context = await createContext(document.documentElement, {
        width: pins.width, height: pins.height, backgroundColor: pins.background, scale, timeout: LOAD_WAIT_MS,
        filter, includeStyleProperties: properties, features: { restoreScrollPosition: true }, onCloneEachNode: each, onCloneNode: back,
        onCreateForeignObjectSvg: (svg) => {
          context.drawImageCount = Math.min(context.drawImageCount, MAX_REDRAWS);
          shareStyles(svg);
          return painted();
        },
        autoDestruct: true,
      });
      context.timeout = 15000;
      if (frame) context.sandbox = frame;
      const now = [scrollX, scrollY];
      let away = now[0] !== drawn[0] || now[1] !== drawn[1];
      function back() { if (away) { away = false; scrollTo(now[0], now[1]); } }
      if (away) scrollTo(drawn[0], drawn[1]);
      try {
        const canvas = await domToCanvas(context);
        if (stale && stale()) { canvas.width = canvas.height = 0; return null; }
        if (!cut) return canvas;
        canvas.width = canvas.height = 0;
      } finally {
        back();
        if (frame) frame.remove();
      }
      return take(scale, false);
    };
    const canvas = await take(Math.min(window.devicePixelRatio || 1, 2));
    return canvas ? { canvas, width: pins.width, height: pins.height } : null;
  }

  let pinRun = 0;
  const containsAbsolute = (style) => style.position !== "static" || style.transform !== "none" || style.filter !== "none" || style.perspective !== "none"
    || /paint|layout|strict|content/.test(style.contain || "") || /transform|perspective|filter/.test(style.willChange || "");
  // What an absolute element's position counts from in the clone: the nearest ancestor that contains it, or one whose
  // parent is scrolled, since modern-screenshot moves that one with a transform. Null is the screenshot's top left.
  function containerOf(el) {
    for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
      if (containsAbsolute(getComputedStyle(node))) return node;
      const parent = node.parentElement;
      if (parent && (parent.scrollTop || parent.scrollLeft)) return node;
    }
    return null;
  }
  const CLIPS = /^(auto|hidden|scroll|clip)$/;
  const isOffscreen = (r, area) => r.bottom <= area.top - 64 || r.right <= area.left - 64 || r.top >= area.bottom + 64 || r.left >= area.right + 64;
  const hasSvgId = (el) => el instanceof SVGElement
    ? Boolean(el.id || (el.firstElementChild && el.querySelector("[id]")))
    : Boolean(el.firstElementChild && el.querySelector("svg[id], svg [id]"));
  // Positioned scroll/clip containers clip absolute descendants and prevent margin collapse.
  // On Drop's prototype canvas, each off-screen variant is transformed into its own plane box.
  function clipped(el, style, area, hasFilter) {
    if (hasFilter || !(el instanceof HTMLElement) || el === document.body) return false;
    const canvasItem = el.parentElement === document.body && el.hasAttribute("data-variant") && document.documentElement.dataset.prototypeLayout === "canvas";
    if (!canvasItem) {
      if (style.position === "static" || !/^(block|grid|flex|inline-block|inline-grid|inline-flex|flow-root)$/.test(style.display)
        || !CLIPS.test(style.overflowX) || !CLIPS.test(style.overflowY)) return false;
    }
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    if (canvasItem && (!CLIPS.test(style.overflowX) || !CLIPS.test(style.overflowY))) {
      const sx = el.offsetWidth ? r.width / el.offsetWidth : 1;
      const sy = el.offsetHeight ? r.height / el.offsetHeight : 1;
      if (!isOffscreen({
        left: r.left,
        top: r.top,
        right: r.left + Math.max(el.offsetWidth, el.scrollWidth) * sx,
        bottom: r.top + Math.max(el.offsetHeight, el.scrollHeight) * sy,
      }, area)) return false;
    } else if (!isOffscreen(r, area)) return false;
    return true;
  }
  function pinsNow(skip, bounds) {
    const attr = "data-drop-pin-" + (++pinRun);
    const area = bounds || { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    const found = [];
    const empty = new Set();
    const skipped = new Set();
    const pruneHidden = (node) => {
      if (node instanceof SVGElement && (node.id || node.localName === "style")) return;
      if (!hasSvgId(node)) { skipped.add(node); return; }
      for (let child = node.firstElementChild; child; child = child.nextElementSibling) pruneHidden(child);
    };
    const walkClipped = (el, filtered) => {
      const drop = [];
      let kept = 0;
      for (let child = el.firstElementChild; child; child = child.nextElementSibling) {
        const res = walk(child, true, filtered);
        if (res) kept |= res;
        else drop.push(child);
      }
      if (kept === 1) for (const child of drop) skipped.add(child);
      return kept;
    };
    // Returns 0 when nothing inside escaped a clipped box, 1 when only SVG IDs escaped, 2 when a fixed/sticky/shadow box did.
    const walk = (el, inClipped, hasFilter) => {
      if (el === skip || el.matches('${COMMENT_UI}, [data-drop-capture-sandbox]')) return 0;
      const style = getComputedStyle(el);
      if (style.display === "none") { pruneHidden(el); return inClipped && hasSvgId(el) ? 1 : 0; }
      const filtered = hasFilter || style.filter !== "none";
      const pinned = style.position === "fixed" || style.position === "sticky";
      if (pinned && style.visibility !== "hidden") {
        const r = el.getBoundingClientRect();
        // A zero-size wrapper can paint outside its box through children, a shadow root, or pseudo-elements. Ranges
        // miss the latter two, so keep these wrappers even when their own box is outside the viewport.
        if (!(r.width >= 1 && r.height >= 1 && (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth))) {
          // In a scrolled element, the clone moves its siblings with transforms, which paints them over it unless it's raised.
          const parent = el.parentElement;
          found.push({ el, sticky: style.position === "sticky", rect: r, raise: style.zIndex === "auto" && Boolean(parent && (parent.scrollTop || parent.scrollLeft)) });
        }
      }
      if (!inClipped && clipped(el, style, area, filtered)) {
        // A transformed off-screen prototype item traps fixed descendants too, so only SVG defs can escape it.
        const trapsFixed = el.parentElement === document.body && el.hasAttribute("data-variant") && style.transform !== "none";
        if (trapsFixed) {
          if (!hasSvgId(el)) empty.add(el);
          else for (let child = el.firstElementChild; child; child = child.nextElementSibling) pruneHidden(child);
          return 0;
        }
        if (!walkClipped(el, filtered)) empty.add(el);
        return 0;
      }
      if (inClipped) {
        // Fixed boxes escape a clip; a visible SVG can also reference a definition inside a clipped box.
        if (pinned || el.shadowRoot
          || (!(el instanceof SVGElement) && (getComputedStyle(el, "::before").position === "fixed" || getComputedStyle(el, "::after").position === "fixed"))) {
          inClipped = false;
        } else if (el instanceof SVGElement && el.localName !== "foreignObject" && (!el.firstElementChild || !el.querySelector("foreignObject"))) {
          if (!hasSvgId(el)) return 0;
          pruneHidden(el);
          return 1;
        } else if (el instanceof SVGElement && el.id) {
          inClipped = false;
        } else return walkClipped(el, filtered);
      }
      for (let child = el.firstElementChild; child; child = child.nextElementSibling) walk(child, false, filtered);
      return 2;
    };
    walk(document.documentElement, false, false);
    // Where each sticky element would be unstuck: set static, measured, and put back before the browser paints.
    const sticky = found.filter((pin) => pin.sticky);
    const saved = sticky.map((pin) => pin.el.getAttribute("style"));
    sticky.forEach((pin) => pin.el.style.setProperty("position", "static", "important"));
    sticky.forEach((pin) => { pin.from = pin.el.getBoundingClientRect(); });
    sticky.forEach((pin, i) => {
      // Through the style object first: removing the attribute alone left style="" behind in Chrome.
      pin.el.style.removeProperty("position");
      if (pin.el.getAttribute("style") !== saved[i]) saved[i] === null ? pin.el.removeAttribute("style") : pin.el.setAttribute("style", saved[i]);
    });
    // A zero-size fixed host's rect doesn't describe how its transform paints overflowing children. Keep that
    // transform in the clone and position its layout box instead; folding it into the rect would lose rotation/scale.
    const transforms = ["transform", "translate", "rotate", "scale"];
    found.filter((pin) => !pin.sticky && (pin.rect.width < 1 || pin.rect.height < 1)).forEach((pin) => {
      const saved = pin.el.getAttribute("style");
      try {
        transforms.forEach((name) => pin.el.style.setProperty(name, "none", "important"));
        pin.layout = pin.el.getBoundingClientRect();
      } finally {
        transforms.forEach((name) => pin.el.style.removeProperty(name));
        if (pin.el.getAttribute("style") !== saved) saved === null ? pin.el.removeAttribute("style") : pin.el.setAttribute("style", saved);
      }
    });
    found.forEach((pin, i) => {
      if (!pin.sticky) {
        const box = containerOf(pin.el), parent = pin.el.parentElement;
        const at = box ? box.getBoundingClientRect() : { left: 0, top: 0 };
        const rect = pin.layout || pin.rect;
        // A child of a scrolled element gets that scroll as a transform in the clone; this offsets it.
        pin.left = rect.left - (box ? at.left + box.clientLeft : 0) + (parent ? parent.scrollLeft : 0);
        pin.top = rect.top - (box ? at.top + box.clientTop : 0) + (parent ? parent.scrollTop : 0);
      }
      pin.el.setAttribute(attr, String(i));
    });
    const CLEAR = ["inset", "inset-block-start", "inset-block-end", "inset-inline-start", "inset-inline-end", "right", "bottom",
      "margin-block-start", "margin-block-end", "margin-inline-start", "margin-inline-end", "inline-size", "block-size",
      "min-inline-size", "min-block-size", "max-inline-size", "max-block-size"];
    // The canvas takes the root's background, or the body's: in the clone, the body's covers only its own box.
    const paint = (el) => { const color = el ? getComputedStyle(el).backgroundColor : ""; return color && color !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(color) ? color : null; };
    return {
      empty,
      skipped,
      width: innerWidth,
      height: innerHeight,
      background: paint(document.documentElement) || paint(document.body) || "#ffffff",
      apply(cloned) {
        if (cloned.nodeType !== 1 || !cloned.hasAttribute(attr)) return;
        const pin = found[Number(cloned.getAttribute(attr))];
        cloned.removeAttribute(attr);
        if (!pin) return;
        const style = cloned.style, set = (name, value) => style.setProperty(name, value, "important");
        CLEAR.forEach((name) => style.removeProperty(name));
        if (pin.raise) set("z-index", "1");
        if (pin.sticky) {
          set("position", "relative");
          set("left", (pin.rect.left - pin.from.left) + "px");
          set("top", (pin.rect.top - pin.from.top) + "px");
          return;
        }
        set("position", "absolute");
        set("left", pin.left + "px");
        set("top", pin.top + "px");
        const rect = pin.layout || pin.rect;
        set("width", rect.width + "px");
        set("height", rect.height + "px");
        set("margin", "0");
        set("box-sizing", "border-box");
        set("min-width", "0"); set("min-height", "0"); set("max-width", "none"); set("max-height", "none");
        // Its rect already includes any translate, as in a centered toast.
        if (!pin.layout) transforms.forEach((name) => set(name, "none"));
      },
      release() { found.forEach((pin) => pin.el.removeAttribute(attr)); },
    };
  }

  ${DESCRIBE_PINNED}`
