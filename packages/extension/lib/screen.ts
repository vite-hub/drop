export interface Screen {
  url: string
  title: string
  html: string
  css: string[]
  links: string[]
  theme: string
  bodyClass: string
  bodyStyle: string
}

export function readScreen(expected: string, loading = false): Screen | null {
  const source = new URL(expected)
  if (location.origin !== source.origin || location.pathname !== source.pathname || !document.body) return null
  if (
    loading &&
    document.querySelector('body[aria-busy="true"], main[aria-busy="true"], [role=main][aria-busy="true"]')
  )
    return null
  const links: string[] = []
  const clean = document.implementation.createHTMLDocument()
  const tags = new Set(
    "a abbr address article aside b bdi bdo blockquote br button caption code col colgroup dd del details dialog div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr i img input kbd label legend li main mark nav ol p pre progress s samp section select small span strong sub summary sup table tbody td textarea tfoot th thead time tr u ul wbr svg g path rect circle ellipse line polyline polygon".split(
      " ",
    ),
  )
  const attrs =
    /^(class|id|style|role|dir|lang|aria-(current|expanded|selected|hidden)|data-(state|slot|theme|v-[a-f\d]+)|width|height|colspan|rowspan|open|viewBox|fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|fill-rule|clip-rule|d|points|transform|cx|cy|x|x1|x2|y|y1|y2|r|rx|ry)$/
  const remote = /url\((?!\s*["']?(?:data:image\/|#))[^)]*\)/gi
  const local = (css: string) => css.replace(remote, "none")

  function copy(node: Node, parent: Element) {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.append(node.textContent ?? "")
      return
    }
    if (!(node instanceof Element)) return
    const tag = node.localName
    if (
      /^(script|style|template|noscript|iframe|object|embed|drop-review|head|link|meta|title|foreignObject)$/i.test(tag)
    )
      return
    const style = getComputedStyle(node)
    if (
      node.matches("[hidden], [contenteditable], input[type=hidden], dialog:not([open])") ||
      style.display === "none" ||
      style.visibility === "hidden"
    )
      return
    const el = clean.createElementNS(node.namespaceURI, tags.has(tag) ? tag : "div")
    for (const { name, value } of node.attributes) {
      if (attrs.test(name)) el.setAttribute(name, local(value))
    }
    if (
      node.matches("a[href]:not([download]), button, [role=button], [role=link]") &&
      !node.matches(":disabled, [aria-disabled=true], [download], [data-method], [formaction]") &&
      !/\b(?:log out|sign out|delete|remove|revoke|unsubscribe|disconnect|checkout|cerrar sesi[oó]n|eliminar|borrar)\b/i.test(
        node.getAttribute("aria-label") || node.textContent || "",
      )
    ) {
      const href = node.getAttribute("href") ?? node.getAttribute("data-href") ?? node.getAttribute("data-url")
      const target = href && URL.parse(href, document.baseURI)
      if (
        target &&
        target.protocol === location.protocol &&
        target.origin === location.origin &&
        !target.username &&
        !target.password
      )
        el.setAttribute("data-link", String(links.push(target.href) - 1))
    }
    if (node instanceof HTMLImageElement && node.naturalWidth) {
      const canvas = clean.createElement("canvas")
      const scale = Math.min(1, 960 / Math.max(node.naturalWidth, node.naturalHeight))
      canvas.width = Math.round(node.naturalWidth * scale)
      canvas.height = Math.round(node.naturalHeight * scale)
      try {
        canvas.getContext("2d")?.drawImage(node, 0, 0, canvas.width, canvas.height)
        el.setAttribute("src", canvas.toDataURL("image/webp", 0.85))
      } catch {}
    }
    if (node instanceof HTMLInputElement && ["radio", "checkbox"].includes(node.type)) {
      el.setAttribute("type", node.type)
      el.toggleAttribute("checked", node.checked)
    }
    parent.append(el)
    if (node.matches("input,textarea,select,button")) el.setAttribute("inert", "")
    if (node.matches("input,textarea,select")) return
    if (node instanceof HTMLDetailsElement && !node.open) {
      const summary = node.querySelector(":scope > summary")
      if (summary) copy(summary, el)
      return
    }
    for (const child of node.childNodes) copy(child, el)
  }

  for (const child of document.body.childNodes) copy(child, clean.body)
  const css: string[] = []
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
    if (sheet.disabled) continue
    try {
      css.push(
        local(
          Array.from(sheet.cssRules, (rule) => rule.cssText)
            .filter((rule) => !/^@(import|font-face)/i.test(rule))
            .join("\n"),
        ),
      )
    } catch {}
  }
  return {
    url: location.href,
    title: clean.body.querySelector("h1")?.textContent?.trim() || document.title,
    html: clean.body.innerHTML,
    css,
    links,
    theme: document.documentElement.className,
    bodyClass: document.body.className,
    bodyStyle: local(document.body.style.cssText),
  }
}
