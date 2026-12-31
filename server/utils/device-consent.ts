import type { BetterAuthPlugin } from "better-auth"
import type { DBAdapter } from "better-auth/adapters"

export const deviceTokenLimit = { "/oauth2/token": { window: 60, max: 150 } }

interface DeviceGrant {
  userId: string
  oauthClientId: string
  scope: string | null
  resources: string[] | null
}

async function saveConsent(adapter: DBAdapter, code: DeviceGrant) {
  const where = [
    { field: "clientId", value: code.oauthClientId },
    { field: "userId", value: code.userId },
  ]
  const now = new Date()
  const consent = {
    scopes: code.scope?.split(" ").filter(Boolean) ?? [],
    resources: code.resources ?? undefined,
    updatedAt: now,
  }
  if (await adapter.findOne({ model: "oauthConsent", where }))
    await adapter.update({ model: "oauthConsent", where, update: consent })
  else
    await adapter.create({
      model: "oauthConsent",
      data: { clientId: code.oauthClientId, userId: code.userId, ...consent, createdAt: now },
    })
}

export function deviceConsent() {
  return {
    id: "drop-device-consent",
    init({ adapter }) {
      const consumeOne = adapter.consumeOne
      const consumeWithConsent: DBAdapter["consumeOne"] = async <T>(input: Parameters<DBAdapter["consumeOne"]>[0]) => {
        const record = await consumeOne<T>(input)
        if (input.model === "deviceCode" && record) {
          // SAFETY: consumeOne returns the row for input.model, which the guard narrows to Better Auth’s deviceCode schema.
          const code = record as T & DeviceGrant
          if (code.userId && code.oauthClientId) await saveConsent(adapter, code)
        }
        return record
      }
      return { context: { adapter: { ...adapter, consumeOne: consumeWithConsent } } }
    },
  } satisfies BetterAuthPlugin
}
