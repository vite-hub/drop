import { asc, inArray, sql } from "drizzle-orm"
import { db } from "vite-hub/database"
import type { OperationContext } from "vite-hub/operations"
import { TEAM_DROP } from "#shared/share"
import { commentFieldSchemas, organization } from "../databases/default/index"
import { storeTeamCommentFields } from "./comment-fields"
import { consoleAccount } from "./console-account"
import { identityOf } from "./identity"
import { runsTeam, settingsRole, teamsEnabled } from "./teams"

export async function editsCommentFields(userId: string) {
  const who = await identityOf(userId)
  return Object.keys(who?.teams ?? {}).some((team) => runsTeam(team, who))
}

async function editor(user: OperationContext["user"]) {
  const account = user && (await consoleAccount(user))
  return account ? identityOf(account.id) : null
}

async function teamsOfEditor(user: OperationContext["user"]) {
  const who = await editor(user)
  if (who && settingsRole(TEAM_DROP, who) === "admin") return { who, teams: [{ id: TEAM_DROP, name: null }] }
  if (!who || !teamsEnabled()) return { who, teams: [] }
  const runs = Object.keys(who.teams ?? {}).filter((team) => runsTeam(team, who))
  const teams = await db
    .select({ id: organization.id, name: organization.name })
    .from(organization)
    .where(
      who.role === "admin"
        ? undefined
        : inArray(organization.id, sql`(SELECT value FROM json_each(${JSON.stringify(runs)}))`),
    )
    .orderBy(asc(organization.name))
  return { who, teams }
}

export async function readEditableCommentFields(user: OperationContext["user"]) {
  const { teams } = await teamsOfEditor(user)
  const saved = teams.length
    ? await db
        .select()
        .from(commentFieldSchemas)
        .where(
          inArray(
            commentFieldSchemas.teamId,
            sql`(SELECT value FROM json_each(${JSON.stringify(teams.map((team) => team.id))}))`,
          ),
        )
    : []
  const schemas = new Map(saved.map((row) => [row.teamId, row.schema]))
  return { teams: teams.map((team) => ({ ...team, schema: schemas.get(team.id) ?? null })) }
}

export async function writeCommentFields(user: OperationContext["user"], teamId: string, input: unknown) {
  const { who, teams } = await teamsOfEditor(user)
  if (!who || !teams.some((team) => team.id === teamId))
    throw Object.assign(new Error("Only the team's owners and admins set its comment fields."), {
      code: "COMMENT_FIELDS_FORBIDDEN",
      status: 403,
    })
  const saved = await storeTeamCommentFields(teamId, who.userId, input)
  if (saved.issue) {
    const [root, field] = saved.issue.path?.map((item) => String(item.key)) ?? []
    throw Object.assign(new Error(saved.issue.message), {
      code: "COMMENT_FIELDS_INVALID",
      status: 400,
      details: { message: saved.issue.message, ...(root === "properties" && field !== undefined ? { field } : {}) },
    })
  }
  return { schema: saved.schema }
}
