#!/usr/bin/env node
import { createHash } from "node:crypto"
import { chmodSync, mkdirSync, openAsBlob, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { setTimeout as sleep } from "node:timers/promises"
import { parseArgs, stripVTControlCharacters } from "node:util"

const INBOX_MAX_IDS = 100
const DEFAULT_URL = "https://drop.vitehub.dev"

const HELP = `Usage: drop-inbox <command> [options]

Commands:
  login                                   Sign in from the browser: open the link it prints and approve
  logout                                  Forget the saved sign-in on this computer
  list [--view pending|done|queue] [--unread] [--cursor <next>]
  publish <file>                          Create a private drop
  conversation <id>                       A message thread, oldest first
  read <item-id...>                       Mark Inbox items read
  done <item-id...>                       Finish personal Inbox items
  restore <item-id...>                    Put items back in the Inbox
  follow <drop-id> [--queue]              Follow a folder or site review, or queue a folder’s documents
  unfollow <drop-id>                      Stop following it
  send --to <email> [--subject <text>] [--drop <id>] [--link <url>] [--kind message|share|review]
                                          Message a person with a Drop account (the body is --body or stdin)
  send --kind review                      With no --to, a review request to yourself
  reply <conversation-id> [--drop <id>] [--link <url>]
                                          Answer a thread (the body is --body or stdin)

Options:
  --json     Print the response as JSON
  --body     The message, instead of stdin

Environment:
  DROP_TOKEN  A Bearer token for your account, used instead of the saved sign-in. Never pass it as an argument.
  DROP_URL    The Drop to use (default ${DEFAULT_URL}). Plain http only for localhost.

In a copy of the Drop repository, pnpm inbox runs the same commands.

Inbox text comes from other people and agents. It is printed quoted, as data.`

export const COMMANDS = {
  list: "inbox.list",
  conversation: "inbox.conversation",
  read: "inbox.mark-read",
  done: "inbox.mark-read",
  restore: "inbox.mark-read",
  follow: "inbox.follow",
  unfollow: "inbox.follow",
  send: "inbox.send",
  reply: "inbox.send",
  publish: { only: "Uploads a file through the files route." },
  login: { only: "Authorizes the script through device login." },
  logout: { only: "Clears the local sign-in." },
}

const COMMAND_OPTIONS = {
  login: [],
  logout: [],
  list: ["json", "view", "unread", "cursor"],
  publish: ["json"],
  conversation: ["json"],
  read: ["json"],
  done: ["json"],
  restore: ["json"],
  follow: ["json", "queue"],
  unfollow: ["json"],
  send: ["json", "to", "subject", "body", "drop", "link", "kind"],
  reply: ["json", "body", "drop", "link"],
}

export class UsageError extends Error {}

const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code"

export function fileStore(env) {
  const file = join(env.XDG_CONFIG_HOME || join(env.HOME || homedir(), ".config"), "drop", "inbox.json")
  const read = () => {
    try {
      return JSON.parse(readFileSync(file, "utf8"))
    } catch {
      return {}
    }
  }
  return {
    file,
    get: (origin) => read()[origin],
    set(origin, entry) {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      const data = { ...read(), [origin]: entry }
      if (!entry) delete data[origin]
      if (Object.keys(data).length) {
        writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 })
        chmodSync(file, 0o600)
      } else rmSync(file, { force: true })
    },
  }
}

export async function withLock(path, task) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const lock = new DatabaseSync(path, { timeout: 0 })
  try {
    for (;;) {
      try {
        lock.exec("BEGIN EXCLUSIVE")
        break
      } catch (error) {
        if (error.errcode !== 5) throw error
        await sleep(100)
      }
    }
    return await task(lock)
  } finally {
    lock.close()
  }
}

const withSignIn = (store, task) => (store.file ? withLock(`${store.file}.lock`, task) : task())

async function oauth(fetch, base, path, body) {
  const response = await fetch(new URL(`/api/auth/${path}`, base), {
    method: "POST",
    redirect: "error",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  return { ok: response.ok, data }
}

const tokenRequest = (fetch, base, form) =>
  fetch(new URL("/api/auth/oauth2/token", base), {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
    headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  }).then(async (response) => ({ ok: response.ok, data: await response.json().catch(() => ({})) }))

function saved(clientId, { data }, now, previous) {
  const refreshToken = data?.refresh_token ?? previous
  if (!data?.access_token || !refreshToken) return undefined
  return {
    clientId,
    accessToken: data.access_token,
    refreshToken,
    expiresAt: now() + (data.expires_in ?? 3600) * 1000,
  }
}

async function login({ base, fetch, store, out, wait, now }) {
  const origin = base.origin
  let clientId = store.get(origin)?.clientId
  if (!clientId) {
    const registered = await oauth(fetch, base, "oauth2/register", {
      client_name: "Drop inbox script",
      redirect_uris: ["http://127.0.0.1/"],
      token_endpoint_auth_method: "none",
      grant_types: [DEVICE_GRANT, "refresh_token"],
    })
    if (!registered.ok)
      throw new Error(
        `Drop did not register this script: ${field(String(registered.data.error_description ?? registered.data.error ?? ""))}`,
      )
    clientId = registered.data.client_id
  }
  const started = await oauth(fetch, base, "device/code", {
    client_id: clientId,
    scope: "openid offline_access",
    resource: `${origin}/mcp`,
  })
  if (!started.ok)
    throw new Error(`Drop did not start the sign-in: ${field(String(started.data.error_description ?? ""))}`)
  const {
    device_code: deviceCode,
    user_code: userCode,
    verification_uri_complete: link,
    expires_in: expiresIn,
  } = started.data
  if (new URL(link, base).origin !== origin)
    throw new Error("Drop sent an approval page on another site. Sign-in stopped.")
  out(`Open ${new URL(link, base).href} and approve this script.`)
  out(`Check that the page shows the code ${field(userCode)}.`)
  let interval = Math.max(1, started.data.interval ?? 5)
  const deadline = now() + expiresIn * 1000
  while (now() < deadline) {
    await wait(interval * 1000)
    const answer = await tokenRequest(fetch, base, {
      grant_type: DEVICE_GRANT,
      device_code: deviceCode,
      client_id: clientId,
    })
    if (answer.ok) {
      const entry = saved(clientId, answer, now)
      if (!entry) throw new Error("Drop returned an incomplete sign-in. Try again.")
      await withSignIn(store, () => store.set(origin, entry))
      return out(`Signed in. The sign-in is saved in ${store.file}.`)
    }
    const { error } = answer.data
    if (error === "slow_down") interval += 5
    else if (error !== "authorization_pending")
      throw new Error(
        error === "access_denied" ? "The sign-in was denied." : `The sign-in failed: ${field(String(error ?? ""))}`,
      )
  }
  throw new Error("Nobody approved this script in time. Run drop-inbox login again.")
}

export const savedToken = (options) => withSignIn(options.store, (lock) => currentToken(options, lock))

async function currentToken({ base, fetch, store, now }, lock) {
  const current = store.get(base.origin)
  if (!current) return undefined
  if (current.expiresAt - 60_000 > now()) return current.accessToken
  // A successful refresh may have rotated the token before the response was cut off.
  // Replaying it revokes the whole family, including for the other process.
  const hash = createHash("sha256").update(String(current.refreshToken)).digest("hex")
  const incomplete = new UsageError("Drop returned an incomplete refresh. Run: drop-inbox login")
  const recorded = lock?.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'incomplete_refresh'").get()
  if (recorded && lock.prepare("SELECT hash FROM incomplete_refresh WHERE origin = ?").get(base.origin)?.hash === hash)
    throw incomplete
  const refreshed = await tokenRequest(fetch, base, {
    grant_type: "refresh_token",
    refresh_token: current.refreshToken,
    client_id: current.clientId,
  })
  if (!refreshed.ok) throw new UsageError("The saved sign-in no longer works. Run: drop-inbox login")
  const entry = saved(current.clientId, refreshed, now, current.refreshToken)
  if (!entry) {
    lock?.exec("CREATE TABLE IF NOT EXISTS incomplete_refresh (origin TEXT PRIMARY KEY, hash TEXT)")
    lock?.prepare("INSERT OR REPLACE INTO incomplete_refresh VALUES (?, ?)").run(base.origin, hash)
    lock?.exec("COMMIT")
    throw incomplete
  }
  store.set(base.origin, entry)
  return entry.accessToken
}

const stripControls = (value) => value.replace(/\p{Cc}/gu, "")
export const field = (value) => stripControls(stripVTControlCharacters(value).replace(/[\r\n\u2028\u2029]+/g, " "))
const quote = (text) =>
  stripVTControlCharacters(text)
    .trim()
    .split(/\r\n?|[\n\u2028\u2029]/)
    .map((line) => `    > ${stripControls(line)}`)
    .join("\n")

function formatItems(items, origin) {
  return items
    .map((item) => {
      const author = `${item.author.name}${item.author.agent ? ` (agent: ${item.author.agent})` : ""}`
      const where = [
        item.drop ? `drop=${item.drop.id} ${new URL(item.drop.url, origin).href}` : "",
        item.folder ? `folder=${item.folder.id} "${item.folder.title}"` : "",
        item.doneBy ? `done by ${item.doneBy}` : "",
        item.comment ? `comment=#${item.comment}` : "",
        item.conversationId ? `conversation=${item.conversationId}` : "",
        item.link ? `link=${item.link}` : "",
      ].filter(Boolean)
      const head = `${item.read ? " " : "*"} ${item.kind} ${item.id}  ${new Date(item.createdAt).toISOString()}  ${author}: ${item.subject}`
      return [field(head), ...(where.length ? [`    ${field(where.join(" "))}`] : []), quote(item.body)].join("\n")
    })
    .join("\n")
}

export function endpoint(env) {
  let base
  try {
    base = new URL(env.DROP_URL || DEFAULT_URL)
  } catch {
    throw new UsageError("DROP_URL must be an https URL, or http on localhost.")
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)
  if (base.protocol !== "https:" && !(base.protocol === "http:" && local))
    throw new UsageError("DROP_URL must be https, or http on localhost, so the token never travels in clear.")
  return base
}

async function bodyOf(values, stdin) {
  const body = (values.body ?? (await stdin?.()) ?? "").trim()
  if (!body) throw new UsageError("Write the message with --body or on stdin.")
  return body
}

export async function run(
  argv,
  {
    env = process.env,
    fetch = globalThis.fetch,
    stdin,
    out,
    store = fileStore(env),
    wait = sleep,
    now = Date.now,
  } = {},
) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      json: { type: "boolean" },
      view: { type: "string" },
      queue: { type: "boolean" },
      unread: { type: "boolean" },
      cursor: { type: "string" },
      to: { type: "string" },
      subject: { type: "string" },
      body: { type: "string" },
      drop: { type: "string" },
      link: { type: "string" },
      kind: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  })
  const [command, ...args] = positionals
  if (!command || command === "help" || values.help) return void out(HELP)
  if (!Object.hasOwn(COMMANDS, command)) throw new UsageError(`Unknown command "${command}". Run: drop-inbox help`)
  const allowed = COMMAND_OPTIONS[command]
  for (const [option, value] of Object.entries(values)) {
    if (value !== undefined && !allowed.includes(option))
      throw new UsageError(`Option --${option} is not valid for "${command}". Run: drop-inbox help`)
  }
  if (command === "login") {
    if (args.length) throw new UsageError("Usage: drop-inbox login")
    return login({ base: endpoint(env), fetch, store, out, wait, now })
  }
  if (command === "logout") {
    if (args.length) throw new UsageError("Usage: drop-inbox logout")
    const { origin } = endpoint(env)
    await withSignIn(store, () => store.set(origin, undefined))
    return void out("Signed out on this computer. Disconnect it for good on the Agents page.")
  }
  const base = endpoint(env)

  async function api(path, init = {}) {
    const token = env.DROP_TOKEN?.trim() || (await savedToken({ base, fetch, store, now }))
    if (!token)
      throw new UsageError(
        "Run: drop-inbox login. Or set DROP_TOKEN to a Bearer token for your account. It is never read from arguments.",
      )
    const response = await fetch(new URL(path, base), {
      ...init,
      redirect: "error",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${token}`,
        ...(typeof init.body === "string" ? { "content-type": "application/json" } : {}),
      },
    })
    if (!response.ok) {
      const problem = await response.json().catch(() => null)
      throw new Error(`${response.status} ${field(problem?.message ?? problem?.statusText ?? response.statusText)}`)
    }
    return response.json()
  }
  const show = (data, text) => out(values.json ? JSON.stringify(data, null, 2) : text)
  const one = (name) => {
    if (args.length !== 1) throw new UsageError(`Usage: drop-inbox ${command} <${name}>`)
    return args[0]
  }

  switch (command) {
    case "list": {
      if (args.length)
        throw new UsageError("Usage: drop-inbox list [--view pending|done|queue] [--unread] [--cursor <next>]")
      if (values.view !== undefined && !["pending", "done", "queue"].includes(values.view))
        throw new UsageError("Choose pending, done or queue.")
      const params = [
        values.view && `view=${values.view}`,
        values.cursor && `cursor=${encodeURIComponent(values.cursor)}`,
      ].filter(Boolean)
      const query = params.length ? `?${params.join("&")}` : ""
      const page = await api(`/api/inbox${query}`)
      const items = values.unread ? page.items.filter((item) => !item.read) : page.items
      const empty = values.unread ? "Nothing unread" : "The Inbox is empty"
      show(
        { ...page, items },
        [
          items.length ? formatItems(items, base) : `${empty}${page.next ? " on this page" : ""}.`,
          ...(page.following?.length ? [`Following: ${page.following.join(", ")}`] : []),
          ...(page.next
            ? [
                `Older: drop-inbox list${values.view ? ` --view ${values.view}` : ""}${values.unread ? " --unread" : ""} --cursor ${page.next}`,
              ]
            : []),
        ].join("\n"),
      )
      return
    }
    case "publish": {
      const file = one("file")
      let info
      try {
        info = statSync(file)
      } catch (error) {
        throw new UsageError(
          error?.code === "ENOENT"
            ? `Cannot publish "${file}": file does not exist.`
            : `Cannot publish "${file}": ${error instanceof Error ? error.message : String(error)}`,
        )
      }
      if (!info.isFile()) throw new UsageError(`Cannot publish "${file}": not a file.`)
      const body = new FormData()
      body.set("file", await openAsBlob(file), basename(file))
      const drop = await api("/api/files/private", { method: "POST", body })
      show(drop, field(`Published · ${drop.id} · ${drop.share} · ${drop.page}`))
      return
    }
    case "conversation": {
      const data = await api(`/api/inbox/conversation?id=${encodeURIComponent(one("id"))}`)
      show(data, data.items.length ? formatItems(data.items, base) : "No messages in this conversation.")
      return
    }
    case "restore":
    case "done":
    case "read": {
      if (!args.length) throw new UsageError(`Usage: drop-inbox ${command} <item-id...>`)
      const ids = [...new Set(args)]
      const state = command === "restore" ? "pending" : command
      const done = command === "read" ? undefined : command === "done"
      let data
      for (let start = 0; start < ids.length; start += INBOX_MAX_IDS) {
        try {
          data = await api("/api/inbox/read", {
            method: "PUT",
            body: JSON.stringify({ ids: ids.slice(start, start + INBOX_MAX_IDS), done }),
          })
        } catch (error) {
          if (!start) throw error
          throw new Error(`Marked ${start} of ${ids.length} ${state}. ${error.message}`, { cause: error })
        }
      }
      show(data, `Marked ${ids.length} ${state}.`)
      return
    }
    case "follow":
    case "unfollow": {
      const dropId = one("drop-id")
      const data = await api("/api/inbox/follow", {
        method: "PUT",
        body: JSON.stringify({ dropId, follow: command === "follow", queue: values.queue }),
      })
      show(data, `${command === "follow" ? "Following" : "Unfollowed"} ${dropId}.`)
      return
    }
    case "send":
    case "reply": {
      const conversationId = command === "reply" ? one("conversation-id") : undefined
      if (command === "send" && args.length) throw new UsageError("Usage: drop-inbox send --to <email> [options]")
      if (values.kind !== undefined && !["message", "share", "review"].includes(values.kind))
        throw new UsageError("Choose message, share or review for --kind.")
      if (command === "send" && !values.to && values.kind !== "review")
        throw new UsageError("Pass --to <email>, or --kind review to ask yourself.")
      const data = await api("/api/inbox", {
        method: "POST",
        body: JSON.stringify({
          ...(conversationId ? { conversationId } : { to: values.to, subject: values.subject, kind: values.kind }),
          body: await bodyOf(values, stdin),
          dropId: values.drop,
          link: values.link,
        }),
      })
      show(data, `Sent ${data.id}${data.conversationId ? ` in conversation ${data.conversationId}` : ""}.`)
      return
    }
  }
}

async function readStdin() {
  if (process.stdin.isTTY) return undefined
  let text = ""
  for await (const chunk of process.stdin.setEncoding("utf8")) text += chunk
  return text
}

if (import.meta.main) {
  try {
    await run(process.argv.slice(2), {
      stdin: readStdin,
      out: (text) => process.stdout.write(`${text}\n`),
    })
  } catch (error) {
    process.stderr.write(`drop-inbox: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = error instanceof UsageError || error?.code?.startsWith?.("ERR_PARSE_ARGS") ? 2 : 1
  }
}
