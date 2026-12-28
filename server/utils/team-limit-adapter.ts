import type { DBTransactionAdapter } from "better-auth/adapters"
import type { drizzleAdapter } from "better-auth/adapters/drizzle"
import { APIError } from "better-auth/api"
import { organization } from "better-auth/plugins"

const userBatchSize = 90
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
    async findMany<T>(input: Parameters<DBTransactionAdapter["findMany"]>[0]) {
      const [where] = input.where ?? []
      if (
        input.model !== "user" ||
        input.where?.length !== 1 ||
        where?.field !== "id" ||
        where.operator !== "in" ||
        !Array.isArray(where.value) ||
        where.value.length <= userBatchSize ||
        input.sortBy ||
        input.offset ||
        (input.limit !== 100 && input.limit !== where.value.length)
      )
        return adapter.findMany<T>(input)
      const ids = where.value
      const pages = []
      for (let start = 0; start < ids.length; start += userBatchSize)
        pages.push(
          adapter.findMany<T>({
            ...input,
            limit: userBatchSize,
            where: [{ ...where, value: ids.slice(start, start + userBatchSize) }],
          }),
        )
      const users: T[] = []
      return users.concat(...(await Promise.all(pages)))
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
