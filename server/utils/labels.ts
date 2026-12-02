import { and, eq, inArray, sql } from "drizzle-orm"
import type { H3Event } from "h3"
import { HTTPError } from "h3"
import * as v from "valibot"
import { chunkParameters, db } from "vite-hub/database"
import { linkedDropId } from "#shared/links"
import type { DropLabel } from "#shared/types"
import { dropLabels, drops } from "../databases/default/index"
import type { DropRow } from "./drops/types"

export const MISC_KEY = "MISC"
const MISC_COLOR = "#6b7280"
const KEY_PATTERN = /^[A-Z]{4}$/
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/

const iconUrl = v.pipe(v.string(), v.maxLength(500), v.regex(/^https:\/\/\S+$/, "icon must be an https URL."))

export const LabelFields = {
  name: v.pipe(v.string(), v.minLength(1), v.maxLength(80)),
  color: v.pipe(v.string(), v.regex(COLOR_PATTERN, "color must look like #1a2b3c.")),
  icon: iconUrl,
  description: v.pipe(v.string(), v.maxLength(300)),
}

export const LabelInput = v.pipe(
  v.object({
    key: v.optional(
      v.pipe(
        v.string(),
        v.regex(/^[A-Za-z]{4}$/, "key is 4 letters."),
        v.description(
          "Four letters that name the project in drop IDs, like VHUB for VHUB-58. Only used when this project has no label yet; chosen once and never changed after. Leave it out to derive it from the project name.",
        ),
      ),
    ),
    name: v.optional(
      v.pipe(LabelFields.name, v.description("The project's display name. Updates the label's name on every publish.")),
    ),
    color: v.optional(
      v.pipe(LabelFields.color, v.description("The project's color as #rrggbb. Updates the label's color.")),
    ),
    icon: v.optional(
      v.pipe(LabelFields.icon, v.description("An https image URL for the project's icon. Updates the label's icon.")),
    ),
    description: v.optional(
      v.pipe(
        LabelFields.description,
        v.description("A sentence on what the project is. Updates the label's description."),
      ),
    ),
  }),
  v.description(
    "The T3 Code project this drop belongs to, which gives it an ID like VHUB-58: a four-letter label for the project and a number that is never reused. The project itself comes from agent.session.project; with none, the drop takes the MISC label. The first publish from a project creates its label (key from label.key, else derived from the project name; color, name, icon and description from here, else defaults). Later publishes update name, color, icon and description so they follow the project; the key never changes. New versions of a drop keep its ID. Links to other drops and folders take no ID.",
  ),
)
export type LabelInput = v.InferOutput<typeof LabelInput>

type LabelRow = typeof dropLabels.$inferSelect

export const labelId = (key: string, number: number) => `${key}-${number}`

function toLabel(row: LabelRow, number: number): DropLabel {
  return {
    id: labelId(row.key, number),
    key: row.key,
    number,
    name: row.name,
    color: row.color,
    icon: row.icon,
    description: row.description,
  }
}

function hue(text: string) {
  let hash = 2166136261
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619)
  return Math.abs(hash) % 360
}

export function hashColor(text: string) {
  const h = hue(text)
  const s = 0.55
  const l = 0.5
  const a = s * Math.min(l, 1 - l)
  const channel = (n: number) => {
    const k = (n + h / 30) % 12
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return `#${[channel(0), channel(8), channel(4)].map((value) => value.toString(16).padStart(2, "0")).join("")}`
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"

export function keyCandidates(name: string): string[] {
  const letters = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
  const base = (letters || "PROJ").slice(0, 4).padEnd(4, "X")
  const out = new Set([base])
  for (const a of ALPHABET) out.add(base.slice(0, 3) + a)
  for (const a of ALPHABET) for (const b of ALPHABET) out.add(base.slice(0, 2) + a + b)
  out.delete(MISC_KEY)
  return [...out]
}

async function ensureMisc(ownerId: string): Promise<LabelRow> {
  await db
    .insert(dropLabels)
    .values({ ownerId, key: MISC_KEY, projectRef: null, name: "Misc", color: MISC_COLOR, locked: true })
    .onConflictDoNothing()
  const [row] = await db
    .select()
    .from(dropLabels)
    .where(and(eq(dropLabels.ownerId, ownerId), eq(dropLabels.key, MISC_KEY)))
  return row!
}

const byProject = (ownerId: string, project: string) =>
  and(
    eq(dropLabels.ownerId, ownerId),
    eq(dropLabels.locked, false),
    sql`(${dropLabels.projectRef} = ${project} OR lower(${dropLabels.name}) = lower(${project}))`,
  )

export async function resolveLabel(
  ownerId: string,
  project: string | undefined,
  input?: LabelInput,
): Promise<LabelRow> {
  const ref = project?.trim()
  if (!ref) return ensureMisc(ownerId)
  const [found] = await db.select().from(dropLabels).where(byProject(ownerId, ref))
  if (found) return syncLabel(found, input)
  const wanted = input?.key?.toUpperCase()
  const candidates = [
    ...(wanted && KEY_PATTERN.test(wanted) && wanted !== MISC_KEY ? [wanted] : []),
    ...keyCandidates(input?.name ?? ref),
  ]
  for (const key of new Set(candidates)) {
    const [created] = await db
      .insert(dropLabels)
      .values({
        ownerId,
        key,
        projectRef: ref,
        name: input?.name ?? ref.slice(0, 80),
        color: (input?.color ?? hashColor(ref)).toLowerCase(),
        icon: input?.icon ?? null,
        description: input?.description ?? null,
      })
      .onConflictDoNothing()
      .returning()
    if (created) return created
    const [raced] = await db.select().from(dropLabels).where(byProject(ownerId, ref))
    if (raced) return syncLabel(raced, input)
  }
  throw new HTTPError({ status: 409, message: "No free label key is left for this project." })
}

async function syncLabel(row: LabelRow, input?: LabelInput): Promise<LabelRow> {
  if (!input || row.locked) return row
  const set: Partial<Pick<LabelRow, "name" | "color" | "icon" | "description">> = {}
  if (input.name !== undefined && input.name !== row.name) set.name = input.name
  if (input.color !== undefined && input.color.toLowerCase() !== row.color) set.color = input.color.toLowerCase()
  if (input.icon !== undefined && input.icon !== row.icon) set.icon = input.icon
  if (input.description !== undefined && input.description !== row.description) set.description = input.description
  if (!Object.keys(set).length) return row
  await db
    .update(dropLabels)
    .set(set)
    .where(and(eq(dropLabels.ownerId, row.ownerId), eq(dropLabels.key, row.key)))
  return { ...row, ...set }
}

export async function nextNumber(ownerId: string, key: string): Promise<number> {
  const [row] = await db
    .update(dropLabels)
    .set({ next: sql`${dropLabels.next} + 1` })
    .where(and(eq(dropLabels.ownerId, ownerId), eq(dropLabels.key, key)))
    .returning({ next: dropLabels.next })
  if (!row) throw new HTTPError({ status: 500, message: "The label disappeared." })
  return row.next - 1
}

export type NewLabel = { labelKey: string; labelNumber: number }
export type Labeler = (ownerId: string) => Promise<NewLabel>

export function labeler(project: string | undefined, input?: LabelInput): Labeler {
  return async (ownerId) => {
    const label = await resolveLabel(ownerId, project, input)
    return { labelKey: label.key, labelNumber: await nextNumber(ownerId, label.key) }
  }
}

type Labelled = Pick<DropRow, "id" | "ownerId" | "kind" | "siteUrl" | "labelKey" | "labelNumber">

export async function labelsOf(rows: Labelled[], origin?: string): Promise<Map<string, DropLabel>> {
  const source = new Map<string, Pick<Labelled, "ownerId" | "labelKey" | "labelNumber">>()
  const pending = new Map<string, string[]>()
  for (const row of rows) {
    if (row.kind === "link") {
      const target = row.siteUrl && origin ? linkedDropId(row.siteUrl, origin) : null
      if (target) pending.set(target, [...(pending.get(target) ?? []), row.id])
    } else if (row.labelKey && row.labelNumber != null) source.set(row.id, row)
  }
  const ids = [...pending.keys()].filter((id) => !source.has(id))
  for (const chunk of chunkParameters(ids, { reserved: 10 }))
    for (const target of await db
      .select({ id: drops.id, ownerId: drops.ownerId, labelKey: drops.labelKey, labelNumber: drops.labelNumber })
      .from(drops)
      .where(inArray(drops.id, chunk)))
      if (target.labelKey && target.labelNumber != null)
        for (const id of pending.get(target.id) ?? []) source.set(id, target)
  const keys = new Map<string, Set<string>>()
  for (const item of source.values()) {
    if (!keys.has(item.ownerId)) keys.set(item.ownerId, new Set())
    keys.get(item.ownerId)!.add(item.labelKey!)
  }
  const defs = new Map<string, LabelRow>()
  for (const [ownerId, set] of keys)
    for (const chunk of chunkParameters([...set], { reserved: 10 }))
      for (const label of await db
        .select()
        .from(dropLabels)
        .where(and(eq(dropLabels.ownerId, ownerId), inArray(dropLabels.key, chunk))))
        defs.set(`${ownerId}\0${label.key}`, label)
  const out = new Map<string, DropLabel>()
  for (const [id, item] of source) {
    const def = defs.get(`${item.ownerId}\0${item.labelKey}`)
    if (def) out.set(id, toLabel(def, item.labelNumber!))
  }
  return out
}

export async function withLabels<T extends { id: string; label?: DropLabel | null }>(
  summaries: T[],
  rows: Labelled[],
  event?: H3Event,
): Promise<T[]> {
  if (!summaries.length) return summaries
  const labels = await labelsOf(rows, event?.url.origin)
  return summaries.map((summary) => (labels.has(summary.id) ? { ...summary, label: labels.get(summary.id)! } : summary))
}

export async function ownerLabels(ownerId: string) {
  return db.select().from(dropLabels).where(eq(dropLabels.ownerId, ownerId))
}

export async function patchLabel(
  ownerId: string,
  key: string,
  patch: { name?: string; color?: string; icon?: string | null; description?: string | null },
) {
  const [row] = await db
    .select()
    .from(dropLabels)
    .where(and(eq(dropLabels.ownerId, ownerId), eq(dropLabels.key, key.toUpperCase())))
  if (!row) throw new HTTPError({ status: 404, message: "No such label." })
  const set = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined))
  if (Object.keys(set).length)
    await db
      .update(dropLabels)
      .set(set)
      .where(and(eq(dropLabels.ownerId, ownerId), eq(dropLabels.key, row.key)))
  return { ...row, ...set }
}

export const toLabelSummary = (row: LabelRow) => ({
  key: row.key,
  name: row.name,
  color: row.color,
  icon: row.icon,
  description: row.description,
  locked: row.locked,
  projectRef: row.projectRef,
})
