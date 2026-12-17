import { decodeHTMLAttribute } from "entities"
import { lookup } from "mrmime"
import { prependToHead } from "./html-head.ts"

type ProjectFiles = Record<string, string>

function resolvePath(from: string, ref: string): string | null {
  if (!ref || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref)) return null
  const clean = ref.split("#")[0]!.split("?")[0]!
  if (!clean) return null
  const parts = clean.startsWith("/") ? [] : from.split("/").slice(0, -1)
  for (const part of clean.replace(/^\//, "").split("/")) {
    if (part === "..") parts.pop()
    else if (part && part !== ".") parts.push(part)
  }
  return parts.join("/")
}

export function pageAt(pages: string[], path: string): string | null {
  const clean = path.replace(/^\/+/, "")
  const candidates = [clean, `${clean.replace(/\/$/, "")}/index.html`.replace(/^\//, ""), `${clean}.html`]
  return candidates.find((candidate) => candidate && pages.includes(candidate)) ?? null
}

export const pageUrl = (page: string): string =>
  encodeURI(`/${page.replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "")}`)

export function appStaticPageFor(pages: string[], location: string): string | null {
  let path = location.replace(/[?#].*$/s, "")
  try {
    path = decodeURIComponent(path)
  } catch {}
  return pageAt(pages, path)
}

export function appPageFor(pages: string[], location: string): string {
  return (
    appStaticPageFor(pages, location) ?? ["404.html", "200.html"].find((page) => pages.includes(page)) ?? "index.html"
  )
}

export const MAX_LISTED_PAGES = 100

export function appPageLinks(dropUrl: string, paths: string[]): { page: string; url: string }[] {
  return paths
    .filter((path) => path.endsWith(".html") && path !== "404.html" && path !== "200.html")
    .sort((a, b) => (a === "index.html" ? -1 : b === "index.html" ? 1 : a.localeCompare(b)))
    .map((page) => {
      const url = new URL(dropUrl)
      if (page !== "index.html") url.searchParams.set("path", decodeURI(pageUrl(page)))
      return { page, url: url.href }
    })
}

export function appLocation(path: string | null | undefined, hash = ""): string | null {
  if (!path) return null
  const base = "https://app.invalid"
  let url: URL
  try {
    url = new URL(path.startsWith("/") ? path : `/${path}`, base)
  } catch {
    return null
  }
  if (url.origin !== base) return null
  return `${url.pathname}${url.search}${url.hash || (hash.length > 1 ? hash : "")}`
}

export const contentTypeOf = (path: string): string => lookup(path) ?? "text/plain"

export const isTextFile = (path: string): boolean =>
  /^(text\/|application\/(javascript|json|xml|manifest\+json)|image\/svg\+xml)/.test(contentTypeOf(path))

const dataUrl = (path: string, content: string) =>
  `data:${contentTypeOf(path)};charset=utf-8,${encodeURIComponent(content)}`
const safeScript = (code: string) => code.replace(/<\/script/gi, "<\\/script")

function inlineCss(files: ProjectFiles, path: string, css: string): string {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, _quote, ref: string) => {
    const target = resolvePath(path, ref)
    return target && files[target] !== undefined ? `url("${dataUrl(target, files[target])}")` : match
  })
}

const MODULE_SPECIFIER = /(?<![\w$.-])(from\s*|import\s*\(\s*|import\s*)(['"`])([^'"`\n]+)\2/g
const isPath = (specifier: string) => /^(?:\.{1,2}\/|\/)/.test(specifier)

const FILE_SCHEME = "drop-file://"
const fileUrl = (path: string) => `${FILE_SCHEME}/${encodeURI(path).replace(/'/g, "%27")}`
// On the app's origin a file reads its own address there, as it did before it was bundled, so an image or a worker it
// names with `new URL(…, import.meta.url)` still loads. `import.meta.resolve` looks the address up as a bundled file
// first and leaves a package name to the app's import map. A sandboxed document has no origin to load from.
const APP_ORIGIN = `(self.origin==="null"?"":location.origin)`
const IMPORT_MAP = /<script\b[^>]*\btype=["']?importmap["']?[^>]*>([\s\S]*?)<\/script>/i

const cssModule = (files: ProjectFiles, path: string) =>
  `data:text/css;charset=utf-8,${encodeURIComponent(`${inlineCss(files, path, files[path]!)}\n/*${path}`)}`

function bundleModule(files: ProjectFiles, path: string, map: Record<string, string>): string {
  const name = fileUrl(path)
  if (name in map) return name
  map[name] = ""
  map[name] = path.endsWith(".json")
    ? dataUrl(path, files[path]!)
    : `data:text/javascript;charset=utf-8,${encodeURIComponent(rewriteImports(files, path, map))}`
  return name
}

function rewriteImports(files: ProjectFiles, path: string, map: Record<string, string>): string {
  const local = (specifier: string) =>
    isPath(specifier) && !specifier.includes("${") ? resolvePath(path, specifier) : null
  const code = files[path] ?? ""
  for (const [, , ref] of code.matchAll(/(['"`])([^'"`\n:]*\.css)\1/g)) {
    const target = [local(ref!), resolvePath("", `/${ref}`)].find(
      (candidate) => candidate && files[candidate] !== undefined,
    )
    if (target) map[fileUrl(target)] ??= cssModule(files, target)
  }
  return code
    .replace(MODULE_SPECIFIER, (match, lead: string, quote: string, specifier: string) => {
      const target = local(specifier)
      return target && files[target] !== undefined
        ? `${lead}${quote}${bundleModule(files, target, map)}${quote}`
        : match
    })
    .replace(/(?<![\w$.])import\.meta\.(url|resolve)\b/g, (_match, member: string) => {
      const name = JSON.stringify(fileUrl(path))
      return member === "url"
        ? `(${APP_ORIGIN}+${JSON.stringify(fileUrl(path).slice(FILE_SCHEME.length))})`
        : `((s,o=${APP_ORIGIN},p=o&&s.startsWith(o+"/")?s.slice(o.length):s,n=/^\\.{0,2}\\//.test(p)?new URL(p,${name}).href:s,r=import.meta.resolve(n))=>o&&n!==s&&r===n?o+n.slice(${FILE_SCHEME.length}):r)`
    })
}

function pageRuntime(files: ProjectFiles, page: string): string {
  const assets = Object.fromEntries(Object.entries(files).filter(([path]) => !path.endsWith(".html")))
  return `<script>(() => {
  const resolvePath = ${resolvePath.toString()};
  const pageAt = ${pageAt.toString()};
  const files = ${safeScript(JSON.stringify(assets))};
  const pages = ${safeScript(JSON.stringify(Object.keys(files).filter((path) => path.endsWith(".html"))))};
  const page = ${JSON.stringify(page)};
  const opaque = self.origin === "null";
  const post = (message) => parent.postMessage(Object.assign({ __drop: true }, message), "*");
  const types = { css: "text/css", js: "text/javascript", json: "application/json", svg: "image/svg+xml", md: "text/markdown" };
  const native = window.fetch.bind(window);
  window.fetch = (input, init) => {
    let url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!opaque && url.startsWith(location.origin + "/")) url = url.slice(location.origin.length);
    const path = resolvePath(page, url);
    if (path !== null && path in files) {
      return Promise.resolve(new Response(files[path], { status: 200, headers: { "content-type": types[path.split(".").pop()] || "text/plain" } }));
    }
    return native(input, init);
  };
  if (!opaque) {
    const report = () => post({ type: "location", path: location.pathname + location.search + location.hash });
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
    // Apps that frame their own pages load the frame host again, one level down. Pass its request up to Drop
    // and the document back down, as many levels as the app nests. A page Drop lacks the HTML of is read here,
    // on the app's origin, as the frame host does.
    const waiting = new Map();
    addEventListener("message", (event) => {
      const message = event.data;
      if (!message || message.__drop !== true) return;
      if (event.source === parent && message.type === "read" && typeof message.page === "string") {
        const read = message.page;
        native("/" + read.split("/").map(encodeURIComponent).join("/"), { cache: "no-store", headers: { "x-drop-read": "page" } })
          .then((response) => (response.ok ? response.text() : undefined))
          .catch(() => undefined)
          .then((html) => post({ type: "page", page: read, html }));
      }
      else if (event.source === parent && message.type === "document" && waiting.has(message.id)) {
        const [frame, id] = waiting.get(message.id);
        waiting.delete(message.id);
        frame.postMessage({ __drop: true, type: "document", id, html: message.html }, location.origin);
      }
      else if (event.source !== parent && event.origin === location.origin && message.type === "runtime-error") post(message);
      else if (event.source !== parent && event.origin === location.origin && (message.type === "host" || message.type === "frame-request")) {
        const id = Math.random().toString(36).slice(2);
        waiting.set(id, [event.source, message.id]);
        post({ type: "frame-request", id, path: message.path });
      }
    });
    return;
  }
  document.addEventListener("click", (event) => {
    const link = event.target.closest && event.target.closest("a[href]");
    if (!link || link.target === "_blank") return;
    const path = resolvePath(page, link.getAttribute("href"));
    const target = path === null ? null : pageAt(pages, path);
    if (target !== null) {
      event.preventDefault();
      post({ type: "navigate", path: target });
    }
  }, true);
})();</script>`
}

export function buildProjectDocument(files: ProjectFiles, page: string): string {
  const modules: Record<string, string> = {}
  const source = files[page]
  if (source === undefined) {
    return `<!doctype html><html><head></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;font-family:var(--font-sans);color:var(--muted-foreground)">${page} isn't in this project.</body></html>`
  }
  const html = source
    .replace(/<link\b[^>]*\brel=["']?stylesheet["']?[^>]*>/gi, (tag) => {
      const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1]
      const target = href ? resolvePath(page, href) : null
      return target && files[target] !== undefined
        ? `<style data-file="${target}">${inlineCss(files, target, files[target])}</style>`
        : tag
    })
    .replace(
      /<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)><\/script>/gi,
      (tag, before: string, src: string, after: string) => {
        const target = resolvePath(page, src)
        if (!target || files[target] === undefined) return tag
        const isModule = /type=["']?module/i.test(before + after)
        if (!isModule) return `<script data-file="${target}">${safeScript(files[target])}</script>`
        return `<script type="module" data-file="${target}">import"${bundleModule(files, target, modules)}"</script>`
      },
    )
    .replace(
      /(<(?:img|source|image|use)\b[^>]*?\s(?:src|href)=)(["'])([^"']+)\2/gi,
      (match, lead: string, quote: string, ref: string) => {
        const target = resolvePath(page, ref)
        return target && files[target] !== undefined
          ? `${lead}${quote}${dataUrl(target, files[target])}${quote}`
          : match
      },
    )
  if (!Object.keys(modules).length) return prependToHead(html, pageRuntime(files, page))
  // Firefox reads only the first import map of a page, so the app's own map and the bundled files share one.
  let own: { imports?: Record<string, string> } = {}
  const rest = html.replace(IMPORT_MAP, (tag, body: string) => {
    try {
      own = JSON.parse(body)
    } catch {
      return tag
    }
    return ""
  })
  const importMap = JSON.stringify({ ...own, imports: { ...own.imports, ...modules } })
  return prependToHead(rest, `${pageRuntime(files, page)}<script type="importmap">${safeScript(importMap)}</script>`)
}

const PACKAGE = /^(?:@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*(?:\/[\w.~@-]+)*$/i

const LINK_TAGS: [RegExp, string][] = [
  [/<link\b[^>]*\bhref=["']([^"']+)["']/gi, "stylesheet or icon"],
  [/<(?:img|source|image|use|video|audio|iframe)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi, "image or media"],
]

const SCRIPT_OR_COMMENT =
  /<!--[\s\S]*?-->|<script(?=[\t\n\f\r />])((?:"[^"]*"|'[^']*'|[^'">])*)>([\s\S]*?)<\/script[\t\n\f\r ]*>/gi
const SCRIPT_TYPES =
  /^(?:|module|importmap|speculationrules|application\/(?:x-)?(?:java|ecma)script|text\/(?:(?:x-)?(?:java|ecma)script|javascript1\.[0-5]|jscript|livescript))$/i

function scriptAttributes(attributes: string) {
  const values = new Map<string, string>()
  for (const [, name, double, single, bare] of attributes.matchAll(
    /([^\t\n\f\r /=>]+)(?:[\t\n\f\r ]*=[\t\n\f\r ]*(?:"([^"]*)"|'([^']*)'|([^\t\n\f\r >]+)))?/g,
  )) {
    const key = name!.toLowerCase()
    if (!values.has(key)) values.set(key, decodeHTMLAttribute(double ?? single ?? bare ?? ""))
  }
  return values
}

export function appLinkIssues(sent: ProjectFiles, paths: string[]): string[] {
  const all = new Set(paths)
  const pages = paths.filter((path) => path.endsWith(".html"))
  const importMap = Object.entries(sent).some(
    ([path, text]) =>
      /\.html?$/i.test(path) &&
      [...text.matchAll(SCRIPT_OR_COMMENT)].some(
        ([, attrs]) => attrs !== undefined && scriptAttributes(attrs).get("type")?.toLowerCase() === "importmap",
      ),
  )
  const issues = new Set<string>()
  const check = (from: string, ref: string, what: string, page = false) => {
    if (/[`$]|\{\{/.test(ref)) return
    const target = resolvePath(from, ref.trim())
    if (target === null || (target === "" && !page)) return
    if (all.has(target) || (page && pageAt(pages, `/${target}`) !== null)) return
    issues.add(
      `${from} ${page ? "links to" : `loads ${what}`} "${ref}", but ${target || "index.html"} isn't in the app.`,
    )
  }
  for (const [path, text] of Object.entries(sent)) {
    if (path.endsWith(".html") || path.endsWith(".htm")) {
      const html = text.replace(SCRIPT_OR_COMMENT, (_tag, attrs: string | undefined, body: string) => {
        if (attrs === undefined) return ""
        const attributes = scriptAttributes(attrs)
        const type = attributes.get("type") ?? ""
        const ess = type.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "")
        if (!SCRIPT_TYPES.test(ess)) return ""
        const src = attributes.get("src")
        if (src) check(path, src, "script")
        else if (src === undefined && !/^(?:importmap|speculationrules)$/i.test(ess)) scanScript(path, body)
        return ""
      })
      for (const [pattern, what] of LINK_TAGS) for (const match of html.matchAll(pattern)) check(path, match[1]!, what)
      for (const match of html.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi)) check(path, match[1]!, "", true)
    } else if (path.endsWith(".css")) {
      for (const match of text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g))
        if (!match[2]!.startsWith("data:")) check(path, match[2]!, "a file")
    } else if (/\.m?js$/.test(path)) scanScript(path, text)
  }
  function scanScript(path: string, code: string) {
    for (const match of code.matchAll(MODULE_SPECIFIER)) {
      const specifier = match[3]!
      if (isPath(specifier)) check(path, specifier, "a module")
      else if (!importMap && PACKAGE.test(specifier))
        issues.add(
          `${path} imports "${specifier}", a bare module name that browsers can't load. Import it from a CDN URL (https://esm.sh/${specifier}) or add an import map.`,
        )
    }
    for (const match of code.matchAll(/\bfetch\(\s*(['"])([^'"]+)\1/g)) check(path, match[2]!, "data from")
  }
  return [...issues].slice(0, 20)
}
