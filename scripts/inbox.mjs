#!/usr/bin/env node
import { openAsBlob } from "node:fs"
import { basename } from "node:path"
import { parseArgs, stripVTControlCharacters } from "node:util"

const DEFAULT_URL = "https://drop.vitehub.dev"

const HELP = `Usage: node scripts/inbox.mjs <command> [options]

Commands:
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
  DROP_TOKEN  A Bearer token for your account (required). Never pass it as an argument.
  DROP_URL    The Drop to use (default ${DEFAULT_URL}). Plain http only for localhost.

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
  publish: null,
}

class UsageError extends Error {}

const stripControls = (value) => value.replace(/\p{Cc}/gu, "")
const field = (value) => stripControls(stripVTControlCharacters(value).replace(/[\r\n\u2028\u2029]+/g, " "))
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

function endpoint(env) {
  const base = new URL(env.DROP_URL || DEFAULT_URL)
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

export async function run(argv, { env = process.env, fetch = globalThis.fetch, stdin, out } = {}) {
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
  if (!Object.hasOwn(COMMANDS, command)) throw new UsageError(`Unknown command "${command}". Run: inbox help`)
  const base = endpoint(env)
  const token = env.DROP_TOKEN?.trim()
  if (!token)
    throw new UsageError("Set DROP_TOKEN to a Bearer token for your account. It is never read from arguments.")

  async function api(path, init = {}) {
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
    if (args.length !== 1) throw new UsageError(`Usage: inbox ${command} <${name}>`)
    return args[0]
  }

  switch (command) {
    case "list": {
      if (values.view && !["pending", "done", "queue"].includes(values.view))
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
                `Older: inbox list${values.view ? ` --view ${values.view}` : ""}${values.unread ? " --unread" : ""} --cursor ${page.next}`,
              ]
            : []),
        ].join("\n"),
      )
      return
    }
    case "publish": {
      const file = one("file")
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
      if (!args.length) throw new UsageError(`Usage: inbox ${command} <item-id...>`)
      const ids = [...new Set(args)]
      const data = await api("/api/inbox/read", {
        method: "PUT",
        body: JSON.stringify({ ids, done: command === "read" ? undefined : command === "done" }),
      })
      show(data, `Marked ${ids.length} ${command === "restore" ? "pending" : command}.`)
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
      if (command === "send" && args.length) throw new UsageError("Usage: inbox send --to <email> [options]")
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
    process.stderr.write(`inbox: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = error instanceof UsageError || error?.code?.startsWith?.("ERR_PARSE_ARGS") ? 2 : 1
  }
}
