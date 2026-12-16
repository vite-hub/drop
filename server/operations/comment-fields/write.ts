import * as v from "valibot"
import { defineOperation } from "vite-hub/operations"

export default defineOperation({
  description: "Save the fields a team asks for on each site comment, or remove them with a null schema.",
  kind: "write",
  input: v.strictObject({ team: v.string(), schema: v.unknown() }),
  async run({ team, schema }, { user }) {
    const { writeCommentFields } = await import("../../utils/console-comment-fields")
    return writeCommentFields(user, team, schema)
  },
})
