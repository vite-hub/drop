import * as v from "valibot"
import { defineOperation } from "vite-hub/operations"

export default defineOperation({
  description: "List the teams whose comment fields you may edit, each with its saved fields.",
  kind: "read",
  input: v.strictObject({}),
  async run(_input, { user }) {
    const { readEditableCommentFields } = await import("../../utils/console-comment-fields")
    return readEditableCommentFields(user)
  },
})
