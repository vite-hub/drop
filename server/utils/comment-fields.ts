import { eq, inArray, sql } from "drizzle-orm"
import * as v from "valibot"
import { db } from "vite-hub/database"
import { useServerEnv } from "vite-hub/env"
import { checkForm, formFields } from "vite-hub/forms"
import { type H3Event, HTTPError } from "vite-hub/server"
import { MAX_FIELD_TEXT } from "#shared/comment-field-limits.js"
import { type CommentFields, CommentFieldsSchema, commentFieldsProblem, type FieldValues } from "#shared/comment-fields"
import { TEAM_DROP } from "#shared/share"
import { commentFieldSchemas, organization } from "../databases/default/index"
import { privateNote } from "./drops/access"
import type { DropRow } from "./drops/types"
import type { Identity } from "./identity"
import { settingsRole, settingsTeam } from "./teams"

type Placed = Pick<DropRow, "id" | "siteUrl" | "teamFolder" | "teamId" | "ancestors" | "role">

function fieldsTeam(row: Placed, event?: H3Event, origin?: string) {
  if (privateNote(row)) return null
  const team = settingsTeam(row, event)
  if (team !== TEAM_DROP) return team
  const scope = useServerEnv(event)
    .drop.commentFieldScope.split(/,(?!\d*\})|[\r\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
  if (!scope.length || scope.includes(row.id) || row.ancestors?.some((folder) => scope.includes(folder.id))) return team
  const address = origin ?? row.siteUrl
  return address && scope.some((item) => item.includes("://") && new URLPattern(item).test(address)) ? team : null
}

async function schemaOf(teamId: string) {
  const [row] = await db.select().from(commentFieldSchemas).where(eq(commentFieldSchemas.teamId, teamId)).limit(1)
  return row?.schema ?? null
}

export async function commentFieldsFor(row: Placed, event?: H3Event, origin?: string) {
  const team = fieldsTeam(row, event, origin)
  return team ? schemaOf(team) : null
}

export async function commentFieldsOfTeams(rows: Placed[], event?: H3Event, origin?: string) {
  const teams = rows.map((row) => fieldsTeam(row, event, origin))
  const ids = [...new Set(teams.filter((team) => team !== null))]
  if (!ids.length) return teams.map(() => null)
  const found = await db
    .select()
    .from(commentFieldSchemas)
    .where(inArray(commentFieldSchemas.teamId, sql`(SELECT value FROM json_each(${JSON.stringify(ids)}))`))
  const byTeam = new Map(found.map((row) => [row.teamId, row.schema]))
  return teams.map((team) => (team && byTeam.get(team)) || null)
}

export async function readTeamCommentFields(event: H3Event, who: Identity, teamId: string) {
  if (!settingsRole(teamId, who, event)) throw new HTTPError({ status: 404, statusText: "No such team." })
  return { schema: await schemaOf(teamId) }
}

export async function setTeamCommentFields(event: H3Event, who: Identity, teamId: string, input: unknown) {
  if ((settingsRole(teamId, who, event) ?? "member") === "member")
    throw new HTTPError({
      status: 403,
      statusText:
        teamId === TEAM_DROP
          ? "Only this Drop's admins set its comment fields."
          : "Only the team's owners and admins set its comment fields.",
    })
  const saved = await storeTeamCommentFields(teamId, who.userId, input)
  if (saved.issue) throw new HTTPError({ status: 400, statusText: commentFieldsProblem(saved.issue) })
  return { schema: saved.schema }
}

export async function storeTeamCommentFields(teamId: string, userId: string, input: unknown) {
  if (input === null) {
    await db.delete(commentFieldSchemas).where(eq(commentFieldSchemas.teamId, teamId))
    return { schema: null }
  }
  const parsed = v.safeParse(CommentFieldsSchema, input, { abortEarly: true })
  if (!parsed.success) return { issue: parsed.issues[0] }
  if (teamId === TEAM_DROP)
    await db.insert(organization).values({ id: TEAM_DROP, name: "This Drop", slug: "_drop" }).onConflictDoNothing()
  const values = { schema: parsed.output, updatedBy: userId, updatedAt: Date.now() }
  await db
    .insert(commentFieldSchemas)
    .values({ teamId, ...values })
    .onConflictDoUpdate({ target: commentFieldSchemas.teamId, set: values })
  return { schema: parsed.output }
}

function propertySchema(property: CommentFields["properties"][string]) {
  if (property.type === "boolean") return v.pipe(v.boolean(), v.title(property.title))
  if (property.type === "string")
    return property.enum
      ? v.pipe(v.picklist(property.enum), v.title(property.title))
      : v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(MAX_FIELD_TEXT), v.title(property.title))
  return v.pipe(
    property.type === "integer" ? v.pipe(v.number(), v.integer()) : v.number(),
    v.finite(),
    v.minValue(property.minimum ?? -Infinity),
    v.maxValue(property.maximum ?? Infinity),
    v.title(property.title),
  )
}

function formSchema(schema: CommentFields) {
  return v.object(
    Object.fromEntries(
      Object.entries(schema.properties).map(([name, property]) => {
        const value = propertySchema(property)
        return [name, schema.required?.includes(name) ? value : v.optional(value)]
      }),
    ),
  )
}

export async function checkCommentFields(
  site: Placed,
  values: FieldValues | undefined,
  origin?: string,
  event?: H3Event,
) {
  const schema = await commentFieldsFor(site, event, origin)
  if (!schema) return {}
  const form = formSchema(schema)
  const [error, checked] = await checkForm(form, values ?? {})
  if (error) {
    const issue = error.issues[0]
    const field = formFields(form).find(({ name }) => name === issue?.path[0])
    if (!field) throw new HTTPError({ status: 400, statusText: issue?.message ?? error.message })
    const named = `${field.label} (${field.name})`
    throw new HTTPError({
      status: 400,
      statusText: values?.[field.name] === undefined ? `${named} is required.` : `${named}: ${issue!.message}`,
    })
  }
  // SAFETY: every property of the form schema outputs a string, a number or a boolean.
  return Object.fromEntries(Object.entries(checked as FieldValues).map(([name, value]) => [`field.${name}`, value]))
}
