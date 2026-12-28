import type { DBTransactionAdapter } from "better-auth/adapters"
import { APIError } from "better-auth/api"
import { organization } from "better-auth/plugins"

const userBatchSize = 90
const errors = organization().$ERROR_CODES

export async function findTeamUsers<T>(
  adapter: DBTransactionAdapter,
  input: Parameters<DBTransactionAdapter["findMany"]>[0],
) {
  const [where] = input.where ?? []
  if (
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
}

export function rethrowTeamLimit(error: unknown, model: string) {
  let cause: unknown = error
  while (cause instanceof Error) {
    if (
      /^(?:D1_ERROR: )?DROP_TEAM_FULL(?:: SQLITE_CONSTRAINT(?:_TRIGGER| \(extended: SQLITE_CONSTRAINT_TRIGGER\))?)?$/.test(
        cause.message,
      )
    )
      throw APIError.from(
        "FORBIDDEN",
        model === "invitation" ? errors.INVITATION_LIMIT_REACHED : errors.ORGANIZATION_MEMBERSHIP_LIMIT_REACHED,
      )
    cause = cause.cause
  }
}
