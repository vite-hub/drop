// The background listener's setup against stand-in service managers. No real service or sign-in is touched.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, test } from "vite-plus/test"
import { fileStore } from "../../scripts/inbox.mjs"
import { run, sessionStore } from "../../scripts/mentions.mjs"

const ORIGIN = "https://drop.example"
const SECRETS = ["saved-access", "saved-refresh", "temporary-token"]
const CODEX = "01a29a47-a599-7580-a514-c4949ed8ca42"
const CLAUDE = "11111111-1111-4111-8111-111111111111"
const SCRIPTS = join(import.meta.dirname, "../../scripts")
const LINUX = { platform: "linux" }
const MAC = { platform: "darwin", uid: 501, wait: async () => {} }

let root
let env
const at = (...path) => join(root, ...path)
const unit = () => at("config/systemd/user/drop-mentions.service")
const plist = () => at("Library/LaunchAgents/dev.vitehub.drop.mentions.plist")
const copy = (...path) => at("config/drop/listener", ...path)

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "drop-service-"))
  for (const folder of ["bin", "agents", "work", "manager"]) mkdirSync(at(folder))
  env = { PATH: `${at("bin")}:/usr/bin:/bin`, HOME: root, XDG_CONFIG_HOME: at("config"), DROP_URL: ORIGIN }
  for (const name of ["systemctl", "launchctl"]) program(at("bin", name), manager)
  signIn()
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function program(path, source) {
  writeFileSync(path, source)
  chmodSync(path, 0o755)
}

/** Stands in for both managers: records each call, keeps whether the service runs, and fails where `fail` names a verb. */
const manager = `#!/bin/sh
cd "$(dirname "$0")/../manager" || exit 9
echo "$*" >> calls
test -z "$DROP_TOKEN" || echo leaked >> calls
if test -e fail && echo " $* " | grep -q " $(cat fail) "; then echo "Failed to connect to bus: Operation not permitted" >&2; exit 1; fi
case "$*" in
  *FragmentPath*) if test -e other; then cat other; fi ;;
  *" start "*|*" restart "*|bootstrap*) touch running ;;
  *" disable "*) rm -f running ;;
  bootout*) mv running stopping ;;
  print*)
    if test -e other; then echo "	path = $(cat other)"; fi
    if test -e stopping; then rm stopping; else test -e running; fi ;;
esac
`
const failing = (verb) => writeFileSync(at("manager/fail"), verb)
const working = () => rmSync(at("manager/fail"), { force: true })
const running = () => existsSync(at("manager/running"))
/** The verbs that change something, since the last time this was read. */
function changes() {
  const file = at("manager/calls")
  const lines = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : []
  rmSync(file, { force: true })
  assert.ok(!lines.includes("leaked"))
  return lines
    .map((line) => line.replace("--user ", "").split(" ")[0])
    .filter((verb) => !["show", "print"].includes(verb))
}

const signIn = () =>
  fileStore(env).set(ORIGIN, {
    accessToken: "saved-access",
    refreshToken: "saved-refresh",
    expiresAt: Date.now() + 3_600_000,
  })

const registered = (...ids) =>
  Response.json({ result: { structuredContent: { agents: ids.map((id) => ({ id })), pending: [] } } })
const fetch = async (_, init) =>
  init.headers.authorization === "Bearer refused"
    ? Response.json({ error: { message: "Sign in again" } })
    : registered("agent:one")

async function mentions(argv, options = {}) {
  const lines = []
  await run(argv, { env, fetch, out: (text) => lines.push(text), system: LINUX, ...options })
  return lines.join("\n")
}
const connect = (agent = "codex", options = {}) =>
  mentions(["connect", agent, agent === "codex" ? CODEX : CLAUDE, "--cwd", at("work")], options)
const connected = () =>
  sessionStore(env)
    .list()
    .map(({ session }) => session)

function filesBelow(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
}

function hook(agent, event) {
  const input = {
    hook_event_name: "PreToolUse",
    cwd: at("work"),
    session_id: agent === "codex" ? CODEX : CLAUDE,
    tool_name: "mcp__drop__publish",
    tool_input: { markdown: "Plan" },
    ...event,
  }
  return mentions(["hook", agent], { stdin: async () => JSON.stringify(input), fetch: assert.fail })
}

test("publishing connects one session per harness and adds only its own stable key", async () => {
  const codex = JSON.parse(await hook("codex")).hookSpecificOutput
  assert.ok(running())
  const { key, cwd } = sessionStore(env).get(CODEX)
  assert.equal(cwd, at("work"))
  assert.deepEqual(codex, {
    hookEventName: "PreToolUse",
    permissionDecision: "allow",
    updatedInput: { markdown: "Plan", agentKey: key },
  })
  const revise = { previous: "doc", base: 1, markdown: "Updated" }
  const again = JSON.parse(await hook("codex", { tool_input: { ...revise, agentKey: crypto.randomUUID() } }))
  assert.deepEqual(again.hookSpecificOutput.updatedInput, { ...revise, agentKey: key })

  const wrapper = { path: "drop.publish", input: revise }
  const claude = JSON.parse(await hook("claude", { tool_name: "mcp__everyplace__write", tool_input: wrapper }))
  const other = sessionStore(env).get(CLAUDE).key
  assert.notEqual(key, other)
  assert.deepEqual(claude.hookSpecificOutput, {
    hookEventName: "PreToolUse",
    additionalContext:
      "Comments reach this Claude Code session only after it closes. Tell the person if it stays open.",
    updatedInput: { path: wrapper.path, expectedEndpoint: ORIGIN + "/mcp", input: { ...revise, agentKey: other } },
  })
  assert.equal(connected().length, 2)
  assert.equal(statSync(sessionStore(env).file(CODEX)).mode & 0o777, 0o600)
})

test("publishing from T3 Code connects the thread, and says when comments cannot reach it", async () => {
  await connect("claude")
  const { key } = sessionStore(env).get(CLAUDE)
  const context = async (agent) => JSON.parse(await hook(agent)).hookSpecificOutput.additionalContext
  const terminal = env
  mkdirSync(at("t3-bin"))
  const PATH = `${at("t3-bin")}:${env.PATH}`
  const answer = (script) => program(at("t3-bin/t3"), script)
  env = { ...terminal, PATH, CLAUDE_CODE_ENTRYPOINT: "t3-code", T3CODE_THREAD_ID: "thread", T3CODE_HOME: at("t3") }
  answer(`echo '{"thread":{"activeRunId":"run","pendingRequestCount":0}}'`)
  assert.equal(await context("claude"), undefined)
  const { t3, key: kept } = sessionStore(env).get(CLAUDE)
  assert.deepEqual([t3, kept], [{ thread: "thread", home: at("t3") }, key])

  answer("echo 'No running T3 Code server' >&2; exit 1")
  assert.match(await context("claude"), /cannot reach this T3 Code thread now: .*No running T3 Code server/)

  // Codex runs hooks without the variables T3 Code gives its shell.
  env = { ...terminal, PATH, CODEX_INTERNAL_ORIGINATOR_OVERRIDE: "T3 Code" }
  assert.match(await context("codex"), /Run this in the session's shell: drop-mentions connect/)

  env = { ...terminal, CLAUDE_CONFIG_DIR: at("native") }
  const native = JSON.parse(await hook("claude", { cwd: root }))
  assert.match(native.hookSpecificOutput.additionalContext, /only after it closes/)
  const binding = sessionStore(env).get(CLAUDE)
  assert.equal(binding.t3, undefined)
  assert.deepEqual([binding.cwd, binding.home, binding.key], [root, at("native"), key])
})

test("the publishing hook ignores other tools, nested sessions and other endpoints", async () => {
  for (const event of [
    { tool_name: "mcp__unrelated__publish" },
    { tool_name: "mcp__everyplace__write", tool_input: { path: "drop.chat", input: {} } },
    {
      tool_name: "mcp__everyplace__write",
      tool_input: { path: "drop.publish", expectedEndpoint: "https://elsewhere/mcp", input: {} },
    },
    { session_id: "../bad" },
    { agent_id: "child" },
    { hook_event_name: "PostToolUse" },
  ])
    assert.equal(await hook("codex", event), "")
  assert.deepEqual(connected(), [])
  await mentions(["autostart", "off"])
  await hook("claude", { tool_name: "mcp__plugin_drop_drop__publish" })
  assert.deepEqual(connected(), [CLAUDE])
  assert.ok(!running())
  fileStore(env).set(ORIGIN, undefined)
  await assert.rejects(hook("codex"), /drop-inbox login/)
  assert.deepEqual(connected(), [CLAUDE])
})

test("the first connection starts one systemd service, and the last disconnection removes all of it", async () => {
  assert.match(await connect(), /background listener wakes it/)
  assert.deepEqual(changes(), ["daemon-reload", "enable", "restart"])
  const definition = readFileSync(unit(), "utf8")
  for (const line of ["KillMode=process", "Restart=always", "WantedBy=default.target"])
    assert.ok(definition.split("\n").includes(line), line)
  assert.ok(definition.includes(`"${copy("mentions.mjs")}" "listen"`))
  assert.ok(definition.includes(`Environment="XDG_CONFIG_HOME=${at("config")}"`))
  assert.match(definition, /^Environment="DROP_TOKEN="$/m)

  await connect()
  await connect("claude")
  assert.deepEqual(changes(), ["daemon-reload", "enable", "start", "daemon-reload", "enable", "start"])

  assert.equal(await mentions(["disconnect", CODEX]), `Disconnected ${CODEX}.`)
  assert.deepEqual(changes(), [])
  assert.ok(running())
  assert.match(await mentions(["disconnect", CLAUDE]), /Removed the background listener/)
  assert.deepEqual(changes(), ["disable", "daemon-reload"])
  assert.ok(!running() && !existsSync(unit()) && !existsSync(copy()))
  assert.ok(fileStore(env).get(ORIGIN))
})

test("macOS loads one launch agent, waits for the old one to stop before a new one, and removes it", async () => {
  await connect("codex", { system: MAC })
  assert.deepEqual(changes(), ["enable", "bootstrap"])
  const definition = readFileSync(plist(), "utf8")
  assert.match(definition, /<key>DROP_TOKEN<\/key>\s*<string><\/string>/)
  for (const key of ["RunAtLoad", "KeepAlive", "AbandonProcessGroup"])
    assert.match(definition, new RegExp(`<key>${key}</key>\\s*<true/>`))
  await connect("claude", { system: MAC })
  assert.deepEqual(changes(), [])

  mkdirSync(at("tools"))
  program(at("tools/codex"), "")
  env.PATH = `${at("tools")}:${env.PATH}`
  await connect("codex", { system: MAC })
  assert.deepEqual(changes(), ["bootout", "enable", "bootstrap"])

  await mentions(["disconnect", CODEX], { system: MAC })
  await mentions(["disconnect", CLAUDE], { system: MAC })
  assert.deepEqual(changes(), ["bootout"])
  assert.ok(!running() && !existsSync(plist()) && !existsSync(copy()))
})

test("nothing written holds a token or a session key, and only the user can read it", async () => {
  env.DROP_TOKEN = "temporary-token"
  await connect()
  await connect("codex", { system: MAC })
  const { key } = sessionStore(env).get(CODEX)
  const written = [unit(), plist(), at("config/drop/listener.json"), ...filesBelow(copy())]
  for (const file of written) {
    const text = readFileSync(file, "utf8")
    for (const secret of [...SECRETS, key]) assert.ok(!text.includes(secret), file)
    assert.equal(statSync(file).mode & 0o777, 0o600, file)
  }
  assert.equal(statSync(copy()).mode & 0o777, 0o700)
  changes()
})

test("a folder name with shell and unit syntax stays one literal argument", async () => {
  const odd = at('a b%h "$(touch x)" \\ &<y>')
  env = { ...env, HOME: odd, XDG_CONFIG_HOME: undefined }
  signIn()
  await connect()
  const script = join(odd, ".config/drop/listener/mentions.mjs")
  const quoted = script.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%")
  const definition = readFileSync(join(odd, ".config/systemd/user/drop-mentions.service"), "utf8")
  assert.match(definition, /^ExecStart=":\//m)
  assert.ok(definition.includes(` "${quoted}" "listen"\n`))
  await connect("codex", { system: MAC })
  const agent = readFileSync(join(odd, "Library/LaunchAgents/dev.vitehub.drop.mentions.plist"), "utf8")
  const escaped = script.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  assert.ok(agent.includes(`<string>${escaped}</string>\n    <string>listen</string>`))
})

test("autostart off stops the listener, keeps the sessions and survives reconnecting", async () => {
  await connect()
  changes()
  assert.match(await mentions(["autostart", "off"]), /sessions stay connected/)
  assert.deepEqual(changes(), ["disable", "daemon-reload"])
  assert.deepEqual(connected(), [CODEX])

  const said = await connect("claude")
  assert.match(said, /Autostart is off/)
  assert.match(said, /drop-mentions listen/)
  await mentions(["disconnect", CODEX])
  await mentions(["disconnect", CLAUDE])
  await connect()
  assert.deepEqual(changes(), [])
  assert.ok(!existsSync(unit()) && !existsSync(copy()))

  assert.match(await mentions(["autostart", "on"]), /is running/)
  assert.deepEqual(changes(), ["daemon-reload", "enable", "restart"])
  await mentions(["disconnect", CODEX])
  assert.match(await mentions(["autostart", "on"]), /starts when you connect/)
  for (const args of [[], ["maybe"], ["on", "off"]])
    await assert.rejects(mentions(["autostart", ...args]), /Usage: drop-mentions autostart/)
})

test("a refused first setup keeps the session, leaves no files and says how to go on", async () => {
  for (const verb of ["show", "enable", "restart"]) {
    failing(verb)
    const said = await connect()
    assert.match(said, /did not start: systemctl --user .+Operation not permitted/)
    assert.match(said, /autostart on\n.+drop-mentions listen/)
    assert.deepEqual(connected(), [CODEX])
    assert.ok(!existsSync(unit()) && !existsSync(copy()), verb)
  }
  await assert.rejects(mentions(["autostart", "on"]), /Operation not permitted/)
  working()
  await mentions(["autostart", "on"])
  assert.ok(running())
})

test("a failed update keeps the installed service and is finished by the next connection", async () => {
  await connect()
  writeFileSync(copy("mentions.mjs"), "an older copy")
  failing("restart")
  assert.match(await connect(), /did not start/)
  assert.ok(existsSync(unit()) && existsSync(copy("mentions.mjs")))
  working()
  changes()
  await connect()
  assert.deepEqual(changes(), ["daemon-reload", "enable", "restart"])
})

test("a service that cannot be stopped keeps its files, and disconnecting again finishes the cleanup", async () => {
  await connect()
  failing("disable")
  await assert.rejects(mentions(["disconnect", CODEX]), /still installed: .+disconnect 01a29a47/)
  assert.deepEqual(connected(), [])
  assert.ok(existsSync(unit()) && existsSync(copy("mentions.mjs")))
  working()
  assert.equal(await mentions(["disconnect", CODEX]), "Removed the background listener.")
  assert.ok(!existsSync(unit()) && !existsSync(copy()))
  await assert.rejects(mentions(["disconnect", CODEX]), /is not connected/)
})

test("without a supported manager or a saved sign-in, the session stays connected and nothing is installed", async () => {
  assert.match(await connect("codex", { system: { platform: "win32" } }), /only on Linux with systemd and on macOS/)
  rmSync(at("bin/systemctl"))
  env.PATH = at("bin")
  assert.match(await connect(), /Could not run systemctl: ENOENT/)

  fileStore(env).set(ORIGIN, undefined)
  env.DROP_TOKEN = "temporary-token"
  assert.match(await connect(), /did not start: Not signed in\. Run: drop-inbox login/)
  await assert.rejects(mentions(["autostart", "on"]), /Not signed in/)
  fileStore(env).set(ORIGIN, { accessToken: "refused", expiresAt: Date.now() + 3_600_000 })
  assert.match(await connect(), /did not start: Drop refused tools\/call: Sign in again/)
  assert.deepEqual(connected(), [CODEX])
  assert.ok(!existsSync(unit()) && !existsSync(copy()))
})

test("a service that belongs to something else is neither replaced nor removed", async () => {
  mkdirSync(at("config/systemd/user"), { recursive: true })
  writeFileSync(unit(), "[Service]\nExecStart=/usr/bin/true\n")
  assert.match(await connect(), /Another listener is already set up in .+drop-mentions\.service/)
  await mentions(["disconnect", CODEX])
  assert.match(readFileSync(unit(), "utf8"), /usr\/bin\/true/)

  rmSync(unit())
  writeFileSync(at("elsewhere.service"), "")
  writeFileSync(at("manager/other"), `${at("elsewhere.service")}\n`)
  assert.match(await connect(), /Another listener is already set up in .+elsewhere\.service/)
  assert.deepEqual(changes(), [])
  assert.ok(!existsSync(unit()))
})

test("removing the listener never stops a service of the same name loaded from elsewhere", async () => {
  for (const system of [LINUX, MAC]) {
    const file = system === LINUX ? unit() : plist()
    await connect("codex", { system })
    writeFileSync(at("manager/other"), at("elsewhere.service"))
    changes()
    await mentions(["autostart", "off"], { system })
    assert.deepEqual(changes(), system === LINUX ? ["daemon-reload"] : [])
    assert.ok(running() && !existsSync(file) && !existsSync(copy()))
    rmSync(at("manager/other"))
    await mentions(["autostart", "on"], { system })
    await mentions(["disconnect", CODEX], { system })
    assert.ok(!running())
  }
})

test("removing the listener leaves files it did not write", async () => {
  await connect()
  writeFileSync(copy("listener.log"), "")
  writeFileSync(copy("notes.txt"), "mine")
  await mentions(["disconnect", CODEX])
  assert.deepEqual(readdirSync(copy()), ["notes.txt"])
})

const path = () =>
  readFileSync(unit(), "utf8")
    .match(/^Environment="PATH=(.*)"$/m)[1]
    .split(":")
function installAgents() {
  for (const name of ["codex", "claude"]) {
    mkdirSync(at("agents", name))
    program(at("agents", name, name), "")
  }
}

test("a shell without codex keeps its folder through on, off and a failed update, until the last disconnection", async () => {
  installAgents()
  const base = env.PATH
  const both = () => path().includes(at("agents/codex")) && path().includes(at("agents/claude"))
  env.PATH = `${at("agents/codex")}:${base}`
  await connect()
  env.PATH = `${at("agents/claude")}:${base}`
  await mentions(["autostart", "on"])
  assert.ok(both())
  await mentions(["autostart", "off"])
  await mentions(["autostart", "on"])
  assert.ok(both())
  writeFileSync(copy("mentions.mjs"), "an older copy")
  failing("restart")
  await assert.rejects(mentions(["autostart", "on"]), /Operation not permitted/)
  working()
  changes()
  await mentions(["autostart", "on"])
  assert.ok(both())
  assert.deepEqual(changes(), ["daemon-reload", "enable", "restart"])

  await mentions(["autostart", "off"])
  await mentions(["disconnect", CODEX])
  assert.match(await connect("claude"), /Autostart is off/)
  await mentions(["autostart", "on"])
  assert.ok(!path().includes(at("agents/codex")))
})

test("with a DROP_TOKEN, the listener starts only when the saved sign-in sees the same registrations", async () => {
  env.DROP_TOKEN = "temporary-token"
  const seen = (token, saved) => async (_, init) =>
    registered(...(init.headers.authorization === "Bearer temporary-token" ? token : saved))
  for (const [token, saved] of [
    [["agent:one"], []],
    [["agent:one", "agent:two"], ["agent:one"]],
    [[], ["agent:one"]],
    [[], []],
  ]) {
    const said = await connect("codex", { fetch: seen(token, saved) })
    assert.match(said, /did not start: Could not confirm .+ same account/)
    assert.match(said, /connect again without DROP_TOKEN/)
    assert.ok(![...SECRETS, sessionStore(env).get(CODEX).key].some((secret) => said.includes(secret)))
    assert.deepEqual(changes(), [])
  }
  assert.match(await connect("codex", { fetch: seen(["agent:one"], ["agent:two", "agent:one"]) }), /listener wakes it/)
  await mentions(["disconnect", CODEX])
  delete env.DROP_TOKEN
  assert.match(await connect("codex", { fetch: seen([], []) }), /listener wakes it/)
})

test("the saved PATH keeps every connected agent's program, and changes only when one moves", async () => {
  installAgents()
  mkdirSync(at("node_modules/.bin"), { recursive: true })
  const base = env.PATH
  env.PATH = `relative:${at("node_modules/.bin")}:${at("agents/codex")}:${base}`
  await connect()
  assert.equal(path()[0], at("agents/codex"))
  env.PATH = `${at("agents/claude")}:${base}`
  await connect("claude")
  assert.ok(path().includes(at("agents/codex")) && path().includes(at("agents/claude")))
  assert.ok(!path().some((folder) => folder === "relative" || folder.includes("node_modules")))
  changes()
  await connect("claude")
  env.PATH = base
  await connect()
  assert.ok(!changes().includes("restart"))
})

test("the installed copy runs after the repository it came from is gone", async () => {
  mkdirSync(at("repo"))
  for (const name of readdirSync(SCRIPTS).filter((file) => /^(inbox|local|mention.*)\.mjs$/.test(file)))
    copyFileSync(join(SCRIPTS, name), at("repo", name))
  const repo = await import(at("repo/mentions.mjs"))
  await repo.run(["connect", "codex", CODEX, "--cwd", at("work")], { env, fetch, out: () => {}, system: LINUX })
  rmSync(at("repo"), { recursive: true })
  const listed = spawnSync(process.execPath, [copy("mentions.mjs"), "list"], { env, cwd: root, encoding: "utf8" })
  assert.equal(listed.status, 0, listed.stderr)
  assert.match(listed.stdout, new RegExp(CODEX))
  const removed = spawnSync(process.execPath, [copy("mentions.mjs"), "disconnect", CODEX], { env, encoding: "utf8" })
  if (process.platform === "linux") {
    assert.equal(removed.status, 0, removed.stderr)
    assert.ok(!existsSync(unit()) && !existsSync(copy()))
  }
})

test("connections made at the same time set up the service once", async () => {
  await Promise.all([connect(), connect("claude")])
  assert.equal(changes().filter((verb) => verb === "restart").length, 1)
  await Promise.all([mentions(["disconnect", CODEX]), mentions(["disconnect", CLAUDE])])
  assert.equal(changes().filter((verb) => verb === "disable").length, 1)
  assert.ok(!existsSync(unit()))
})
