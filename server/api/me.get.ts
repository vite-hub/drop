// doctor-disable nuxt/middleware/no-route-middleware-api-security -- public on purpose: signed out, it answers null.
import { eq, inArray } from "drizzle-orm"
import { defineHandler } from "vite-hub/server"
import { useServerEnv } from "vite-hub/env"
import { hostedConsoleUrl, resolvePublicUrl } from "vite-hub/runtime"
import { db } from "vite-hub/database"
import { organization, skillSettings } from "../databases/default/index"
import type { Viewer } from "#shared/types"
import { homeLink } from "../utils/home-link"
import { expiryPolicy } from "../utils/expiry"
import { identify } from "../utils/identity"
import { sharePolicy } from "../utils/share"
import { EVIDENCE, LEGACY_EVIDENCE, SKILL_NAMES } from "../utils/skill-names"
import { billingConfig, runsTeam, teamBilling, teamsEnabled } from "../utils/teams"

function consoleUrl(request: Request, path: string) {
  try {
    const origin = resolvePublicUrl({ request })
    return origin ? hostedConsoleUrl(origin, path) : undefined
  } catch {
    return undefined
  }
}

export default defineHandler(async (event): Promise<Viewer | null> => {
  const who = await identify(event)
  if (!who) return null
  const { mode, publicLinks } = sharePolicy(event)
  const ids = Object.keys(who.teams ?? {})
  const billing = billingConfig(event)
  const [rows, skills, { paid, pastDue }] = await Promise.all([
    ids.length
      ? db
          .select({ id: organization.id, name: organization.name, slug: organization.slug })
          .from(organization)
          .where(inArray(organization.id, ids))
      : [],
    db
      .select({ name: skillSettings.name })
      .from(skillSettings)
      .where(eq(skillSettings.enabled, false))
      .then((disabled) => {
        const off = new Set(disabled.map(({ name }) => (name === LEGACY_EVIDENCE ? EVIDENCE : name)))
        return SKILL_NAMES.filter((name) => !off.has(name)).length
      }),
    billing.enabled ? teamBilling(ids) : { paid: new Set<string>(), pastDue: new Set<string>() },
  ])
  const teams = rows
    .map((item) => ({
      ...item,
      role: who.teams![item.id]!,
      paid: paid.has(item.id),
      pastDue: pastDue.has(item.id),
      fieldsUrl: runsTeam(item.id, who)
        ? consoleUrl(event.req, `/comment-fields?team=${encodeURIComponent(item.id)}`)
        : undefined,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const consoleUsers = who.role === "admin" ? consoleUrl(event.req, "/auth") : undefined
  const home = homeLink(useServerEnv(event).drop)
  return {
    id: who.userId,
    name: who.name,
    username: who.username,
    email: who.email,
    image: who.image,
    role: who.role,
    expiry: expiryPolicy(event),
    mode,
    publicLinks,
    skills,
    ...(consoleUsers ? { consoleUsers } : {}),
    ...(home ? { homeLink: home } : {}),
    ...(teamsEnabled(event) ? { teams } : {}),
    ...(billing.enabled
      ? { billing: { freeMembers: billing.freeMembers, annual: Boolean(billing.annualPriceId) }, paid: paid.size > 0 }
      : {}),
  }
})
