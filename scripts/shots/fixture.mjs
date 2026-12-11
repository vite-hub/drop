import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { once } from "node:events"
import { mkdtemp, open, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { pathToFileURL } from "node:url"

export const ADMIN_EMAIL = "lea.novak@acme.test"

async function listening(log, signal) {
  const ready = AbortSignal.any([signal, AbortSignal.timeout(60_000)])
  while (true) {
    ready.throwIfAborted()
    const text = await readFile(log, "utf8")
    const match = text.match(/Listening on:\s+(http:\/\/127\.0\.0\.1:\d+)\//)
    if (match) return match[1]
    await sleep(100, undefined, { signal: ready })
  }
}

export async function withFixture(entry, capture) {
  const directory = await mkdtemp(join(tmpdir(), "drop-shots-"))
  const database = pathToFileURL(join(directory, "drop.db")).href
  const log = join(directory, "drop.log")
  const stdout = await open(log, "w")
  const server = spawn(process.execPath, [entry], {
    cwd: directory,
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      NITRO_HOST: "127.0.0.1",
      NITRO_PORT: "0",
      DROP_TEST_SIGNIN: "true",
      DROP_MODE: "team",
      DROP_ADMINS: ADMIN_EMAIL,
      DROP_DATABASE_URL: database,
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    },
    stdio: ["ignore", stdout.fd, "inherit"],
  })
  const closed = new Promise((resolve) => server.once("close", resolve))
  const controller = new AbortController()
  const interrupt = (signal) => controller.abort(new Error(`Interrupted by ${signal}`))
  process.once("SIGINT", interrupt)
  process.once("SIGTERM", interrupt)
  try {
    const url = await Promise.race([
      listening(log, controller.signal),
      once(server, "exit").then(([code]) => {
        throw new Error(`Drop exited before capture (exit ${code})`)
      }),
    ])
    await capture({ DROP_URL: url, DROP_SHOTS_DIR: directory, DROP_DATABASE_URL: database }, controller.signal)
  } catch (error) {
    const text = await readFile(log, "utf8")
    if (text) console.error(text.trimEnd())
    throw error
  } finally {
    process.off("SIGINT", interrupt)
    process.off("SIGTERM", interrupt)
    controller.abort()
    server.kill()
    await closed
    await stdout.close()
    await rm(directory, { recursive: true, force: true })
  }
}
