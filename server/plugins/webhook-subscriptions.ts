import { definePlugin } from "nitro"
import { H3Event } from "vite-hub/server"
import { configureMemberSubscriptions, memberEndpointHosts } from "vite-hub/webhooks"
import { activityTypeOf } from "#shared/webhook-config"
import { afterResponse } from "../utils/logs"
import { installationHosts } from "../utils/webhook-hosts"

const READS = new Set(["GET", "HEAD", "OPTIONS"])

export default definePlugin((app) => {
  configureMemberSubscriptions({
    authorize: async (request) => (await import("../utils/webhook-subscriptions")).authorizeMemberRequest(request),
    get trustedHosts() {
      return [...new Set([...installationHosts(), ...memberEndpointHosts])]
    },
    events: {
      matches: (name) => activityTypeOf(name) !== null,
      endpoints: async (event) => (await import("../utils/webhook-subscriptions")).endpointsOf(event.data),
    },
  })
  app.hooks!.hook("response", (response, event) => {
    if (READS.has(event.req.method) || response.status >= 500 || !installationHosts().length) return
    void afterResponse(
      event instanceof H3Event ? event : new H3Event(event.req),
      import("../utils/activity-events").then(({ publishActivity }) => publishActivity()),
      "activity-events",
    )
  })
})
