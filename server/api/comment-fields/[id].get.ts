import { defineHandler } from "vite-hub/server"
import { readTeamCommentFields } from "../../utils/comment-fields"
import { requireIdentity } from "../../utils/identity"
import { routeId } from "../../utils/params"

export default defineHandler(async (event) =>
  readTeamCommentFields(event, await requireIdentity(event), await routeId(event)),
)
