import { readFileSync } from "node:fs"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { extname } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

export const PAGES = [
  "/",
  "/fonts",
  "/css",
  "/images",
  "/svg",
  "/canvas",
  "/shadow",
  "/state",
  "/forms",
  "/layout",
  "/shell",
  "/dialog",
  "/popover",
  "/motion",
  "/reveal",
  "/scenes",
  "/responsive",
  "/secrets",
]

const here = (path) => fileURLToPath(new URL(path, import.meta.url))
const require = createRequire(import.meta.url)
const FONTS = {
  "/fonts/display.woff2": require.resolve("@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2"),
  "/fonts/display.woff": require.resolve("@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff"),
  "/fonts/icons.woff2": require.resolve("katex/dist/fonts/KaTeX_AMS-Regular.woff2"),
  "/cors/mono.woff2": require.resolve("@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2"),
}
const GEIST = require.resolve("@fontsource-variable/geist/index.css").replace(/index\.css$/, "")
const TYPES = {
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".webm": "video/webm",
}
const BASE = `<meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>
*{box-sizing:border-box}body{margin:16px;font:14px/20px "Liberation Sans",Arial,sans-serif;background:#fff;color:#111}
main{display:flex;flex-wrap:wrap;gap:12px;width:1300px}h1{width:100%;margin:0;font-size:20px;line-height:28px}
.case{position:relative;width:316px;height:150px;overflow:hidden;border:1px solid #bbb;padding:28px 10px 8px}
.case>h2{position:absolute;top:4px;left:10px;margin:0;font:bold 11px/16px "Liberation Sans",Arial,sans-serif;color:#555}</style>`

const picture = (width, height, a, b) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 300 200"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><path fill="url(#g)" d="M0 0h300v200H0z"/><circle cx="220" cy="60" r="34" fill="#fde047"/><path d="M0 200L90 80l60 80 40-50 110 90z" fill="#14532d"/><path d="M10 10h40v8H10zM10 24h70v4H10z" fill="#fff"/></svg>`,
  )

async function images() {
  const photo = sharp(picture(600, 400, "#38bdf8", "#c084fc"))
  return {
    "/img/photo.png": await photo.clone().png({ palette: true }).toBuffer(),
    "/img/photo.webp": await photo.clone().webp().toBuffer(),
    "/img/photo.avif": await photo.clone().avif().toBuffer(),
    "/img/small.png": await sharp(picture(150, 100, "#dc2626", "#111111"))
      .png({ palette: true })
      .toBuffer(),
    "/img/wrong.png": await sharp(picture(150, 100, "#dc2626", "#dc2626"))
      .negate({ alpha: false })
      .png()
      .toBuffer(),
    "/img/large.png": await sharp(picture(1800, 1200, "#fb7185", "#312e81"))
      .png({ palette: true })
      .toBuffer(),
  }
}

const listen = (server) =>
  new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`:${server.address().port}`)))

function send(res, path, read) {
  try {
    const body = read()
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(body)
  } catch {
    res.writeHead(404).end()
  }
}

export async function startSite() {
  const raster = await images()
  const secrets = new Set(["S3CRET-session"])
  const site = { hits: [], visibility: [], secrets }

  function file(path) {
    if (raster[path]) return raster[path]
    if (FONTS[path]) return readFileSync(FONTS[path])
    if (path.startsWith("/fonts/geist/")) return readFileSync(GEIST + path.slice("/fonts/geist/".length))
    return readFileSync(here(`assets${path}`))
  }

  const cdn = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://cdn").pathname)
    site.hits.push(`cdn ${path}`)
    if (path === "/open.css" || path.startsWith("/cors/")) res.setHeader("access-control-allow-origin", "*")
    send(res, path, () =>
      path.endsWith(".css")
        ? readFileSync(here(`cdn${path}`))
        : file(
            FONTS[path]
              ? path
              : path.replace(/^\/(cors|closed)\/(?=.*\.svg$)/, "/icons/").replace(/^\/closed\//, "/img/"),
          ),
    )
  })
  site.cdn = `http://127.0.0.1${await listen(cdn)}`

  const app = createServer((req, res) => {
    const { pathname, search } = new URL(req.url, "http://app")
    if (pathname === "/login") {
      res.writeHead(200, {
        "content-type": "text/html",
        "set-cookie": "app-session=S3CRET-session; Path=/; HttpOnly; SameSite=Lax",
      })
      return res.end("<title>Signed in</title>")
    }
    if (pathname === "/favicon.ico") return res.writeHead(204).end()
    site.hits.push(`app ${pathname}`)
    if (!req.headers.cookie?.includes("app-session=S3CRET-session")) return res.writeHead(401).end()
    if (pathname === "/visibility") {
      site.visibility.push(search.slice(1))
      return res.writeHead(204).end()
    }
    const path = decodeURIComponent(pathname)
    if (extname(path)) return send(res, path, () => file(path))
    res.setHeader("content-type", "text/html")
    res.end(
      readFileSync(here(`pages${path === "/" ? "/index" : path}.html`), "utf8")
        .replaceAll("{{base}}", BASE)
        .replaceAll("{{cdn}}", site.cdn)
        .replaceAll("{{links}}", PAGES.map((page) => `<a href="${page}">${page}</a> `).join(""))
        .replace(/\{\{secret:([\w-]+)\}\}/g, (_, name) => {
          secrets.add(`S3CRET-${name}`)
          return `S3CRET-${name}`
        }),
    )
  })
  site.app = `http://localhost${await listen(app)}`
  site.close = () => {
    for (const server of [app, cdn]) {
      server.close()
      server.closeAllConnections()
    }
  }
  return site
}
