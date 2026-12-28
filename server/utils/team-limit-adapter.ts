import type { DBTransactionAdapter } from "better-auth/adapters"
import type { drizzleAdapter } from "better-auth/adapters/drizzle"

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
      if (input.model !== "user" || input.where?.[0]?.operator !== "in") return adapter.findMany<T>(input)
      const { findTeamUsers } = await import("./team-limit-queries")
      return findTeamUsers<T>(adapter, input)
    },
    async create(input) {
      try {
        return await adapter.create(input)
      } catch (error) {
        if (input.model === "invitation" || input.model === "member") {
          const { rethrowTeamLimit } = await import("./team-limit-queries")
          rethrowTeamLimit(error, input.model)
        }
        throw error
      }
    },
  }
}
