import { existsSync, readdirSync, realpathSync, rmdirSync, rmSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileStore, withLock } from "./inbox.mjs"
import { failure, readJson, readText, runCommand, writeJson, writePrivate } from "./local.mjs"

export const SCRIPTS = ["inbox.mjs", "local.mjs", "mention-service.mjs", "mentions.mjs"]
const LOG = "listener.log"
const UNIT = "drop-mentions.service"
const LABEL = "dev.vitehub.drop.mentions"
const STOP_SECONDS = 90
const NODE_LINKS = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"]

const systemdQuote = (text) =>
  `"${text.replace(/[\\"]/g, "\\$&").replaceAll("%", "%%").replaceAll("\n", "\\n").replaceAll("\r", "\\r")}"`

const systemdUnit = ({ argv: [program, ...args], env }) => `[Unit]
Description=Drop mention listener

[Service]
Type=exec
ExecStart=${[`:${program}`, ...args].map(systemdQuote).join(" ")}
${Object.entries(env)
  .map(([name, value]) => `Environment=${systemdQuote(`${name}=${value}`)}`)
  .join("\n")}
Restart=always
RestartSec=10s
TimeoutStopSec=${STOP_SECONDS}s
KillMode=process
OOMPolicy=continue

[Install]
WantedBy=default.target
`

const xml = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
const plistString = (text) => `<string>${xml(text)}</string>`

const launchAgent = ({ argv, env, log }) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${argv.map((arg) => `    ${plistString(arg)}`).join("\n")}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
${Object.entries(env)
  .map(([name, value]) => `    <key>${name}</key>\n    ${plistString(value)}`)
  .join("\n")}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ExitTimeOut</key>
  <integer>${STOP_SECONDS}</integer>
  <key>AbandonProcessGroup</key>
  <true/>
  <key>StandardOutPath</key>
  <string>/dev/null</string>
  <key>StandardErrorPath</key>
  ${plistString(log)}
</dict>
</plist>
`

function systemd({ exec, must, config }) {
  const file = join(config, "systemd", "user", UNIT)
  const systemctl = (...args) => must("systemctl", ["--user", ...args])
  return {
    file,
    define: systemdUnit,
    mark: systemdQuote,
    async loadedFrom() {
      return (await systemctl("show", "--property=FragmentPath", "--value", UNIT)).stdout.trim()
    },
    async start(changed) {
      await systemctl("daemon-reload")
      await systemctl("enable", file)
      await systemctl(changed ? "restart" : "start", UNIT)
    },
    stop: () => systemctl("disable", "--now", UNIT),
    forget: () => exec("systemctl", ["--user", "daemon-reload"]),
  }
}

function launchd({ exec, must, home, uid, wait }) {
  const file = join(home, "Library", "LaunchAgents", `${LABEL}.plist`)
  const domain = `gui/${uid}`
  const target = `${domain}/${LABEL}`
  const loaded = async () => (await exec("launchctl", ["print", target])).code === 0
  async function stop() {
    if (!(await loaded())) return
    const stopped = await exec("launchctl", ["bootout", target])
    for (let left = STOP_SECONDS * 4; await loaded(); left--) {
      if (!left) throw failure("launchctl bootout", stopped)
      await wait(250)
    }
  }
  return {
    file,
    define: launchAgent,
    mark: plistString,
    async loadedFrom() {
      const { code, stdout } = await exec("launchctl", ["print", target])
      return code === 0 ? (stdout.match(/^\s*path = (.+)$/m)?.[1] ?? "") : ""
    },
    async start(changed) {
      if (!changed && (await loaded())) return
      await stop()
      await must("launchctl", ["enable", target])
      await must("launchctl", ["bootstrap", domain, file])
    },
    stop,
    forget: () => {},
  }
}

const MANAGERS = { linux: systemd, darwin: launchd }

const find = (name, path) =>
  path
    .split(delimiter)
    .map((folder) => join(folder, name))
    .find((file) => existsSync(file))

const usable = (folder) => isAbsolute(folder) && !folder.includes("/node_modules/") && existsSync(folder)

function servicePath(env, saved = "") {
  const current = [...(env.PATH ?? "").split(delimiter), dirname(process.execPath)].filter(usable)
  const path = current.join(delimiter)
  const same = (name) => !find(name, path) || find(name, path) === find(name, saved)
  if (saved && ["codex", "claude", "t3"].every(same)) return saved
  return [...new Set([...current, ...saved.split(delimiter).filter(usable)])].join(delimiter)
}

const samePath = (one, other) => existsSync(one) && existsSync(other) && realpathSync(one) === realpathSync(other)

export function mentionService({ env, sessions, platform = process.platform, uid = process.getuid?.(), wait = sleep }) {
  const folder = resolve(dirname(fileStore(env).file))
  const copy = join(folder, "listener")
  const script = join(copy, "mentions.mjs")
  const settings = join(folder, "listener.json")
  const home = env.HOME || homedir()
  const { DROP_TOKEN: _, ...commandEnv } = env
  const exec = (command, args) => runCommand(command, args, { env: commandEnv, timeout: (STOP_SECONDS + 30) * 1000 })
  const must = async (command, args) => {
    const result = await exec(command, args)
    if (result.code !== 0) throw failure([command, ...args].join(" "), result)
    return result
  }
  const manager = MANAGERS[platform]?.({ exec, must, config: dirname(folder), home, uid, wait })
  const ours = () => Boolean(readText(manager.file)?.includes(manager.mark(script)))

  async function stop() {
    const loaded = await manager.loadedFrom()
    if (!loaded || samePath(loaded, manager.file)) await manager.stop()
  }

  function clear() {
    rmSync(manager.file, { force: true })
    for (const name of [...SCRIPTS, LOG]) rmSync(join(copy, name), { force: true })
    if (existsSync(copy) && !readdirSync(copy).length) rmdirSync(copy)
    return manager.forget()
  }

  async function install() {
    if (!manager) throw new Error("Drop starts the listener by itself only on Linux with systemd and on macOS")
    const first = !existsSync(manager.file)
    const loaded = await manager.loadedFrom()
    const other = !first && !ours() ? manager.file : existsSync(loaded) && !samePath(loaded, manager.file) && loaded
    if (other) throw new Error(`Another listener is already set up in ${other}`)
    const saved = readJson(settings)
    const path = servicePath(env, saved?.path)
    const node = NODE_LINKS.find((link) => samePath(link, process.execPath)) ?? process.execPath
    const files = SCRIPTS.map((name) => [join(copy, name), readText(join(import.meta.dirname, name))])
    const definition = manager.define({
      argv: [node, script, "listen"],
      env: {
        HOME: home,
        ...(env.XDG_CONFIG_HOME ? { XDG_CONFIG_HOME: dirname(folder) } : {}),
        PATH: path,
        DROP_TOKEN: "",
      },
      log: join(copy, LOG),
    })
    const changed = [...files, [manager.file, definition]].filter(([file, text]) => readText(file) !== text)
    const pending = changed.length > 0 || Boolean(saved?.pending)
    writeJson(settings, { path, pending })
    try {
      for (const [file, text] of changed) writePrivate(file, text)
      await manager.start(pending)
    } catch (error) {
      if (first) {
        await stop().catch(() => {})
        await clear()
      }
      throw error
    }
    writeJson(settings, { path })
  }

  async function uninstall() {
    if (!manager || !ours()) return false
    await stop()
    await clear()
    return true
  }

  return {
    reconcile: ({ choice, verify } = {}) =>
      withLock(`${copy}.lock`, async () => {
        const saved = readJson(settings)
        const off = choice ? choice === "off" : Boolean(saved?.off)
        if (choice) writeJson(settings, { ...saved, off })
        const last = !sessions().length
        if (off || last) {
          const removed = await uninstall()
          if (last && off) writeJson(settings, { off })
          else if (last) rmSync(settings, { force: true })
          return { state: off ? "off" : "idle", removed }
        }
        if (verify) {
          await verify()
          await install()
        }
        return { state: "on" }
      }),
  }
}
