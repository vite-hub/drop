import { and, eq, inArray, isNull, ne, notExists, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import { USERNAME_LIMIT, usernameFromName } from "#shared/usernames"
import { user } from "../databases/default/index"
import { authRequest } from "./logs"

declare module "h3" {
  interface H3EventContext {
    dropGithubLogin?: string
  }
}

export function rememberGithubLogin(login: string) {
  const event = authRequest.getStore()
  if (event) event.context.dropGithubLogin = login
}

const normalized = sql<string>`lower(${user.username})`

export async function availableUsername(userId: string, value: string) {
  const base = value.toLowerCase()
  for (let first = 1; ; first += 20) {
    const choices = Array.from({ length: 20 }, (_, index) => {
      const n = first + index
      if (n === 1) return base
      const suffix = `-${n}`
      return base.slice(0, USERNAME_LIMIT - suffix.length).replace(/-$/, "") + suffix
    })
    const taken = await db
      .select({ username: normalized })
      .from(user)
      .where(and(ne(user.id, userId), inArray(normalized, choices)))
    const free = choices.find((choice) => !taken.some(({ username }) => username === choice))
    if (free) return free
  }
}

export async function claimUsername(userId: string, value: string, initial = false) {
  const username = value.toLowerCase()
  const conflict = db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(normalized, username), ne(user.id, userId)))
  const [saved] = await db
    .update(user)
    .set({ username })
    .where(and(eq(user.id, userId), initial ? isNull(user.username) : undefined, notExists(conflict)))
    .returning({ username: user.username })
  return saved?.username
}

export async function initializeUsername({ userId, providerId }: { userId: string; providerId: string }) {
  const login = providerId === "github" ? authRequest.getStore()?.context.dropGithubLogin : undefined
  while (true) {
    const [person] = await db
      .select({ name: user.name })
      .from(user)
      .where(and(eq(user.id, userId), isNull(user.username)))
    if (!person) return
    const base = usernameFromName(login || person.name)
    if (await claimUsername(userId, await availableUsername(userId, base), true)) return
  }
}
