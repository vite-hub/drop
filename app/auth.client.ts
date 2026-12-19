import { oauthDeviceAuthorizationClient, oauthProviderClient } from "@better-auth/oauth-provider/client"
import { stripeClient } from "@better-auth/stripe/client"
import { organizationClient } from "better-auth/client/plugins"
import { defineAuthClient } from "vite-hub/auth/vue"

export default defineAuthClient({
  plugins: [
    oauthProviderClient(),
    oauthDeviceAuthorizationClient(),
    organizationClient(),
    stripeClient({ subscription: true }),
  ],
})
