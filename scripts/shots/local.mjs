import { setTimeout as sleep } from "node:timers/promises"
import { request } from "playwright"

export const origin = new URL(process.env.DROP_URL ?? "http://127.0.0.1:4517")
if (!["127.0.0.1", "localhost"].includes(origin.hostname)) {
  console.error(
    `DROP_URL must be a local Drop (localhost or 127.0.0.1), not ${origin.href}: the shots sign up demo accounts.`,
  )
  process.exit(1)
}

export const statePath = new URL("../../.cache/shots/seed.json", import.meta.url).pathname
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
