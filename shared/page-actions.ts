import * as v from "valibot"

const MAX_PAGE_ACTIONS = 12
export const MAX_PAGE_PROMPT = 2000

export const PageActionId = v.pipe(v.string(), v.maxLength(40), v.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/))

const words = (max: number) => v.pipe(v.string(), v.regex(/\S/), v.maxLength(max))
const PageAction = v.object({ id: PageActionId, label: words(60), prompt: words(MAX_PAGE_PROMPT) })

export type PageAction = v.InferOutput<typeof PageAction>

export const PageActionsInput = v.pipe(
  v.array(PageAction),
  v.maxLength(MAX_PAGE_ACTIONS),
  v.description(
    "HTML drops you own, admins only: up to 12 buttons the page offers its owner. Each has an id (lowercase words and dashes), a label, and the prompt a press sends privately to the session responsible for the drop. The page posts only the id. Each version declares its own: one published without actions has none.",
  ),
)
