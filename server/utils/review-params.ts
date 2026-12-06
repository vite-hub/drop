import { getValidatedRouterParams, type H3Event } from "vite-hub/server"
import * as v from "valibot"

const NumberParams = v.object({
  n: v.pipe(v.string(), v.regex(/^\d{1,9}$/, "Give the comment's number."), v.transform(Number)),
})

export const routeNumber = async (event: H3Event) => (await getValidatedRouterParams(event, NumberParams)).n
