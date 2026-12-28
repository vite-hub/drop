import type { DBTransactionAdapter } from "better-auth/adapters"
import type { drizzleAdapter } from "better-auth/adapters/drizzle"
import { APIError } from "better-auth/api"
import { organization } from "better-auth/plugins"

const errors = organization().$ERROR_CODES

export function teamLimitAdapter(database: ReturnType<typeof drizzleAdapter>): ReturnType<typeof drizzleAdapter> {
  return (options) => {
    const adapter = database(options)
    return {
      ...withLimitErrors(adapter),
      transaction: (callback) => adapter.transaction((transaction) => callback(withLimitErrors(transaction))),
    }
  }
}

function withLimitErrors(adapter: DBTransactionAdapter): DBTransactionAdapter {
  return {
    ...adapter,
    // Better Auth looks up a roster's users with one `id in (...)` query capped at 100 rows, and
    // D1 takes 100 values a query. Ask for every listed user, 90 at a time.
    async findMany(input) {
      const [where] = input.where ?? []
      if (
        input.model !== "user" ||
        input.where?.length !== 1 ||
        where?.operator !== "in" ||
        !Array.isArray(where.value)
      )
        return adapter.findMany(input)
      const ids = where.value as string[]
      const pages = []
      for (let start = 0; start < ids.length; start += 90)
        pages.push(
          adapter.findMany({ ...input, limit: 90, where: [{ ...where, value: ids.slice(start, start + 90) }] }),
        )
      return (await Promise.all(pages)).flat() as never
    },
    async create(input) {
      try {
        return await adapter.create(input)
      } catch (error) {
        if (input.model === "invitation" || input.model === "member") {
          let cause: unknown = error
          while (cause instanceof Error) {
            if (
              /^(?:D1_ERROR: )?DROP_TEAM_FULL(?:: SQLITE_CONSTRAINT(?:_TRIGGER| \(extended: SQLITE_CONSTRAINT_TRIGGER\))?)?$/.test(
                cause.message,
              )
            )
              throw APIError.from(
                "FORBIDDEN",
                input.model === "invitation"
                  ? errors.INVITATION_LIMIT_REACHED
                  : errors.ORGANIZATION_MEMBERSHIP_LIMIT_REACHED,
              )
            cause = cause.cause
          }
        }
        throw error
      }
    },
  }
}
