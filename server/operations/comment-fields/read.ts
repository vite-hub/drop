import * as v from "valibot"
import { defineOperation } from "vite-hub/operations"

export default defineOperation({
  description: "List the teams whose comment fields you may edit, each with its saved fields.",
  kind: "read",
  mcp: { catalog: true },
  input: v.strictObject({}),
  async run(_input, { app }) {
    const { readEditableCommentFields } = await import("../../utils/console-comment-fields")
    return readEditableCommentFields(app.user)
  },
})
