import type { DBTransactionAdapter } from "better-auth/adapters"

const userBatchSize = 90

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
