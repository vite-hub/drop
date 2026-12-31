import * as v from "valibot"

export function toolInput<const T extends v.ObjectEntries>(entries: T) {
  return v.strictObject(entries, (issue) =>
    issue.expected === "never" ? `Unknown field ${issue.received}. Remove it and try again.` : issue.message,
  )
}
