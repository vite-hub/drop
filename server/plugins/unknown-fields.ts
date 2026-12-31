import { definePlugin } from "nitro"
import * as v from "valibot"

export default definePlugin(() => {
  v.setSpecificMessage(v.strictObject, (issue) =>
    issue.expected === "never" ? `Unknown field ${issue.received}. Remove it and try again.` : issue.message,
  )
})
