// The package the site serves, installed by npm from an empty folder. npm, Drop and the service manager are local
// stand-ins or run in a temporary home, so no real account, service or registry is touched.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { once } from "node:events"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { packMentions } from "../../scripts/mention-package.ts"

const SCRIPTS = ["inbox.mjs", "local.mjs", "mention-service.mjs", "mentions.mjs"]
const CODEX = "01a29a47-a599-7580-a514-c4949ed8ca42"
const CLAUDE = "11111111-1111-4111-8111-111111111111"
const exec = promisify(execFile)
const { version } = JSON.parse(readFileSync("package.json", "utf8"))

let root
let env
let server
let origin
let tarball
let calls
const at = (...path) => join(root, ...path)
const run = async (command, args, more) =>
  (await exec(command, args, { cwd: at("empty"), env: { ...env, ...more } })).stdout
const npm = (...args) => run("npm", args)

function drop(request, response, body) {
  const json = (data) => response.setHeader("content-type", "application/json").end(JSON.stringify(data))
  const path = new URL(request.url, origin).pathname
  calls.push({ path, body, authorization: request.headers.authorization })
  if (path === "/drop-mentions.tgz") {
    const etag = `"${createHash("sha256").update(tarball).digest("hex")}"`
    response.setHeader("cache-control", "public, no-cache").setHeader("etag", etag)
    if (request.headers["if-none-match"] === etag) return response.writeHead(304).end()
    return response.end(tarball)
  }
  if (path === "/api/auth/oauth2/register") return json({ client_id: "terminal" })
  if (path === "/api/auth/device/code")
    return json({
      device_code: "device",
      user_code: "ABCD-EFGH",
      verification_uri_complete: `${origin}/device?user_code=ABCD-EFGH`,
      expires_in: 60,
      interval: 1,
    })
  if (path === "/api/auth/oauth2/token")
    return json({ access_token: "saved-access", refresh_token: "saved-refresh", expires_in: 3600 })
  if (path === "/mcp") return json({ result: { structuredContent: { agents: [{ id: "agent:one" }], pending: [] } } })
  response.writeHead(404).end()
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "drop-package-"))
  for (const folder of ["bin", "empty", "prefix"]) mkdirSync(at(folder))
  for (const name of ["systemctl", "launchctl"]) {
    writeFileSync(
      at("bin", name),
      `#!/bin/sh
echo "$*" >> "${at("manager.log")}"
case "$*" in
  print*) test -e "${at("running")}" ;;
  bootstrap*) touch "${at("running")}" ;;
  bootout*) rm -f "${at("running")}" ;;
esac
`,
    )
    chmodSync(at("bin", name), 0o755)
  }
  calls = []
  server = createServer(async (request, response) => {
    let body = ""
    for await (const chunk of request) body += chunk
    drop(request, response, body)
  }).listen(0, "127.0.0.1")
  await once(server, "listening")
  origin = `http://127.0.0.1:${server.address().port}`
  env = {
    PATH: `${at("prefix/bin")}:${at("bin")}:${process.env.PATH}`,
    HOME: root,
    XDG_CONFIG_HOME: at("config"),
    DROP_URL: origin,
    npm_config_prefix: at("prefix"),
    npm_config_cache: at("npm-cache"),
    npm_config_registry: origin,
    npm_config_audit: "false",
    npm_config_update_notifier: "false",
  }
  await packMentions(at("site"))
  tarball = readFileSync(at("site/drop-mentions.tgz"))
}, 60_000)
afterEach(() => {
  server.close()
  rmSync(root, { recursive: true, force: true })
})

test.skipIf(process.platform === "win32")(
  "the package holds the four scripts and the licence, and asks npm for nothing else",
  async () => {
    const files = (await run("tar", ["-tzf", at("site/drop-mentions.tgz")])).trim().split("\n")
    assert.deepEqual(files.sort(), ["LICENSE", "package.json", ...SCRIPTS].map((name) => `package/${name}`).sort())

    const url = `${origin}/drop-mentions.tgz`
    await npm("install", "-g", "--allow-remote=root", url)
    assert.deepEqual([...new Set(calls.map(({ path }) => path))], ["/drop-mentions.tgz"])
    const installed = at("prefix/lib/node_modules/@vite-hub/drop-mentions")
    const manifest = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"))
    assert.equal(manifest.version, version)
    assert.equal(manifest.license, "BUSL-1.1")
    for (const field of ["dependencies", "scripts"]) assert.equal(manifest[field], undefined)
    for (const name of SCRIPTS)
      assert.equal(readFileSync(join(installed, name), "utf8"), readFileSync(join("scripts", name), "utf8"))
  },
  60_000,
)

test.runIf(["linux", "darwin"].includes(process.platform))(
  "installed from npm, it signs in, connects both clients, updates in place and leaves nothing running",
  async () => {
    const url = `${origin}/drop-mentions.tgz`
    const service = at("config/drop/listener")
    const session = (id) => readFileSync(at("config/drop/sessions", `${id}.json`), "utf8")
    const signIn = () => readFileSync(at("config/drop/inbox.json"), "utf8")
    await npm("install", "-g", "--allow-remote=root", url)
    assert.match(await run("drop-mentions", ["help"]), /Usage: drop-mentions <command>[\s\S]+drop-inbox login/)
    assert.match(await run("drop-inbox", ["help"]), /Usage: drop-inbox <command>/)
    await assert.rejects(run("drop-mentions", ["connect", "codex", CODEX, "--drop", "plan"]), {
      stderr: "drop-mentions: Not signed in. Run: drop-inbox login\n",
    })

    assert.match(await run("drop-inbox", ["login"]), /ABCD-EFGH[\s\S]+Signed in/)
    const connect = (variable, id) => run("drop-mentions", ["connect", "--drop", "plan"], { [variable]: id })
    assert.match(await connect("CODEX_THREAD_ID", CODEX), /Connected Codex session[\s\S]+listener wakes it/)
    assert.match(
      await connect("CLAUDE_CODE_SESSION_ID", CLAUDE),
      /Connected Claude Code session[\s\S]+listener wakes it/,
    )
    assert.equal(calls.at(-1).authorization, "Bearer saved-access")
    for (const name of SCRIPTS)
      assert.equal(readFileSync(join(service, name), "utf8"), readFileSync(join("scripts", name), "utf8"))
    const before = [session(CODEX), session(CLAUDE), signIn()]

    // Between two releases the site serves new scripts under the same version, from the same URL.
    await run("tar", ["-xzf", at("site/drop-mentions.tgz"), "-C", root])
    appendFileSync(at("package/mentions.mjs"), "// newer\n")
    await run("npm", ["pack", at("package"), "--pack-destination", root])
    tarball = readFileSync(at(`vite-hub-drop-mentions-${version}.tgz`))
    await npm("install", "-g", "--allow-remote=root", url)
    rmSync(at("manager.log"))
    assert.match(await run("drop-mentions", ["autostart", "on"]), /is running/)
    assert.match(readFileSync(join(service, "mentions.mjs"), "utf8"), /\/\/ newer\n$/)
    assert.match(readFileSync(at("manager.log"), "utf8"), /restart|bootstrap/)
    assert.deepEqual([session(CODEX), session(CLAUDE), signIn()], before)

    await run("drop-mentions", ["disconnect", CODEX])
    assert.match(await run("drop-mentions", ["disconnect", CLAUDE]), /Removed the background listener/)
    assert.ok(!existsSync(service))
    assert.match(readFileSync(at("manager.log"), "utf8"), /disable --now|bootout/)
    await run("drop-inbox", ["logout"])
    assert.ok(!existsSync(at("config/drop/inbox.json")))
    await npm("uninstall", "-g", "@vite-hub/drop-mentions")
    for (const name of ["drop-mentions", "drop-inbox"]) assert.ok(!existsSync(at("prefix/bin", name)))
  },
  120_000,
)
