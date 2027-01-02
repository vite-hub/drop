import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { join, relative } from "node:path"
import { createServer } from "node:http"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"
import { packTar } from "modern-tar"
import { chromium, firefox, webkit } from "playwright"

// DROP_URL=http://localhost:48731 node test/e2e/server-apps.mjs checks that an app with a built Node server runs in the
// reader's browser: in the viewer and in its own tab, in Chromium, Firefox and WebKit. Run it against a local Drop built
// for VPS (`DROP_HOST=vps nuxt build`), started with `DROP_TEST_SIGNIN=true`, that `DROP_URL` and
// `DROP_CONTENT_ORIGIN=http://*-drop.localhost:48731`, so each server app gets its own origin. Playwright's Firefox
// can't reach into a frame of another site inside an isolated page, so in Firefox the viewer steps check the documents
// the app served there, and the own tab checks the app from inside. Nor can it click into that frame, so in Firefox the
// comment step places its comment through Drop's API, and then checks the viewer, the thread and the pages the app
// served as it opens the comment, but not the pin, which the app's page draws.
//
// It publishes a real Nitro build, then a plain Node server as its next version, and a server that crashes at start.
// A last app calls an API through a connection: start Drop with the same `DROP_CONNECTIONS` as this script, by default
// `{"crm":{"type":"http","url":"http://127.0.0.1:<DROP_URL port + 1>/api","headers":{"authorization":"Bearer e2e-connection-secret"}}}`,
// and the script serves that API itself. ENGINES=firefox runs one engine; PLAYWRIGHT_<ENGINE>_PATH picks a browser
// binary. Screenshots go to tmp/server-apps/. Exit 1 when any step failed.
const origin = new URL(process.env.DROP_URL ?? "http://localhost:48731")
const root = fileURLToPath(new URL("../../", import.meta.url))
const shots = join(root, "tmp/server-apps/")
await mkdir(shots, { recursive: true })
const WAIT = 30_000
// Booting Vivari and starting a server in the browser takes several seconds, more on a busy machine.
const BOOT = 120_000
const REDIRECT = "http://localhost/callback"
const connections = JSON.parse(
  process.env.DROP_CONNECTIONS ??
    JSON.stringify({
      crm: {
        type: "http",
        url: `http://127.0.0.1:${Number(origin.port) + 1}/api`,
        headers: { authorization: "Bearer e2e-connection-secret" },
      },
    }),
)
const crm = new URL(connections.crm.url)
const secret = connections.crm.headers.authorization
/** The authorization header of each request that reached the API. */
const reachedApi = []
const crmServer = createServer((request, response) => {
  reachedApi.push(request.headers.authorization)
  response.setHeader("content-type", "application/json")
  response.end(JSON.stringify({ greeting: "hello from the API", path: request.url }))
}).listen(Number(crm.port), crm.hostname)

async function api(context, path, body, method = body ? "POST" : "GET") {
  const response = await context.request.fetch(new URL(path, origin).href, {
    method,
    headers: { origin: origin.origin },
    ...(body ? { data: body } : {}),
    maxRedirects: 0,
  })
  const text = await response.text()
  if (!response.ok()) throw new Error(`${method} ${path} answered ${response.status()}: ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : null
}

const signUp = (context, name) =>
  api(context, "/api/auth/sign-up/email", {
    name,
    email: `server-apps-${crypto.randomUUID()}@example.test`,
    password: "server-apps-password",
  })

/** Writes to Drop's database, as an admin does in the Console. */
function inDatabase(sql, ...values) {
  const database = new DatabaseSync(
    (process.env.DROP_DATABASE_URL ?? "file:.data/database/drop.db").replace(/^file:/, ""),
  )
  database.prepare(sql).run(...values)
  database.close()
}
/** Lets anyone sign up, by writing the row that the Console stores. */
const openSignUps = () =>
  inDatabase(
    "INSERT OR REPLACE INTO verification (id, identifier, value, expires_at) VALUES ('open-sign-ups', 'vitehub-sign-up-mode', 'open', 253402214400000)",
  )

/** An MCP access token for the person signed in to `context`, as an agent gets one: DCR, then a code with PKCE. */
async function mcpToken(context) {
  const client = await api(context, "/api/auth/oauth2/register", {
    client_name: "Server apps e2e",
    redirect_uris: [REDIRECT],
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code"],
    response_types: ["code"],
  })
  const verifier = randomBytes(32).toString("base64url")
  const resource = new URL("/mcp", origin).href
  const query = new URLSearchParams({
    response_type: "code",
    client_id: client.client_id,
    redirect_uri: REDIRECT,
    scope: "openid profile email offline_access",
    state: "e2e",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource,
  })
  const started = await context.request.get(new URL(`/api/auth/oauth2/authorize?${query}`, origin).href, {
    maxRedirects: 0,
  })
  let back = new URL(started.headers().location, origin)
  if (back.pathname === "/oauth")
    back = new URL(
      (await api(context, "/api/auth/oauth2/consent", { accept: true, oauth_query: back.search.slice(1) })).url,
    )
  const token = await context.request.post(new URL("/api/auth/oauth2/token", origin).href, {
    headers: { origin: origin.origin },
    form: {
      grant_type: "authorization_code",
      code: back.searchParams.get("code"),
      redirect_uri: REDIRECT,
      client_id: client.client_id,
      code_verifier: verifier,
      resource,
    },
  })
  return (await token.json()).access_token
}

async function mcp(token, name, args) {
  const meta = {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientInfo": { name: "e2e", version: "1" },
    "io.modelcontextprotocol/clientCapabilities": {},
  }
  const response = await fetch(new URL("/mcp", origin), {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": "tools/call",
      "mcp-name": name,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args, _meta: meta },
    }),
  })
  const { result } = await response.json()
  if (result.isError) throw new Error(`${name}: ${result.content[0].text}`)
  return result.structuredContent
}

/** Publishes `files` as a server app through the agent's upload URL, or as the next version of `previous`. */
async function publishServer(token, files, { server = {}, previous, share } = {}) {
  const encoder = new TextEncoder()
  const archive = gzipSync(
    await packTar(
      Object.entries(files).map(([name, text]) => {
        const body = typeof text === "string" ? encoder.encode(text) : text
        return { header: { name, size: body.length, type: "file" }, body }
      }),
    ),
  )
  const { uploadUrl } = await mcp(token, "publish", {
    archive: { server },
    title: "Server app",
    note: "e2e",
    lifetime: "temporary",
    ...(previous ? { previous } : {}),
    ...(share ? { share } : {}),
  })
  const response = await fetch(uploadUrl, { method: "PUT", body: archive })
  assert.equal(response.status, 200, await response.clone().text())
  return response.json()
}

/** A real Nitro build of a small app: pages, a POST, cookies, and a public file. */
async function nitroBuild() {
  // Inside the repository, so its routes resolve `nitro` from Drop's node_modules.
  const dir = await mkdtemp(join(root, "tmp/nitro-app-"))
  const page = (name, body) =>
    `\`<!doctype html><html><head><meta charset="utf-8"><title>${name}</title></head><body data-app="${name}">${body}</body></html>\``
  const html = (body) => `new Response(${body}, { headers: { "content-type": "text/html" } })`
  const routes = {
    "index.ts": html(
      page("home", '<p>Nitro home</p><a id="link" href="/about" style="position:fixed;left:120px;top:120px">About</a>'),
    ),
    "about.ts": html(
      page(
        "about",
        '<p>About Nitro</p><a id="link" href="/">Home</a><button id="target" type="button" style="position:fixed;left:120px;top:200px;width:240px;height:60px">Comment here</button>',
      ),
    ),
    "echo.post.ts": "new Response(`POST ${await event.req.text()}`)",
    "set-cookie.ts": 'new Response("set", { headers: { "set-cookie": "server=1; Path=/" } })',
    "cookies.ts": 'new Response(event.req.headers.get("cookie") ?? "")',
  }
  await mkdir(join(dir, "routes"))
  await mkdir(join(dir, "public"))
  await writeFile(
    join(dir, "nitro.config.ts"),
    'import { defineConfig } from "nitro"\nexport default defineConfig({ serverDir: "./" })\n',
  )
  await writeFile(join(dir, "public/hello.txt"), "hello from public")
  for (const [name, body] of Object.entries(routes))
    await writeFile(
      join(dir, "routes", name),
      `import { defineHandler } from "nitro/h3"\nexport default defineHandler(async (event) => ${body})\n`,
    )
  execFileSync(join(root, "node_modules/.bin/nitro"), ["build", "--dir", dir], {
    stdio: "ignore",
    env: { ...process.env, NITRO_PRESET: "node-server" },
  })
  const files = {}
  const walk = async (folder) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) await walk(path)
      else files[relative(dir, path)] = await readFile(path)
    }
  }
  await walk(join(dir, ".output"))
  await rm(dir, { recursive: true })
  return files
}

const plainServer = (text) => ({
  "package.json": JSON.stringify({ name: "plain-server", private: true, type: "module" }),
  "server.mjs": `import { createServer } from "node:http"
createServer((request, response) => {
  response.setHeader("content-type", "text/html")
  response.end('<!doctype html><html><head><meta charset="utf-8"><title>home</title></head><body data-app="home"><p>${text}</p><p>' + process.env.DROP_APP_URL + '</p></body></html>')
}).listen(process.env.PORT, () => console.log("listening on " + process.env.PORT))
`,
})
/** A server whose page shows what its `crm` connection answers to the server and to the page. */
const connected = {
  "package.json": JSON.stringify({ name: "connected", private: true, type: "module" }),
  "server.mjs": `import { createServer } from "node:http"
createServer(async (request, response) => {
  const answer = await fetch(process.env.API_URL + "/hello").then(async (answer) => "status " + answer.status + " " + (await answer.text()), (error) => "threw " + error.message)
  response.setHeader("content-type", "text/html")
  response.end('<!doctype html><html><head><meta charset="utf-8"><title>connected</title></head><body data-app="connected"><p>' + answer.replace(/</g, "&lt;") + '</p><p id="page"></p><script>fetch("' + process.env.API_URL + '/hello").then((answer) => answer.text()).then((text) => { document.querySelector("#page").textContent = "page: " + text })</scr' + 'ipt></body></html>')
}).listen(process.env.PORT)
`,
}
const crashing = { "crash.mjs": 'import "node:http"\nthrow new Error("crashed on purpose")\n' }

/** Polls `condition` until it answers or `timeout` passes; a poll that throws counts as "not yet". */
async function until(condition, timeout = WAIT) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const value = await Promise.resolve()
      .then(condition)
      .catch(() => false)
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

const isServerOrigin = (url) => /^http:\/\/server-[a-z2-7]{26}-drop\.localhost:/.test(url)
/** The runner: the page on the app's origin that boots it. */
const runnerOf = (page) =>
  page.frames().find((frame) => isServerOrigin(frame.url()) && !frame.url().includes("/preview/"))
/**
 * The app's page named `name` (with `text` in it), served by its server in the browser. Playwright's Firefox can't
 * reach into a frame of another site, so in Firefox's viewer this answers `true` once the app served that page.
 */
const appPage = (page, name, timeout = BOOT, text = "") =>
  until(async () => {
    const frame = page.frames().find((candidate) => candidate.url().includes("/preview/"))
    if (frame)
      return (
        (await frame.evaluate(
          ([wanted, text]) => document.body?.dataset.app === wanted && document.body.innerText.includes(text),
          [name, text],
        )) && frame
      )
    return page.served?.some((html) => html.includes(`data-app="${name}"`) && html.includes(text))
  }, timeout)
const runnerState = (page) => runnerOf(page)?.evaluate(() => document.querySelector("#status")?.dataset.state)
const hydrated = (page) =>
  page.waitForFunction(() => document.querySelector("#__nuxt")?.__vue_app__?.$nuxt?.isHydrating === false, null, {
    timeout: WAIT,
  })
/** Whether comment `n`'s pin, which Drop's runtime draws at the corner of what it's on, sits on the fixture's button. */
const pinOn = (frame, n) =>
  frame.evaluate((n) => {
    const target = document.querySelector("#target")?.getBoundingClientRect()
    const pins = document.querySelector("drop-comments")?.shadowRoot?.querySelectorAll('[data-slot="comment-mark-pin"]')
    return [...(pins ?? [])].some((pin) => {
      const box = pin.getBoundingClientRect()
      const x = box.left + box.width / 2,
        y = box.top + box.height / 2
      return (
        pin.title.endsWith(`#${n}`) &&
        x >= target.left - 16 &&
        x <= target.right + 16 &&
        y >= target.top - 16 &&
        y <= target.bottom + 16
      )
    })
  }, n)

/** A POST, a public file, cookies, a link and a reload, from the app's `name` page to its `next` one. */
async function useApp(check, page, frame, next) {
  check(
    (await frame.evaluate(async () => (await fetch("/echo", { method: "POST", body: "hello" })).text())) ===
      "POST hello",
    "a POST reaches the server with its body",
  )
  check(
    (await frame.evaluate(async () => (await fetch("/hello.txt")).text())) === "hello from public",
    "the build's public files are served",
  )
  const cookies = await frame.evaluate(async () => {
    await fetch("/set-cookie")
    document.cookie = "client=2; path=/"
    return (await fetch("/cookies")).text()
  })
  check(cookies === "server=1; client=2", `the server's and the page's cookies come back (${cookies})`)
  await frame.evaluate(() => document.querySelector("#link").click())
  const linked = await appPage(page, next, WAIT)
  if (!check(linked, `a link opens the ${next} page`)) return
  await linked.evaluate(() => {
    window.beforeReload = true
    location.reload()
  })
  check(
    await until(async () => {
      const frame = await appPage(page, next, WAIT)
      return frame && (await frame.evaluate(() => window.beforeReload === undefined))
    }),
    `the ${next} page comes back after a reload of the app`,
  )
}

const results = []
const only = process.env.STEPS?.split(",")
async function step(name, run) {
  if (only && !only.some((wanted) => name.includes(wanted))) return
  const failures = []
  const check = (ok, what) => {
    if (!ok) failures.push(what)
    return ok
  }
  try {
    await run(check)
  } catch (error) {
    failures.push(`threw: ${error instanceof Error ? error.message.split("\n")[0] : error}`)
  }
  results.push({ name, failures })
  console.log(`${failures.length ? "FAIL" : "PASS"} ${name}${failures.map((line) => `\n  - ${line}`).join("")}`)
}

const signInContext = await chromium.launch()
const setup = await signInContext.newContext()
await signUp(setup, "Owner")
openSignUps()
const ownerState = await setup.storageState()
const token = await mcpToken(setup)
const strangerSetup = await signInContext.newContext()
await signUp(strangerSetup, "Stranger")
const strangerState = await strangerSetup.storageState()
const adminSetup = await signInContext.newContext()
await signUp(adminSetup, "Admin")
// The first account on a new Drop is its admin. Here the Owner publishes as a member and the Admin approves.
inDatabase(
  "UPDATE user SET role = CASE name WHEN 'Admin' THEN 'admin' ELSE 'member' END WHERE name IN ('Owner', 'Admin')",
)
const adminState = await adminSetup.storageState()
await signInContext.close()

const nitro = await nitroBuild()
const app = await publishServer(token, nitro)
assert.deepEqual(app.server.command, ["node", ".output/server/index.mjs"])
const crash = await publishServer(token, crashing, { server: { command: ["node", "crash.mjs"] } })
const hidden = await publishServer(token, plainServer("Private"), {
  server: { command: ["node", "server.mjs"] },
  share: "private",
})
const linked = await publishServer(token, connected, {
  server: { command: ["node", "server.mjs"], connections: { API_URL: "crm" } },
  share: "private",
})

for (const engine of (process.env.ENGINES ?? "chromium,firefox,webkit").split(",")) {
  const executablePath = process.env[`PLAYWRIGHT_${engine.toUpperCase()}_PATH`]
  const browser = await { chromium, firefox, webkit }[engine].launch(executablePath ? { executablePath } : {})
  const owner = await browser.newContext({ storageState: ownerState, viewport: { width: 1280, height: 800 } })
  const reachesFrames = engine !== "firefox"
  const errors = []
  const tab = async (context = owner) => {
    const page = await context.newPage()
    page.on("pageerror", (error) => errors.push(error.message))
    if (!reachesFrames) {
      page.served = []
      // A new viewer page forgets them; the viewer's own address changes, as it follows the app, keep them.
      page.on(
        "request",
        (request) => request.frame() === page.mainFrame() && request.isNavigationRequest() && page.served.splice(0),
      )
      page.on("response", async (response) => {
        if (response.request().resourceType() === "document" && response.url().includes("/preview/"))
          page.served.push(await response.text().catch(() => ""))
      })
    }
    return page
  }
  /** The app's own tab, where every engine reaches its frames. */
  const ownTab = async (drop, path, context = owner) => {
    const page = await tab(context)
    await page.goto(new URL(`/api/drops/${drop.id}/open?mode=server&path=${path}`, origin).href)
    return page
  }

  await step(`${engine}: a Nitro build runs in the viewer`, async (check) => {
    const page = await tab()
    await page.goto(new URL(`/drops/${app.id}`, origin).href)
    const home = await appPage(page, "home")
    if (!check(home, `the app's home page loads (runner: ${await runnerState(page)})`)) return
    if (reachesFrames) {
      check(await runnerOf(page).evaluate(() => crossOriginIsolated), "the runner is cross-origin isolated")
      await useApp(check, page, home, "about")
    } else check(await page.evaluate(() => crossOriginIsolated), "the viewer is cross-origin isolated")
    await page.screenshot({ path: `${shots}${engine}-running.png` })
    await page.close()
  })

  await step(`${engine}: a comment on the app's second page reopens there, on its element`, async (check) => {
    // A new comment waits for its screenshot in IndexedDB, which takes no Blob in Playwright's ephemeral WebKit context.
    const profile = engine === "webkit" && (await mkdtemp(join(shots, "webkit-profile-")))
    const context = profile
      ? await webkit.launchPersistentContext(profile, { executablePath, viewport: { width: 1280, height: 800 } })
      : owner
    if (profile) await context.addCookies(ownerState.cookies)
    try {
      await commentOnAbout(check, await tab(context))
    } finally {
      if (profile) {
        await context.close()
        await rm(profile, { recursive: true, force: true })
      }
    }
  })

  async function commentOnAbout(check, page) {
    const body = `Server app comment in ${engine}`
    let stored
    if (reachesFrames) {
      await page.goto(new URL(`/drops/${app.id}`, origin).href)
      if (!check(await appPage(page, "home"), `the app's home page loads (runner: ${await runnerState(page)})`)) return
      await hydrated(page)
      // Real clicks at the spots the fixture's pages fix their elements at.
      const at = async (x, y) => {
        const box = await page.locator(`iframe[src^="${origin.protocol}//server-"]`).boundingBox()
        return [box.x + x, box.y + y]
      }
      // The app's page may show a moment after the runner gets it.
      const linked = await until(async () => {
        await page.mouse.click(...(await at(130, 128)))
        return appPage(page, "about", 3000)
      }, WAIT)
      check(linked, "a link in the app opens its about page")
      check(
        await until(() => new URL(page.url()).searchParams.get("path") === "/about"),
        `the viewer follows the app to /about (${page.url()})`,
      )
      await page.locator('[data-usage="comments"]').first().click()
      await page.getByRole("group", { name: "Point at the page" }).getByRole("button", { name: "Box" }).click()
      await page.mouse.click(...(await at(240, 230)))
      const field = page.getByRole("textbox", { name: "Message" })
      const opened = await field.waitFor({ timeout: WAIT }).then(
        () => true,
        () => false,
      )
      if (!check(opened, "a click on the button opens a new comment")) return
      await field.fill(body)
      await field.press("Enter")
      stored = await until(async () =>
        (await api(owner, `/api/drops/${app.id}/comments`)).find((comment) => comment.body === body),
      )
      if (!check(stored, "the comment is stored")) return
      check(stored.page === "/about", `the comment is on the app's /about page (${stored.page})`)
      check(stored.selector?.includes("target"), `the comment points at the button (${stored.selector})`)
      const about = await appPage(page, "about", WAIT)
      check(about && (await pinOn(about, stored.n)), "its pin shows on the button")
      await page.screenshot({ path: `${shots}${engine}-comment-placed.png` })
    } else {
      // Playwright's Firefox can't click into the app's frame here, so the comment that Chromium and WebKit place with
      // the mouse goes in through Drop's API.
      stored = await api(owner, `/api/drops/${app.id}/comments`, {
        kind: "area",
        selector: "#target",
        ox: 0,
        oy: 0,
        ow: 1000,
        oh: 1000,
        page: "/about",
        body,
      })
    }

    await page.goto(new URL(`/drops/${app.id}`, origin).href)
    if (!check(await appPage(page, "home"), "the drop opens at the app's home page")) return
    await hydrated(page)
    await page.getByRole("button", { name: "More", exact: true }).click()
    await page.getByRole("menuitemcheckbox", { name: /^All comments/ }).click()
    await page.locator("[data-slot='comment-panel-items']").getByRole("listitem").filter({ hasText: body }).click()
    check(
      await until(() => new URL(page.url()).searchParams.get("path") === "/about"),
      `opening it takes the viewer to /about (${page.url()})`,
    )
    // In Firefox, an about page served since the drop opened at home can only come from opening the comment.
    const about = await appPage(page, "about", WAIT)
    check(about, "the app shows its about page")
    const thread = await page
      .getByRole("dialog", { name: "Comment thread" })
      .getByText(body)
      .first()
      .waitFor({ timeout: WAIT })
      .then(
        () => true,
        () => false,
      )
    check(thread, "its thread opens")
    if (reachesFrames) check(await until(() => pinOn(about, stored.n)), "its pin shows on the button again")
    await page.waitForTimeout(1000)
    check(
      await page.getByRole("dialog", { name: "Comment thread" }).isVisible(),
      "its thread stays open by its pin, not docked in the list",
    )
    await page.screenshot({ path: `${shots}${engine}-comment-reopened.png` })
    await page.close()
  }

  await step(`${engine}: a client navigation into the viewer starts the app`, async (check) => {
    const page = await tab()
    await page.goto(new URL("/drops", origin).href)
    await page.waitForFunction(() => document.querySelector("#__nuxt")?.__vue_app__?.$nuxt?.isHydrating === false)
    await page.evaluate(
      (id) => document.querySelector("#__nuxt").__vue_app__.$nuxt.$router.push(`/drops/${id}`),
      app.id,
    )
    check(await appPage(page, "home"), `the app's home page loads (runner: ${await runnerState(page)})`)
    await page.evaluate(() => document.querySelector("#__nuxt").__vue_app__.$nuxt.$router.push("/drops"))
    check(
      await until(
        async () => new URL(page.url()).pathname === "/drops" && !(await page.evaluate(() => crossOriginIsolated)),
      ),
      "leaving it reaches /drops without isolation",
    )
    await page.close()
  })

  await step(`${engine}: the app opens in its own tab, where it works and survives a reload`, async (check) => {
    const page = await ownTab(app, "/about%23target")
    check(
      isServerOrigin(page.url()) && page.url().endsWith("/about#target"),
      "the tab is on the app's origin at the page's section, the grant out of its address",
    )
    const about = await appPage(page, "about")
    if (!check(about, `the about page loads (runner: ${await runnerState(page)})`)) return
    check(
      await about.evaluate(
        () => !document.querySelector("drop-comments") && history.pushState.toString().includes("[native code]"),
      ),
      "Drop's comment runtime stays out of the app's own tab",
    )
    await useApp(check, page, about, "home")
    await page.reload()
    check(await appPage(page, "about"), "the app starts again at its address after a reload of the tab")
    await page.close()
  })

  await step(`${engine}: a server that crashes at start shows its output and a Restart`, async (check) => {
    const page = reachesFrames ? await tab() : await ownTab(crash, "/")
    if (reachesFrames) await page.goto(new URL(`/drops/${crash.id}`, origin).href)
    const failed = await until(async () => (await runnerState(page)) === "failed" && runnerOf(page), BOOT)
    if (!check(failed, `the runner says it failed (${await runnerState(page)})`)) return
    const output = await failed.evaluate(() => document.querySelector("#status pre")?.textContent ?? "")
    // WebKit's Vivari keeps no output from a process that throws at start.
    if (engine !== "webkit")
      check(output.includes("crashed on purpose"), `the server's output shows (${output.slice(0, 120)})`)
    check(await failed.getByRole("button", { name: "Restart" }).isVisible(), "a Restart button shows")
    await page.screenshot({ path: `${shots}${engine}-failed.png` })
    await page.close()
  })

  await step(`${engine}: someone without access gets neither the viewer nor the app`, async (check) => {
    const stranger = await browser.newContext({ storageState: strangerState })
    const page = await tab(stranger)
    const viewer = await page.goto(new URL(`/drops/${hidden.id}`, origin).href)
    check(viewer.status() === 404 || (await page.getByText("You can't open this").count()) > 0, "the viewer refuses")
    const open = await page.request.get(new URL(`/api/drops/${hidden.id}/open?mode=server&path=/`, origin).href, {
      maxRedirects: 0,
    })
    check(open.status() === 404, `the open link refuses (${open.status()})`)
    const detail = await api(owner, `/api/drops/${hidden.id}`)
    const runner = await tab(stranger)
    await runner.goto(`${detail.serverOrigin}/`)
    check(
      await until(async () => (await runner.locator("#status").getAttribute("data-state")) === "refused"),
      "the app's origin opened without a grant asks to open it from Drop",
    )
    const archive = await runner.request.get(`${detail.serverOrigin}/__drop/archive`)
    check(archive.status() === 404, "the archive needs a grant")
    await stranger.close()
  })

  await step(`${engine}: a new version starts its own server`, async (check) => {
    const page = await tab()
    await page.goto(new URL(`/drops/${app.id}`, origin).href)
    check(await appPage(page, "home"), "the first version runs")
    const text = `Plain Node for ${engine}`
    const next = await publishServer(token, plainServer(text), {
      previous: app.id,
      server: { command: ["node", "server.mjs"] },
    })
    check(next.id === app.id, "it is the same drop")
    check(await appPage(page, "home", BOOT, text), "the open viewer runs the new version")
    const { serverOrigin } = await api(owner, `/api/drops/${app.id}`)
    check(await appPage(page, "home", BOOT, serverOrigin), "the server knows the app's own address")
    // Back to the Nitro build for the next engine.
    await publishServer(token, nitro, { previous: app.id })
    await page.close()
  })

  await step(`${engine}: an app calls an API through a connection once an admin approves it`, async (check) => {
    const admin = await browser.newContext({ storageState: adminState, viewport: { width: 1280, height: 800 } })
    const received = []
    for (const context of [owner, admin])
      context.on("response", async (response) => {
        const headers = JSON.stringify(await response.allHeaders())
        received.push(headers + (await response.text().catch(() => "")))
      })
    await api(admin, `/api/drops/${linked.id}/connections`, undefined, "DELETE")
    reachedApi.length = 0
    const bar = (page) => page.locator("[data-connections]")

    const waiting = await tab()
    await waiting.goto(new URL(`/drops/${linked.id}`, origin).href)
    check(
      await until(() => bar(waiting).getByText("Waiting for an admin").isVisible()),
      "a member sees that the connections wait for an admin",
    )
    // WebKit keeps no cookie for the app's frame in the viewer, so its calls there have no grant at all (401).
    check(
      await appPage(waiting, "connected", BOOT, engine === "webkit" ? "status 401" : "status 403"),
      "the app runs, and its call is refused",
    )
    await waiting.screenshot({ path: `${shots}${engine}-connections-waiting.png` })
    await waiting.close()

    const page = await tab(admin)
    await page.goto(new URL(`/drops/${linked.id}`, origin).href)
    const approve = bar(page).getByRole("button", { name: "Approve" })
    check(await until(() => approve.isVisible()), "an admin sees the connections the app asks for, with Approve")
    check((await bar(page).innerText()).includes("crm"), "it names crm")
    await appPage(page, "connected", BOOT, "status")
    await page.screenshot({ path: `${shots}${engine}-connections-asked.png` })
    await approve.click()
    check(await until(() => bar(page).getByText("Approved by Admin").isVisible()), "the bar says who approved it")
    check(
      await bar(page).getByRole("button", { name: "Remove approval" }).isVisible(),
      "a Remove approval button shows",
    )

    const tabPage = await ownTab(linked, "/", admin)
    check(await appPage(tabPage, "connected", BOOT, "hello from the API"), "the app's own tab shows the API's data")
    check(
      await appPage(tabPage, "connected", BOOT, 'page: {"greeting":"hello from the API"'),
      "its page reaches the API too",
    )
    await tabPage.close()
    let approved = page
    if (engine !== "webkit") {
      approved = await tab(admin)
      await approved.goto(new URL(`/drops/${linked.id}`, origin).href)
      check(await appPage(approved, "connected", BOOT, "hello from the API"), "the viewer shows the API's data")
      if (reachesFrames)
        check(
          await appPage(approved, "connected", BOOT, 'page: {"greeting":"hello from the API"'),
          "its page reaches the API too",
        )
    }
    await approved.screenshot({ path: `${shots}${engine}-connections-approved.png` })
    await Promise.all([page.close(), approved.close()])

    check(reachedApi.length > 0 && reachedApi.every((header) => header === secret), "the API got the operator's header")
    check(
      received.some((text) => text.includes("hello from the API")),
      "the scan below sees the responses that carried the API's data",
    )
    const leaks = received.filter((text) => text.includes(secret) || text.includes(crm.host))
    check(!leaks.length, `the API's address and header reach no browser (${leaks.length} responses)`)
    await admin.close()
  })

  for (const message of errors) console.log(`[${engine} page error] ${message}`)
  await browser.close()
}

const failed = results.filter((result) => result.failures.length)
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
crmServer.close()
process.exit(failed.length ? 1 : 0)
