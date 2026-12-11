import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { request } from "playwright"

const { DROP_URL, DROP_SHOTS_DIR } = process.env
if (!DROP_URL || !DROP_SHOTS_DIR) throw new Error("Use `pnpm shots` to start a disposable Drop fixture.")
export const origin = new URL(DROP_URL)
if (origin.origin !== DROP_URL || origin.hostname !== "127.0.0.1")
  throw new Error("The shots fixture must use loopback.")

export const statePath = join(DROP_SHOTS_DIR, "seed.json")
export const FACE_HOST = "https://faces.drop-shots.test"
export const PASSWORD = "drop-shots-password"

export async function session() {
  const context = await request.newContext({ baseURL: origin.origin, extraHTTPHeaders: { origin: origin.origin } })
  const api = async (path, body, method = body ? "POST" : "GET") => {
    for (let attempt = 0; ; attempt++) {
      const response = await context.fetch(path, { method, ...(body ? { data: body } : {}) })
      const text = await response.text()
      if (response.status() === 429 && attempt < 10) {
        await sleep(3000)
        continue
      }
      if (!response.ok()) throw new Error(`${method} ${path} answered ${response.status()}: ${text.slice(0, 300)}`)
      return text ? JSON.parse(text) : null
    }
  }
  return { context, api }
}
