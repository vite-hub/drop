export interface Screen {
  url: string
  title: string
  html: string
  css: string[]
  assets: string[]
  unread: string[]
  unpainted: number
  links: string[]
  excluded?: string[]
  root: Record<string, string>
  body: Record<string, string>
}

export function pageOf(address: string) {
  const { pathname, hash } = new URL(address)
  const route = /^#!?\//.test(hash) ? hash.split("?")[0]! : ""
  return (pathname + route).replace(/(.)\/$/, "$1")
}

declare global {
  var dropDrawings:
    | { unpainted: HTMLCanvasElement[]; painted: WeakMap<HTMLCanvasElement, string>; restore?: () => void }
    | undefined
}

/* oxlint-disable unicorn/consistent-function-scoping, unicorn/no-useless-spread -- readScreen runs inside the page, so
   everything it needs has to be in it, and it edits attribute lists while it walks them. */
export async function readScreen(expected: string, loading = false): Promise<Screen | null> {
  const source = new URL(expected)
  const ready = () =>
    location.origin === source.origin &&
    location.pathname === source.pathname &&
    document.body !== null &&
    !(window === top && document.querySelector("iframe[data-drop-design]")) &&
    !(
      loading && document.querySelector('body[aria-busy="true"], main[aria-busy="true"], [role=main][aria-busy="true"]')
    )
  if (!ready()) return null

  const XHTML = "http://www.w3.org/1999/xhtml"
  const kept =
    /^(aria-.+|class|id|style|role|dir|lang|part|exportparts|slot|is|hidden|open|popover|type|disabled|readonly|required|multiple|pattern|min|max|minlength|maxlength|step|low|high|optimum|size|rows|cols|wrap|placeholder|label|alt|contenteditable|controls|width|height|colspan|rowspan|span|scope|start|reversed|align|valign|bgcolor|color|face|border|bordercolor|cellpadding|cellspacing|frame|rules|nowrap|noshade|clear|hspace|vspace|compact|data-(state|slot|theme))$/
  const banned =
    /^(on.*|(xlink:)?href|src|srcset|sizes|loading|srcdoc|poster|background|data|action|formaction|ping|target|nonce|integrity|autofocus|autoplay|value|checked|selected|data-(link|draw|frames|scroll|scenes|modal|popover-open|indeterminate|undefined))$/
  const wording = /^(aria-(label|description|valuetext|roledescription|placeholder)|title|alt|placeholder|label)$/
  const leaky = /^\s*[{[]|[?#&][^\s=]*=/
  const hosts = /-|^(article|aside|blockquote|div|footer|h[1-6]|header|main|nav|p|section|span)$/

  const string = String.raw`(?:"[^"\\\n]*(?:\\[^][^"\\\n]*)*"|'[^'\\\n]*(?:\\[^][^'\\\n]*)*')`
  const comment = String.raw`\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/`
  const link = String.raw`(?<![\w-])url\(\s*(?:${string}|[^"'()\\\s]*(?:\\[^][^"'()\\\s]*)*)\s*\)`
  const nested = String.raw`\((?:${string}|[^()"'])*\)`
  const statement = String.raw`(?:${comment}|${string}|${link}|[^;"'])*`
  const fontFace = String.raw`@font-face\s*\{(?:${comment}|${string}|${link}|[^"'{}])*\}`
  const imports = new RegExp(String.raw`${comment}|\\[^]|${string}|@import${statement};?`, "gi")
  const faces = new RegExp(String.raw`${comment}|\\[^]|${fontFace}|${string}`, "gi")
  const rewritten = new RegExp(
    [
      comment,
      String.raw`\\[^]`,
      `@(?:import|charset|namespace)${statement};?`,
      fontFace,
      String.raw`image-set\((?:${string}|${nested}|[^()"'])*\)`,
      link,
      string,
      String.raw`\(\s*prefers-color-scheme\s*(?::[^)]*)?\)`,
      String.raw`(?<![\w-])color-scheme\s*:\s*(?:light\s+dark|dark\s+light)\b`,
      String.raw`:defined\b`,
    ].join("|"),
    "gi",
  )

  const dark = matchMedia("(prefers-color-scheme: dark)").matches
  const inert = document.implementation.createHTMLDocument()
  const assets = new Set<string>()
  const links: string[] = []

  function token(value: string, base = document.baseURI) {
    if (/^\s*(data:|#|$)/i.test(value)) return value.trim()
    const url = URL.parse(value, base)
    if (!url || !/^(https?|blob):$/.test(url.protocol)) return ""
    const { hash } = url
    url.hash = ""
    if (hash && url.href === location.href.split("#")[0]) return hash
    assets.add(url.href)
    return `drop-asset:${encodeURIComponent(url.href)}${hash}`
  }

  const address = (text: string) =>
    (/^url\(/i.test(text) ? text.slice(4, -1).trim() : text)
      .replace(/^["']|["']$/g, "")
      .replace(/\\(?:([\da-f]{1,6})\s?|\n|([^]))/gi, (_, hex?: string, char?: string) =>
        hex ? String.fromCodePoint(Math.min(Number.parseInt(hex, 16), 0x10ffff)) : (char ?? ""),
      )

  function cssUrl(text: string, base: string) {
    const value = token(address(text), base)
    return /^data:/i.test(value) ? (/^url/i.test(text) ? text : `url(${text})`) : `url("${value}")`
  }

  function rewrite(css: string, base: string): string {
    return css.replace(rewritten, (match) => {
      if (match.startsWith("/*")) return "/**/"
      if (/^@(import|charset)/i.test(match)) return ""
      if (/^@font-face/i.test(match)) return readFace(match, base)
      if (/^image-set/i.test(match))
        return match.replace(new RegExp(String.raw`type${nested}|${link}|${string}`, "gi"), (part) =>
          /^type/i.test(part) ? part : cssUrl(part, base),
        )
      if (/^url/i.test(match)) return cssUrl(match, base)
      if (match.startsWith("(")) {
        const scheme = /:\s*([\w-]+)/.exec(match)?.[1]?.toLowerCase()
        return !scheme || scheme === (dark ? "dark" : "light") ? "(min-width:0px)" : "(max-width:0px)"
      }
      if (/^color-scheme/i.test(match)) return `color-scheme:${dark ? "dark" : "light"}`
      if (match.startsWith(":")) return ":not([data-undefined])"
      return match
    })
  }

  function parse(css: string) {
    const style = inert.createElement("style")
    style.textContent = css
    inert.head.append(style)
    return style.sheet!.cssRules
  }

  const faceKey = (family: string, weight: string, style: string, stretch: string, range: string) =>
    [address(family), weight || "normal", style || "normal", stretch || "normal", range || "U+0-10FFFF"]
      .join("|")
      .replace(/\b400\b/, "normal")
      .replace(/\b700\b/, "bold")
      .toLowerCase()
  let loadedFaces = new Set<string>()

  function readFace(face: string, base: string) {
    const rule = parse(face)[0]
    if (!(rule instanceof CSSFontFaceRule)) return ""
    const get = (name: string) => rule.style.getPropertyValue(name)
    const used = loadedFaces.has(
      faceKey(get("font-family"), get("font-weight"), get("font-style"), get("font-stretch"), get("unicode-range")),
    )
    const parts = face
      .slice(face.indexOf("{") + 1, -1)
      .replace(new RegExp(`${comment}|${string}|${link}`, "gi"), (part) => (part.startsWith("/*") ? "" : part))
      .match(new RegExp(`(?:${string}|${link}|[^;"'])+`, "gi"))!
      .map((part) => part.trim())
    const src = parts.findLast((part) => /^src\s*:/i.test(part)) ?? ""
    const options = src.replace(/^src\s*:/i, "").match(new RegExp(`(?:${link}|${string}|${nested}|[^,"'()])+`, "gi"))
    const local = options?.filter((option) => /^\s*local\(/i.test(option)) ?? []
    const remote = options?.filter((option) => !local.includes(option)) ?? []
    if (remote.length && !used) return ""
    const best =
      remote.find((option) => /woff2/i.test(option)) ??
      remote.find((option) => /woff/i.test(option)) ??
      remote.find((option) => !/\.eot|\.svg|format\(["']?(embedded|svg)/i.test(option)) ??
      remote[0]
    const rest = parts.filter((part) => part && !/^(src|font-display)\s*:/i.test(part))
    const chosen = best?.replace(new RegExp(link, "i"), (part) => cssUrl(part, base))
    return `@font-face{${rest.join(";")};src:${[...local, ...(chosen ? [chosen] : [])].join(",")}}`
  }

  const files = new Map<string, Promise<{ text: string; url: string } | null | undefined>>()
  function load(url: string) {
    const file =
      files.get(url) ??
      fetch(url, {
        cache: "force-cache",
        credentials: new URL(url).origin === location.origin ? "include" : "same-origin",
        signal: AbortSignal.timeout(5000),
      })
        .then(async (response) =>
          response.ok && !response.headers.get("content-type")?.includes("text/html")
            ? { text: await response.text(), url: response.url || url }
            : null,
        )
        .catch(() => undefined)
    files.set(url, file)
    return file
  }

  const wrap = (rule: string, condition: string | undefined, css: string) =>
    condition === undefined ? css : `${rule} ${condition}{${css}}`

  async function readImport(rule: string, base: string, parents: string[]) {
    const [, target = "", rest = ""] =
      new RegExp(String.raw`^@import\s*(${link}|${string})([^]*?);?$`, "i").exec(rule) ?? []
    const [, layered, layer, supports, media] =
      /^\s*(layer\b(?:\(([^)]*)\))?)?\s*(?:supports\(((?:[^()]|\([^()]*\))*)\))?\s*([^]*?)\s*$/i.exec(rest) ?? []
    const url = URL.parse(address(target), base)?.href
    if (!url || parents.includes(url)) return ""
    const file = await load(url)
    const css = file
      ? await readCss(file.text, file.url, [...parents, url])
      : `@import url("${token(address(target), base)}");`
    return wrap(
      "@media",
      media ? rewrite(media, base) : undefined,
      wrap("@supports", supports && `(${supports})`, wrap("@layer", layered && (layer ?? ""), css)),
    )
  }

  async function readCss(css: string, base: string, parents: string[] = []): Promise<string> {
    let text = ""
    let end = 0
    if (/@import/i.test(css)) {
      for (const match of css.matchAll(imports)) {
        if (!/^@import/i.test(match[0])) continue
        const before = css.slice(end, match.index)
        const rules = before.replace(new RegExp(comment, "g"), "")
        if (!/^(?:\s|@charset[^;]*;|@layer[^;{}]*;)*$/i.test(rules)) break
        text += rewrite(before, base) + (await readImport(match[0], base, parents))
        end = match.index + match[0].length
      }
    }
    return text + rewrite(css.slice(end), base)
  }

  function rulesOf(sheet: CSSStyleSheet) {
    try {
      return sheet.cssRules
    } catch {
      return undefined
    }
  }

  const texts = (rules: CSSRuleList) => Array.from(rules, (rule) => rule.cssText).join("\n")
  const comparable = (rules: CSSRuleList) => texts(rules).replace(new RegExp(link, "gi"), "")
  const fluid = /width|inline-size|orientation/
  const responsive: string[] = []

  function findResponsive(rules: CSSRuleList, sized: boolean, parent = "") {
    // SAFETY: every member is optional here, and is checked before use.
    const list: Partial<CSSStyleRule & CSSContainerRule & CSSMediaRule & CSSImportRule>[] = Array.from(rules)
    for (const rule of list) {
      const query = rule.media?.mediaText ?? ("containerQuery" in rule ? rule.conditionText : "")
      const within = sized || fluid.test(query ?? "")
      const own = rule.selectorText
      const selector = own && parent ? own.replaceAll("&", `:is(${parent})`) : (own ?? parent)
      if (within && selector && rule.style?.display && CSS.supports(`selector(:is(${selector}))`))
        responsive.push(selector)
      const inner = rule.cssRules ?? (rule.styleSheet && rulesOf(rule.styleSheet))
      if (inner) findResponsive(inner, within, selector)
    }
  }

  async function readSheet(sheet: CSSStyleSheet) {
    if (sheet.disabled) return ""
    const file = sheet.href ? await load(sheet.href) : undefined
    const base = file?.url ?? sheet.href ?? sheet.ownerNode?.baseURI ?? document.baseURI
    const media = sheet.media.mediaText
    const live = rulesOf(sheet)
    if (!live && !file)
      return wrap("@media", media ? rewrite(media, base) : undefined, `@import url("${token(sheet.href!)}");`)
    const written = file?.text ?? (sheet.href ? "" : (sheet.ownerNode?.textContent ?? ""))
    const parsed = parse(written)
    findResponsive(live ?? parsed, fluid.test(media))
    const edited = live && comparable(live) !== comparable(parsed)
    return wrap("@media", media ? rewrite(media, base) : undefined, await readCss(edited ? texts(live) : written, base))
  }

  function shadowOf(el: Element): ShadowRoot | null {
    if (!hosts.test(el.localName) || /^drop-(review|capture|comments|bubble)$/.test(el.localName)) return null
    // SAFETY: Chrome's API and Firefox's property are both optional here.
    const { chrome } = globalThis as { chrome?: { dom?: { openOrClosedShadowRoot(node: Element): ShadowRoot | null } } }
    return (
      chrome?.dom?.openOrClosedShadowRoot(el) ??
      // SAFETY: see above.
      (el as { openOrClosedShadowRoot?: ShadowRoot | null }).openOrClosedShadowRoot ??
      el.shadowRoot
    )
  }

  function adoptedBy(root: Document | ShadowRoot) {
    // SAFETY: only Firefox has wrappedJSObject. It refuses to read this list through its content script wrappers.
    const { wrappedJSObject } = root as { wrappedJSObject?: Document }
    return [...(wrappedJSObject ?? root).adoptedStyleSheets]
  }

  const shadows = new Map<Element, ShadowRoot>()
  const roots: (Document | ShadowRoot)[] = [document]
  for (const root of roots) {
    for (const el of root.querySelectorAll("*")) {
      const shadow = shadowOf(el)
      if (!shadow) continue
      shadows.set(el, shadow)
      roots.push(shadow)
    }
  }
  const all = <T extends Element>(selector: string) => roots.flatMap((root) => [...root.querySelectorAll<T>(selector)])

  const images = all<HTMLImageElement>("img")
  for (const image of images) image.loading = "eager"
  const pending = images
    .filter((image) => !image.complete)
    .map(
      (image) =>
        new Promise((resolve) => {
          image.addEventListener("load", resolve, { once: true })
          image.addEventListener("error", resolve, { once: true })
        }),
    )
  const pause = (ms: number) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms)
    })
  await Promise.race([Promise.all([...pending, document.fonts.ready]), pause(4000)])
  loadedFaces = new Set(
    Array.from(document.fonts)
      .filter((face) => face.status === "loaded")
      .map((face) => faceKey(face.family, face.weight, face.style, face.stretch, face.unicodeRange)),
  )

  const placedCss = new Map<Node, string>()
  const pageCss = await Promise.all(
    [...document.styleSheets, ...adoptedBy(document)].map(async (sheet) => {
      const css = await readSheet(sheet)
      if (!document.body.contains(sheet.ownerNode) || !/@scope\s*\{/i.test(css)) return css
      placedCss.set(sheet.ownerNode!, css)
      return ""
    }),
  )
  const read = new Map<CSSStyleSheet, Promise<string>>()
  await Promise.all(
    roots.slice(1).map(async (root) => {
      for (const sheet of root.styleSheets) placedCss.set(sheet.ownerNode!, await readSheet(sheet))
      const adopted = adoptedBy(root).map((sheet) => {
        const css = read.get(sheet) ?? readSheet(sheet)
        read.set(sheet, css)
        return css
      })
      placedCss.set(root, (await Promise.all(adopted)).join("\n"))
    }),
  )

  const sprites = new Map<string, Document>()
  const unread = new Set<string>()
  await Promise.all(
    all("use").map(async (use) => {
      const url = URL.parse(use.getAttribute("href") ?? use.getAttribute("xlink:href") ?? "#", document.baseURI)
      if (!url || url.origin !== location.origin) return
      url.hash = ""
      if (url.href === location.href.split("#")[0]) return
      let file = await load(url.href)
      if (file === undefined) {
        files.delete(url.href)
        file = await load(url.href)
      }
      if (file === undefined) unread.add(url.href)
      if (file) sprites.set(url.href, new DOMParser().parseFromString(file.text, "image/svg+xml"))
    }),
  )
  await Promise.race([new Promise((resolve) => requestAnimationFrame(resolve)), pause(200)])
  if (!ready()) return null

  const fonts = new Set<string>()
  const css = pageCss.map((text) =>
    text.replace(faces, (match) => {
      if (!/^@font-face/i.test(match)) return match
      fonts.add(match)
      return ""
    }),
  )
  const everyCss = [...css, ...placedCss.values()].join("\n")
  const mentioned = new Set(
    Array.from(everyCss.matchAll(/(?:\[\s*(?:[\w-]*\|)?|\battr\(\s*)((?:[\w-]|\\.)+)/g), (match) =>
      match[1]!.replaceAll("\\", "").toLowerCase(),
    ),
  )
  const responsiveSelector = responsive.join(",")
  const referenced = new Set<Element>()
  const needed = new Set<Element>()
  const markup = roots.map((root) => (root instanceof Document ? root.body : root).innerHTML).join("\n") + everyCss
  const ids = new Set(Array.from(markup.matchAll(/(?:href="|url\((?:&quot;|["'])?)#([^"'&)]+)/g), (match) => match[1]!))
  for (const root of roots) {
    for (const id of ids) {
      const target = root.getElementById(id)
      if (!(target instanceof SVGElement)) continue
      referenced.add(target)
      for (let el: Element | null = target; el; el = el.parentElement) needed.add(el)
    }
  }

  function addStyle(el: Element, style: string) {
    el.setAttribute("style", `${el.getAttribute("style") ?? ""};${style}`.replace(/^;/, ""))
  }

  const held = new Map<Element, string>()
  const animations = document.getAnimations()
  for (const animation of animations) {
    const { effect } = animation
    if (
      !(effect instanceof KeyframeEffect) ||
      !effect.target ||
      effect.pseudoElement ||
      "transitionProperty" in animation
    )
      continue
    const { target } = effect
    const fromCss = "animationName" in animation
    const stopped = ({ effect: other, playState }: Animation) =>
      !(other instanceof KeyframeEffect) || other.target !== target || /paused|finished/.test(playState)
    if (fromCss && !animations.every(stopped)) continue
    const computed = getComputedStyle(target)
    const { style } = inert.createElement("i")
    for (const name of new Set(effect.getKeyframes().flatMap((frame) => Object.keys(frame)))) {
      if (/^(offset|computedOffset|easing|composite)$/.test(name)) continue
      if (name.startsWith("--")) style.setProperty(name, computed.getPropertyValue(name))
      else if (name in computed) Object.assign(style, { [name]: Reflect.get(computed, name) })
    }
    const values = (held.get(target) ?? "") + style.cssText
    held.set(target, fromCss ? `${values}animation:none;` : values)
  }

  function tidy(el: Element, muted = false) {
    const foreign = el.namespaceURI !== XHTML
    const animatesLink = /href|^on/i.test(el.getAttribute("attributeName") ?? "")
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase()
      const standard = kept.test(name) || (foreign && !name.startsWith("data-"))
      if (animatesLink || banned.test(name) || !(standard || mentioned.has(name)) || (muted && wording.test(name)))
        el.removeAttributeNode(attr)
      else if (muted && attr.value.includes("url(")) attr.value = attr.value.replace(new RegExp(link, "gi"), "none")
      else if (name === "style" || attr.value.includes("url(")) attr.value = rewrite(attr.value, document.baseURI)
      else if (!standard && leaky.test(attr.value)) attr.value = ""
    }
  }

  function pixels(canvas: HTMLCanvasElement, type?: string) {
    try {
      return canvas.toDataURL(type, 0.92)
    } catch {
      return ""
    }
  }

  const drawings = (globalThis.dropDrawings ??= { unpainted: [], painted: new WeakMap() })
  drawings.unpainted = []
  function readDrawing(canvas: HTMLCanvasElement, el: Element) {
    const photo = drawings.painted.get(canvas)
    drawings.painted.delete(canvas)
    if (photo) {
      if (Math.abs(canvas.width / canvas.height / (canvas.clientWidth / canvas.clientHeight) - 1) < 0.01)
        addStyle(el, "object-fit:cover")
      return photo
    }
    if (canvas.width && canvas.height && canvas.checkVisibility()) {
      const sample = Object.assign(document.createElement("canvas"), { width: 64, height: 64 }).getContext("2d")!
      sample.drawImage(canvas, 0, 0, 64, 64)
      try {
        const colors = new Uint32Array(sample.getImageData(0, 0, 64, 64).data.buffer)
        if (colors.every((color) => color === colors[0])) drawings.unpainted.push(canvas)
      } catch {
        drawings.unpainted.push(canvas)
      }
    }
    return pixels(canvas)
  }

  const excluded = new Set<string>()
  function destination(node: Element) {
    if (!node.matches("a[href], button, [role=button], [role=link]")) return
    const href = node.getAttribute("href") ?? node.getAttribute("data-href") ?? node.getAttribute("data-url")
    const base = location.href === "about:srcdoc" && href?.startsWith("#") ? location.href : document.baseURI
    const target = href && URL.parse(href, base)
    if (!target || target.origin !== location.origin || target.protocol !== location.protocol) return
    if (target.username || target.password) return
    if (
      node.matches(":disabled, [aria-disabled=true], [download], [data-method], [formaction]") ||
      /\b(?:log out|sign out|delete|remove|revoke|unsubscribe|disconnect|checkout|cerrar sesi[oó]n|eliminar|borrar)\b/i.test(
        node.getAttribute("aria-label") || node.textContent || "",
      )
    ) {
      excluded.add(target.href)
      return
    }
    return target.href
  }

  function harvest(node: Element, el: Element) {
    const target = destination(node)
    if (!target) return
    const known = links.indexOf(target)
    if (node.checkVisibility()) el.setAttribute("data-link", String(links.push(target) - 1))
    else if (known >= 0) el.setAttribute("data-link", String(known))
  }

  function readImage(node: HTMLImageElement, el: Element) {
    const src = node.currentSrc || node.getAttribute("src")
    if (src) el.setAttribute("src", token(src))
    const sized = node.hasAttribute("width") || node.hasAttribute("height")
    if (!sized && (node.srcset || node.closest("picture")) && node.offsetWidth === node.naturalWidth)
      el.setAttribute("width", String(node.naturalWidth))
  }

  function readVideo(node: HTMLVideoElement, el: Element) {
    const { videoWidth: width, videoHeight: height, poster, played } = node
    let frame = ""
    if (node.readyState > 1 && width && !(poster && !played.length)) {
      const canvas = Object.assign(document.createElement("canvas"), { width, height })
      canvas.getContext("2d")!.drawImage(node, 0, 0)
      frame = pixels(canvas)
    }
    if (frame || poster) el.setAttribute("poster", frame || token(poster))
  }

  function readInput(node: HTMLInputElement, el: Element) {
    if (/^(radio|checkbox)$/.test(node.type)) {
      el.toggleAttribute("checked", node.checked)
      if (node.indeterminate) el.setAttribute("data-indeterminate", "")
    } else if (node.type === "image") el.setAttribute("src", token(node.src))
    else if (node.type !== "hidden" && node.type !== "file" && node.value && !isSecret(node))
      el.setAttribute("value", node.value)
  }

  function isSecret(node: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) {
    const masked = getComputedStyle(node).getPropertyValue("-webkit-text-security")
    return (
      node.type === "password" ||
      /one-time-code|cc-|password/i.test(node.getAttribute("autocomplete") ?? "") ||
      (masked !== "" && masked !== "none")
    )
  }

  const inlined = new Map<Node, Set<string>>()
  function readReference(node: Element, el: Element) {
    const href = node.getAttribute("href") ?? node.getAttribute("xlink:href")
    if (href === null) return
    if (node.localName === "a") el.setAttribute("href", "#")
    else if (/^(image|feImage)$/.test(node.localName)) el.setAttribute("href", token(href))
    else if (href.startsWith("#")) el.setAttribute("href", href)
    else if (node.localName === "use") {
      const url = new URL(href, document.baseURI)
      const id = decodeURIComponent(url.hash.slice(1))
      url.hash = ""
      const sprite = sprites.get(url.href)
      if (sprite) el.setAttribute("href", inlineSprite(node.getRootNode(), el, sprite, id))
      else if (url.href === location.href.split("#")[0]) el.setAttribute("href", `#${id}`)
    }
  }

  const definitions = new Map<Element, Element>()
  function inlineSprite(root: Node, use: Element, sprite: Document, id: string) {
    const name = `drop-sprite-${[...sprites.values()].indexOf(sprite)}-${id}`
    const done = inlined.get(root) ?? new Set()
    inlined.set(root, done)
    const symbol = id ? sprite.getElementById(id) : sprite.documentElement
    if (!symbol || done.has(name)) return `#${name}`
    done.add(name)
    const drawing = use.closest("svg")
    const shared = /^(linearGradient|radialGradient|pattern|clipPath|mask|filter|marker)$/.test(symbol.localName)
    const place =
      shared && drawing ? (definitions.get(drawing) ?? inert.createElementNS(drawing.namespaceURI, "defs")) : use
    if (shared && drawing) definitions.set(drawing, place)
    copy(symbol, place)
    const clone = place.lastElementChild!
    for (const el of [clone, ...clone.querySelectorAll("*")]) {
      for (const attr of el.attributes) {
        if (attr.name === "id") attr.value = `drop-sprite-${[...sprites.values()].indexOf(sprite)}-${attr.value}`
        else
          attr.value = attr.value.replace(/(^|url\(["']?)#([^"')]+)/g, (match, before: string, other: string) =>
            before || attr.name === "href" ? before + inlineSprite(root, use, sprite, other) : match,
          )
      }
    }
    clone.id = name
    return `#${name}`
  }

  function reserve(el: Element, style: CSSStyleDeclaration, width: number) {
    if (/absolute|fixed/.test(style.position)) return
    addStyle(
      el,
      style.display === "inline"
        ? `padding-left:${width}px`
        : `min-width:${style.width};min-height:${style.height}`.replaceAll("auto", "0"),
    )
  }

  function copyShadow(node: Element, shadow: ShadowRoot, el: Element) {
    const template = inert.createElement("template")
    template.setAttribute("shadowrootmode", "open")
    template.setAttribute("shadowrootclonable", "")
    for (const child of shadow.childNodes) copy(child, template.content)
    const adopted = placedCss.get(shadow)
    if (adopted) template.content.append(styleOf(adopted))
    el.append(template)
    const shown = new Set<Node>([...shadow.querySelectorAll("slot")].flatMap((slot) => slot.assignedNodes()))
    for (const child of node.childNodes) copy(child, el, !shown.has(child))
  }

  function styleOf(text: string) {
    const style = inert.createElement("style")
    style.textContent = text.replace(/<(?=\/style)/gi, "\\3c ")
    return style
  }

  function readScene(node: Element, el: Element) {
    const scene = globalThis.dropScenes?.played.get(node)
    if (!scene) return
    const steps = scene.steps.map(({ top, attributes: look }) => {
      const probe = inert.createElementNS(node.namespaceURI, node.localName)
      for (const [name, value] of Object.entries(look)) if (value !== null) probe.setAttribute(name, value)
      tidy(probe)
      const copied = Object.entries(look).map(([name, value]) => [
        name,
        name === "data-draw" ? value : probe.getAttribute(name),
      ])
      return { top, attributes: Object.fromEntries(copied) }
    })
    el.setAttribute("data-scenes", JSON.stringify({ depth: scene.depth, steps }))
  }

  function copy(node: Node, parent: Node, hidden = false) {
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
      if (!hidden) parent.appendChild(inert.createTextNode(node.nodeValue ?? ""))
      return
    }
    if (!(node instanceof Element) || /^drop-(review|capture|comments|bubble)$/.test(node.localName)) return
    const html = node.namespaceURI === XHTML
    const tag = node.localName.toLowerCase()
    if (placedCss.has(node)) {
      parent.appendChild(styleOf(placedCss.get(node)!))
      return
    }
    if (
      /^(script|noscript|template|style|metadata)$/.test(tag) ||
      (html && /^(base|link|meta|title|head)$/.test(tag))
    ) {
      const shell = inert.createElementNS(
        node.namespaceURI,
        /^(base|link|meta|title|head)$/.test(tag) ? "template" : tag,
      )
      if (tag === "script") shell.setAttribute("type", "text/plain")
      parent.appendChild(shell)
      return
    }

    const style = getComputedStyle(node)
    const later = globalThis.dropScenes?.shown.has(node)
    const gone = (style.display === "none" && !later) || style.contentVisibility === "hidden"
    const elsewhere = gone && responsiveSelector !== "" && node.matches(responsiveSelector)
    const muted = !referenced.has(node) && (hidden || (gone && !elsewhere))
    const invisible = !muted && !later && /hidden|collapse/.test(style.visibility)
    const partly =
      invisible &&
      (/^table-(row|header|footer)/.test(style.display) ||
        [...node.querySelectorAll("*")].some((child) => getComputedStyle(child).visibility === "visible"))

    let el: Element = inert.importNode(node, false)
    tidy(el, muted || invisible)
    if (tag.includes("-") && html && !node.matches(":defined")) el.setAttribute("data-undefined", "")
    parent.appendChild(el)
    if (muted || (invisible && !partly)) {
      if (invisible) reserve(el, style, node.getBoundingClientRect().width)
      for (const child of node.children) if (needed.has(child)) copy(child, el, true)
      return
    }

    if (held.has(node)) addStyle(el, held.get(node)!)
    readScene(node, el)
    if (node.scrollLeft || node.scrollTop) el.setAttribute("data-scroll", `${node.scrollLeft},${node.scrollTop}`)
    if (!html) readReference(node, el)
    else if (/^(a|area)$/.test(tag) && node.hasAttribute("href")) el.setAttribute("href", "#")
    harvest(node, el)

    const background = html && node.getAttribute("background")
    if (background) el.setAttribute("background", token(background))
    if (/^(slot|map)$/.test(tag) && node.hasAttribute("name")) el.setAttribute("name", node.getAttribute("name")!)
    if (/^(button|li|progress|meter)$/.test(tag) && node.hasAttribute("value"))
      el.setAttribute("value", node.getAttribute("value")!)
    if (node.matches("input, textarea, select, button, [contenteditable]")) el.setAttribute("inert", "")
    if (node instanceof HTMLImageElement) readImage(node, el)
    if (node instanceof HTMLInputElement) readInput(node, el)
    if (node instanceof HTMLOptionElement && node.selected) {
      const select = node.closest("select")
      if (!select || !isSecret(select)) el.setAttribute("selected", "")
    }
    if (node instanceof HTMLDialogElement && node.matches(":modal")) {
      el.removeAttribute("open")
      el.setAttribute("data-modal", "")
    }
    if (node.matches("[popover]:popover-open")) {
      el.setAttribute("popover", "manual")
      el.setAttribute("data-popover-open", "")
    }
    if (node instanceof HTMLCanvasElement) {
      el.setAttribute("width", String(node.width))
      el.setAttribute("height", String(node.height))
      const frames = el.hasAttribute("data-scenes") && globalThis.dropScenes?.films.get(node)
      const drawing = frames ? "" : readDrawing(node, el)
      if (frames) el.setAttribute("data-frames", JSON.stringify(frames))
      if (drawing) el.setAttribute("data-draw", drawing)
    }
    if (node instanceof HTMLVideoElement) readVideo(node, el)
    if (tag === "iframe") addStyle(el, "color-scheme:light")
    if (node instanceof HTMLObjectElement || node instanceof HTMLEmbedElement) {
      const file = node instanceof HTMLObjectElement ? node.data : node.src
      const image = node.type.startsWith("image/") || /\.(svg|png|jpe?g|gif|webp|avif)$/i.test(file.split(/[?#]/)[0]!)
      const box = inert.createElement(image ? "img" : "canvas")
      for (const attr of [...el.attributes]) box.setAttributeNode(el.removeAttributeNode(attr))
      if (image) box.setAttribute("src", token(file))
      addStyle(box, `width:${node.offsetWidth}px;height:${node.offsetHeight}px;box-sizing:border-box`)
      el.replaceWith(box)
      el = box
    }
    if (/^(canvas|video|audio|iframe|object|embed)$/.test(tag)) return
    if (node instanceof HTMLTextAreaElement) {
      if (!isSecret(node)) el.textContent = node.value
    } else if (shadows.has(node)) copyShadow(node, shadows.get(node)!, el)
    else {
      const closed = node instanceof HTMLDetailsElement && !node.open
      const summary = closed && node.querySelector(":scope > summary")
      const filled = node instanceof HTMLSlotElement && node.assignedNodes().length > 0
      for (const child of node.childNodes) {
        const text = child.nodeType === Node.TEXT_NODE
        copy(child, el, filled || (closed && child !== summary) || (text && invisible))
      }
    }
    if (/^(pre|textarea|listing)$/.test(tag) && el.firstChild?.nodeValue?.startsWith("\n")) el.prepend("\n")
  }

  function attributes(node: HTMLElement, style = "") {
    const el = inert.importNode(node, false)
    tidy(el)
    if (held.has(node)) addStyle(el, held.get(node)!)
    if (style) addStyle(el, style)
    readScene(node, el)
    if (node.scrollLeft || node.scrollTop) el.setAttribute("data-scroll", `${node.scrollLeft},${node.scrollTop}`)
    return Object.fromEntries(Array.from(el.attributes, ({ name, value }) => [name, value]))
  }

  const content = inert.createElement("body")
  for (const child of document.body.childNodes) copy(child, content)
  for (const [drawing, defs] of definitions) drawing.append(defs)
  const found = new Set(links)
  for (const node of document.querySelectorAll("a[href]")) {
    const target = destination(node)
    if (target) found.add(target)
  }
  links.push(...found.difference(new Set(links)))
  const { colorScheme } = getComputedStyle(document.documentElement)
  const scheme =
    colorScheme === "normal"
      ? (document.querySelector<HTMLMetaElement>("meta[name=color-scheme]")?.content ?? "")
      : colorScheme
  const both = /dark/.test(scheme) && /light/.test(scheme)
  const pinned = both ? (dark ? "dark" : "light") : colorScheme === "normal" ? scheme : ""
  const root = attributes(document.documentElement, pinned && `color-scheme:${pinned}`)
  const body = attributes(document.body)
  const headings = Array.from(content.querySelectorAll("h1"), (heading) => heading.textContent.trim())
  return {
    url: location.href,
    title: headings.find(Boolean) ?? document.title,
    html: content.innerHTML,
    css: [...fonts, ...css].filter((text) => text.trim()),
    assets: [...assets],
    unread: [...unread],
    unpainted: drawings.unpainted.length,
    links,
    excluded: [...excluded],
    root,
    body,
  }
}
