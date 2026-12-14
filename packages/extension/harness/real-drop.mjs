import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, openSync, rmSync, writeFileSync } from "node:fs"
import { createServer, request as forward } from "node:http"
import { connect } from "node:net"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { chromiumBrowser, firefoxBrowser } from "./real-browsers.mjs"
import { report, results, step } from "./util.mjs"

const [browserName = "chromium", ...rest] = process.argv.slice(2)
const proxied = rest.includes("--proxy")
const firefoxBinary = rest.find((arg) => !arg.startsWith("--")) ?? process.env.DROP_E2E_FIREFOX
const BASE = Number(process.env.DROP_REAL_PORT ?? 31860)
const DROP_PORT = BASE
const FRONT_PORT = BASE + 1
const SITE_PORT = BASE + 2
const DROP = `http://localhost:${FRONT_PORT}`
const NOTES_SITE = `http://notes.localhost:${SITE_PORT}`
const REVIEW_SITE = `http://acme.localhost:${SITE_PORT}`
const BLOCK = { left: 120, top: 160, width: 240, height: 120 }
const ROOT = fileURLToPath(new URL("../../..", import.meta.url))
const PROXY_COOKIE = "_example_proxy"
const USER = { email: "tester@example.com", password: `pw-${randomBytes(9).toString("hex")}`, name: "Ada Example" }

const PUBLIC_PATHS = [
  "/api/review/",
  "/.well-known/oauth-authorization-server",
  "/api/auth/oauth2/register",
  "/api/auth/oauth2/token",
  "/api/auth/oauth2/revoke",
  "/_vitehub/realtime/presence/",
]

const isPublic = (path) => PUBLIC_PATHS.some((entry) => (entry.endsWith("/") ? path.startsWith(entry) : path === entry))

const out = { browser: browserName, proxy: proxied, publicPaths: proxied ? PUBLIC_PATHS : undefined, checks: {} }
const log = []
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(check, what, ms = 15_000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    const value = await check()
    if (value) return value
    await wait(200)
  }
  throw new Error(`waited for ${what}`)
}

function portFree(port) {
  return new Promise((resolve) => {
    const socket = connect(port, "127.0.0.1")
    socket.once("connect", () => {
      socket.destroy()
      resolve(false)
    })
    socket.once("error", () => resolve(true))
  })
}

async function startDrop() {
  const server = join(ROOT, ".output/server/index.mjs")
  if (!existsSync(server))
    throw new Error("Build Drop first: DROP_HOST=vps VITEHUB_HOST=node pnpm exec nuxt build (in the repository root)")
  for (const port of [DROP_PORT, FRONT_PORT, SITE_PORT])
    if (!(await portFree(port))) throw new Error(`port ${port} is taken; set DROP_REAL_PORT`)
  const data = join(results, `real-drop-${browserName}${proxied ? "-proxy" : ""}`)
  rmSync(data, { recursive: true, force: true })
  mkdirSync(join(data, ".data/database"), { recursive: true })
  const output = openSync(join(data, "drop.log"), "w")
  const child = spawn(process.execPath, [server], {
    cwd: data,
    stdio: ["ignore", output, output],
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NODE_ENV: "production",
      HOST: "127.0.0.1",
      PORT: String(DROP_PORT),
      BETTER_AUTH_SECRET: randomBytes(32).toString("base64"),
      VITEHUB_SECRET: randomBytes(32).toString("base64"),
      GITHUB_CLIENT_ID: "drop-e2e",
      GITHUB_CLIENT_SECRET: "drop-e2e",
      DROP_ADMINS: "admin@example.com",
      DROP_TEST_SIGNIN: "true",
      DROP_DATABASE_URL: `file:${join(data, ".data/database/drop.db")}`,
    },
  })
  writeFileSync(join(data, "drop.pid"), String(child.pid))
  const exited = new Promise((resolve) => child.once("exit", resolve))
  await until(
    () =>
      fetch(`http://127.0.0.1:${DROP_PORT}/api/health`)
        .then((response) => response.ok)
        .catch(() => false),
    "Drop to answer /api/health",
    120_000,
  )
  return {
    data,
    pid: child.pid,
    async stop() {
      child.kill("SIGTERM")
      await Promise.race([exited, wait(10_000)])
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL")
      await until(() => portFree(DROP_PORT), `port ${DROP_PORT} to free`, 10_000)
    },
  }
}

function hasProxyCookie(headers) {
  return (headers.cookie ?? "").split(/;\s*/).includes(`${PROXY_COOKIE}=1`)
}

const fromOutside = (origin) => Boolean(origin) && origin !== DROP
const signedIn = (entry) => entry.cookie && !fromOutside(entry.origin)
const isExtension = (headers) =>
  !/node|undici/i.test(headers["user-agent"] ?? "") && (fromOutside(headers.origin) || !headers.cookie)

const claims = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString())

function startFront() {
  const server = createServer((req, res) => {
    const url = new URL(req.url, DROP)
    const entry = {
      method: req.method,
      path: url.pathname,
      cookie: hasProxyCookie(req.headers),
      origin: req.headers.origin ?? null,
      extension: isExtension(req.headers),
    }
    log.push(entry)
    if (proxied && url.pathname === "/oauth2/start") {
      const rd = url.searchParams.get("rd") ?? "/"
      entry.status = 302
      res.writeHead(302, {
        location: rd.startsWith("/") ? rd : "/",
        "set-cookie": `${PROXY_COOKIE}=1; Path=/; HttpOnly; SameSite=Lax`,
      })
      return res.end()
    }
    if (proxied && !signedIn(entry) && !isPublic(url.pathname)) {
      entry.status = 302
      res.writeHead(302, { location: `/oauth2/start?rd=${encodeURIComponent(req.url)}` })
      return res.end()
    }
    const upstream = forward(
      { host: "127.0.0.1", port: DROP_PORT, method: req.method, path: req.url, headers: req.headers },
      (answer) => {
        entry.status = answer.statusCode
        res.writeHead(answer.statusCode, answer.rawHeaders)
        if (url.pathname === "/api/auth/oauth2/token") {
          const chunks = []
          answer.on("data", (chunk) => chunks.push(chunk))
          answer.on("end", () => {
            try {
              const body = JSON.parse(Buffer.concat(chunks).toString())
              entry.fields = Object.keys(body).sort()
              entry.scope = body.scope
              entry.jwt = typeof body.access_token === "string" && body.access_token.split(".").length === 3
              if (body.id_token) entry.idClaims = Object.keys(claims(body.id_token)).sort()
              if (entry.jwt) entry.accessClaims = Object.keys(claims(body.access_token)).sort()
            } catch {}
          })
        }
        answer.pipe(res)
      },
    )
    upstream.on("error", () => {
      entry.status = 502
      res.writeHead(502)
      res.end()
    })
    req.pipe(upstream)
  })
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url, DROP)
    const entry = {
      method: "UPGRADE",
      path: url.pathname,
      cookie: hasProxyCookie(req.headers),
      origin: req.headers.origin ?? null,
      extension: isExtension(req.headers),
    }
    log.push(entry)
    if (proxied && !signedIn(entry) && !isPublic(url.pathname)) {
      entry.status = 302
      return socket.end(`HTTP/1.1 302 Found\r\nLocation: /oauth2/start\r\nContent-Length: 0\r\n\r\n`)
    }
    const upstream = connect(DROP_PORT, "127.0.0.1", () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`]
      for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`)
      upstream.write(`${lines.join("\r\n")}\r\n\r\n`)
      if (head.length) upstream.write(head)
      upstream.once("data", (chunk) => {
        entry.status = Number(chunk.toString("latin1").split(" ")[1])
      })
      upstream.pipe(socket).pipe(upstream)
    })
    const end = () => {
      socket.destroy()
      upstream.destroy()
    }
    upstream.on("error", end)
    socket.on("error", end)
  })
  return listen(server, FRONT_PORT)
}

const sitePage = (origin) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${new URL(origin).hostname}</title></head>` +
  `<body style="margin:0;background:#fff;font:16px sans-serif">` +
  `<h1 style="margin:0;padding:24px 40px">${new URL(origin).hostname}</h1>` +
  `<div id="block" style="position:absolute;left:${BLOCK.left}px;top:${BLOCK.top}px;width:${BLOCK.width}px;height:${BLOCK.height}px;background:#e00000"></div>` +
  `</body></html>`

function startSites() {
  const server = createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    res.end(sitePage(`http://${req.headers.host}`))
  })
  return listen(server, SITE_PORT)
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "127.0.0.1", () => resolve(server))
  })
}

async function dropApi(browser, tab, path, init) {
  const answer = await browser.run(
    tab,
    async ([url, options]) => {
      const response = await fetch(url, options)
      return { status: response.status, body: await response.text() }
    },
    [path, init ?? {}],
  )
  let body
  try {
    body = JSON.parse(answer.body)
  } catch {
    body = answer.body
  }
  return { status: answer.status, body }
}

const drop = await startDrop()
out.dropPid = drop.pid
const servers = []
const browser = await (async () => {
  servers.push(await startFront(), await startSites())
  return browserName === "firefox"
    ? firefoxBrowser({ binary: firefoxBinary, localDomains: ["notes.localhost", "acme.localhost"] })
    : chromiumBrowser()
})().catch(async (error) => {
  for (const server of servers) server.close()
  await drop.stop()
  throw error
})

const seen = (method, path, from = 0) => log.slice(from).filter((e) => e.method === method && e.path === path)
const answered = (method, path, status, from = 0) =>
  until(() => seen(method, path, from).find((e) => e.status === status), `${method} ${path} → ${status}`)

async function compose(tab, words) {
  await browser.pill(tab, "[data-action=comments]", { click: true })
  await until(() => browser.pillState(tab, (root) => !root.querySelector(".draw")?.hidden), "the drawing layer")
  await browser.clickAt(tab, BLOCK.left + BLOCK.width / 2, BLOCK.top + BLOCK.height / 2)
  await until(() => browser.pillState(tab, (root) => !root.querySelector(".pop")?.hidden), "the comment box")
  await browser.pill(tab, ".pop textarea", { type: words })
  const target = await browser.pillState(tab, (root) => root.querySelector(".pop .target")?.textContent ?? "")
  await browser.pill(tab, ".pop [type=submit]", { click: true })
  return target
}

async function showPill(tab) {
  await browser.press(tab)
  await until(
    () =>
      browser.pillState(
        tab,
        (root) =>
          (root
            .querySelector(".pill-actions")
            ?.shadowRoot?.querySelector("[data-action=comments]")
            ?.getBoundingClientRect().width ?? 0) > 0,
      ),
    "the pill",
  )
}

async function threadsOf(tab, id) {
  const { status, body } = await dropApi(browser, tab, `/api/drops/${id}/comments`)
  if (status !== 200) throw new Error(`comments of ${id}: ${status}`)
  return Array.isArray(body) ? body : (body.threads ?? body.comments ?? [])
}

let dropTab
let tokens
try {
  out.version = browser.version

  out.checks.signUp = await step(
    proxied ? "the browser signs in to the proxy, then signs a user up on Drop" : "the browser signs a user up on Drop",
    async () => {
      dropTab = await browser.open(`${DROP}/`)
      const { status } = await dropApi(browser, dropTab, "/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(USER),
      })
      if (status !== 200) throw new Error(`sign-up answered ${status}`)
      const me = await dropApi(browser, dropTab, "/api/auth/get-session")
      if (me.body?.user?.email !== USER.email) throw new Error(`session: ${JSON.stringify(me.body).slice(0, 200)}`)
      return { email: USER.email, proxyCookie: proxied ? log.some((e) => e.path === "/oauth2/start") : undefined }
    },
    60_000,
  )

  out.checks.hello = await step("the extension reads hello and keeps this Drop", async () => {
    const state = await browser.background("deployment.set", { drop: DROP })
    if (state.drop !== DROP || !state.dropName) throw new Error(JSON.stringify(state))
    await answered("GET", "/api/review/notes/hello", 200)
    return { drop: state.drop, name: state.dropName }
  })

  out.checks.link = await step(
    "the extension links through real OAuth (discovery, DCR, PKCE, consent, token)",
    async () => {
      const from = log.length
      await browser.startLink()
      const consent = await browser.consent(`${DROP}/oauth`)
      const linked = await until(() => browser.linkResult(), "the link to finish", 60_000)
      if (!linked.ok || !linked.value.ok)
        throw new Error(`not linked: ${linked.error ?? `${linked.value?.problem} ${linked.value?.detail}`}`)
      const account = linked.value.state.account
      if (account?.email !== USER.email)
        throw new Error(
          `account ${JSON.stringify(account)}; token answers ${JSON.stringify(seen("POST", "/api/auth/oauth2/token", from).map(({ fields, scope, jwt, idClaims, accessClaims }) => ({ fields, scope, jwt, idClaims, accessClaims })))}`,
        )
      const register = seen("POST", "/api/auth/oauth2/register", from)
      const token = seen("POST", "/api/auth/oauth2/token", from)
      return {
        account,
        consent,
        tokenAnswer: token.map(({ fields, scope, jwt, idClaims, accessClaims }) => ({
          fields,
          scope,
          jwt,
          idClaims,
          accessClaims,
        })),
        register: register.map((e) => e.status),
        token: token.map((e) => e.status),
        authorize: seen("GET", "/api/auth/oauth2/authorize", from).map((e) => e.status),
      }
    },
    120_000,
  )

  out.checks.index = await step("index answers for the linked account", async () => {
    const hit = await answered("GET", "/api/review/notes/index", 200)
    return { status: hit.status }
  })

  const notesTab = await browser.open(`${NOTES_SITE}/pricing`)
  out.checks.notesComment = await step(
    "a comment with a screenshot on a site without a review goes to My notes (session create)",
    async () => {
      const from = log.length
      await showPill(notesTab)
      const target = await compose(notesTab, "Note with a screenshot")
      const session = await answered("POST", "/api/review/notes/session", 200, from)
      const posted = await answered("POST", "/api/review/comments", 200, from)
      return { target, session: session.status, comment: posted.status }
    },
    45_000,
  )

  out.checks.notesFolder = await step(
    "Drop's API shows the note, with its screenshot, in the Browser notes folder",
    async () => {
      const folders = await dropApi(browser, dropTab, "/api/drops?folders")
      const list = Array.isArray(folders.body) ? folders.body : (folders.body.folders ?? folders.body.drops ?? [])
      const folder = list.find((item) => item.title === "Browser notes")
      if (!folder) throw new Error(`no Browser notes folder in ${JSON.stringify(folders.body).slice(0, 300)}`)
      const inside = await dropApi(browser, dropTab, `/api/drops?folder=${encodeURIComponent(folder.id)}`)
      const items = Array.isArray(inside.body) ? inside.body : (inside.body.drops ?? inside.body.items ?? [])
      const notes = items.find((item) => item.role === "notes" && item.title === new URL(NOTES_SITE).host)
      if (!notes) throw new Error(`no notes drop for ${NOTES_SITE} in ${JSON.stringify(inside.body).slice(0, 400)}`)
      out.notesDrop = notes.id
      const review = await dropApi(browser, dropTab, `/api/drops/${notes.id}/review`)
      const threads = Array.isArray(review.body) ? review.body : []
      const thread = threads.find((item) => item.body === "Note with a screenshot")
      if (!thread) throw new Error(`review ${review.status}: ${JSON.stringify(review.body).slice(0, 300)}`)
      if (!thread.screenshot?.url)
        throw new Error(`no screenshot on ${JSON.stringify({ ...thread, body: undefined }).slice(0, 600)}`)
      const image = await browser.run(
        dropTab,
        async (url) => {
          const response = await fetch(url)
          const blob = await response.blob()
          const bitmap = await createImageBitmap(blob).catch(() => null)
          return {
            status: response.status,
            type: blob.type,
            size: blob.size,
            width: bitmap?.width,
            height: bitmap?.height,
          }
        },
        thread.screenshot.url,
      )
      if (image.status !== 200 || !image.width) throw new Error(`the screenshot doesn't load: ${JSON.stringify(image)}`)
      out.notesDrop = notes.id
      return { folder: folder.id, notes: notes.id, title: notes.title, threads: threads.length, screenshot: image }
    },
    30_000,
  )

  out.checks.reviewWins = await step(
    "a site review covering a fixture origin takes precedence over notes",
    async () => {
      const made = await dropApi(browser, dropTab, "/api/sites", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: REVIEW_SITE, title: "Acme launch" }),
      })
      if (made.status !== 200 && made.status !== 201)
        throw new Error(`site review: ${made.status} ${JSON.stringify(made.body)}`)
      const review = made.body
      const from = log.length
      const tab = await browser.open(`${REVIEW_SITE}/pricing`)
      await showPill(tab)
      const targets = await answered("POST", "/api/review/notes/targets", 200, from)
      const target = await compose(tab, "Review comment")
      await answered("POST", "/api/review/comments", 200, from)
      const threads = await threadsOf(dropTab, review.id)
      if (!threads.some((item) => item.body === "Review comment"))
        throw new Error(`not in the review: ${JSON.stringify(threads).slice(0, 300)}`)
      const notes = await threadsOf(dropTab, out.notesDrop)
      if (notes.some((item) => item.body === "Review comment")) throw new Error("the comment went to the notes")
      if (!target.includes("Acme launch")) throw new Error(`the composer named ${JSON.stringify(target)}`)
      return { review: review.id, target, targets: targets.status }
    },
    60_000,
  )

  out.checks.presence = await step(
    "the review's presence ticket and socket go through",
    async () => {
      const ticket = await answered("POST", "/api/review/presence", 200)
      const socket = await until(
        () => log.find((e) => e.method === "UPGRADE" && e.path.startsWith("/_vitehub/realtime/presence/") && e.status),
        "the presence socket",
      )
      if (socket.status !== 101) throw new Error(`socket answered ${socket.status}`)
      return { ticket: ticket.status, socket: socket.status }
    },
    20_000,
  )

  out.checks.unlink = await step(
    "unlink revokes: the old tokens get 401 from the notes routes, and refresh fails",
    async () => {
      tokens = await browser.tokens()
      if (!tokens.access || !tokens.refresh) throw new Error("no tokens to check")
      const before = await fetch(`${DROP}/api/review/notes/index`, {
        headers: { authorization: `Bearer ${tokens.access}` },
      })
      if (before.status !== 200) throw new Error(`before unlink index answered ${before.status}`)
      const state = await browser.background("link.remove")
      if (state.account) throw new Error("still linked")
      await answered("POST", "/api/auth/oauth2/revoke", 200)
      const index = await fetch(`${DROP}/api/review/notes/index`, {
        headers: { authorization: `Bearer ${tokens.access}` },
      })
      const targets = await fetch(`${DROP}/api/review/notes/targets`, {
        method: "POST",
        headers: { authorization: `Bearer ${tokens.access}`, "content-type": "application/json" },
        body: JSON.stringify({ origin: NOTES_SITE }),
      })
      const refreshed = await fetch(`${DROP}/api/auth/oauth2/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", origin: DROP },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: tokens.clientId,
          refresh_token: tokens.refresh,
          resource: `${DROP}/api/review/notes`,
        }),
      })
      const statuses = { index: index.status, targets: targets.status, refresh: refreshed.status }
      if (index.status !== 401 || targets.status !== 401 || refreshed.ok) throw new Error(JSON.stringify(statuses))
      return statuses
    },
    30_000,
  )

  out.checks.noRedirects = await step(
    proxied
      ? "every call the extension makes without the proxy's cookie gets a 2xx/101/304, none a 302"
      : "every extension call gets a 2xx/101/304, and no Drop call answers a redirect",
    async () => {
      const extension = log.filter((e) => e.extension && !["/", "/oauth2/start"].includes(e.path))
      const redirected = log.filter(
        (e) =>
          e.status === 302 &&
          !["/", "/oauth2/start"].includes(e.path) &&
          !e.path.startsWith("/api/auth/oauth2/authorize"),
      )
      const bad = [
        ...(proxied ? [] : redirected),
        ...extension.filter((e) => !(e.status >= 200 && e.status < 300) && e.status !== 101 && e.status !== 304),
      ]
      if (bad.length) throw new Error(`not answered: ${JSON.stringify(bad)}`)
      const calls = [
        ...new Set(extension.map((e) => `${e.method} ${e.path.replace(/[A-Za-z0-9_-]{20,}/g, ":id")} ${e.status}`)),
      ].sort()
      return { calls }
    },
  )
} finally {
  out.log = log
    .filter((e) => !e.path.startsWith("/_drop-ui/"))
    .map((e) => `${e.cookie ? "C" : "-"} ${e.status ?? "…"} ${e.method} ${e.path} ${e.origin ?? ""}`)
  await browser.close().catch(() => undefined)
  for (const server of servers) server.close()
  await drop.stop()
  out.portFree = await portFree(DROP_PORT)
  const failed = Object.values(out.checks).some((check) => !check.ok)
  if (!failed && !process.env.DROP_REAL_KEEP) rmSync(drop.data, { recursive: true, force: true })
}

report(out, `real-drop-${browserName}${proxied ? "-proxy" : ""}`)
