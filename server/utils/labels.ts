import { avatar } from "unlogo"
import { and, between, eq, inArray, notExists, sql } from "drizzle-orm"
import { HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { chunkParameters, db } from "vite-hub/database"
import type { DropLabel } from "#shared/types"
import { base64, hex, sha256 } from "#shared/utils/bytes"
import { dropLabels } from "../databases/default/index"
import type { DropRow } from "./drops/types"

const GENERAL_KEY = "PERS"
const LEGACY_GENERAL_KEY = "MISC"
const GENERAL_NAME = "Personal"
const GENERAL_COLOR = "#6b7280"
const KEY_PATTERN = /^[A-Z]{4}$/
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/
const SVG_LIMIT = 8 * 1024
const UPLOAD_SVG_LIMIT = 3 * 1024
const SVG_DATA = "data:image/svg+xml;base64,"
const REPOSITORY_PREFIX = "repo:"

function svgMarkup(value: string): string | undefined {
  if (value.startsWith("<")) return value
  const data = /^data:image\/svg\+xml(?:;charset=utf-8)?(;base64)?,(.*)$/is.exec(value)
  if (!data) return undefined
  try {
    return data[1]
      ? new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(data[2]!), (char) => char.charCodeAt(0)))
      : decodeURIComponent(data[2]!)
  } catch {
    return undefined
  }
}

function toIcon(value: string): string | undefined {
  if (/^https:\/\/\S+$/.test(value)) return value.length <= 500 ? value : undefined
  const svg = svgMarkup(value)?.trim()
  if (!svg || !/^(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(svg) || /<script|\son[a-z]+\s*=|javascript:/i.test(svg))
    return undefined
  const bytes = new TextEncoder().encode(svg)
  return bytes.length <= SVG_LIMIT ? SVG_DATA + base64(bytes) : undefined
}

const icon = v.pipe(
  v.string(),
  v.rawTransform(({ dataset, addIssue, NEVER }) => {
    const out = toIcon(dataset.value.trim())
    if (out) return out
    addIssue({ message: `icon must be an https URL or an SVG logo of at most ${SVG_LIMIT / 1024} KB.` })
    return NEVER
  }),
)

export function checkUploadLabelIcon(normalized: string | undefined) {
  if (normalized?.startsWith(SVG_DATA) && normalized.length - SVG_DATA.length > (UPLOAD_SVG_LIMIT / 3) * 4)
    throw new HTTPError({ status: 400, message: "An SVG logo for a file or archive upload URL must be at most 3 KB." })
}

export const LabelFields = {
  name: v.pipe(v.string(), v.minLength(1), v.maxLength(80)),
  color: v.pipe(v.string(), v.regex(COLOR_PATTERN, "color must look like #1a2b3c.")),
  icon,
  description: v.pipe(v.string(), v.maxLength(300)),
}

export const LabelInput = v.pipe(
  v.object({
    key: v.optional(
      v.pipe(
        v.string(),
        v.regex(/^[A-Za-z]{4}$/, "key is 4 letters."),
        v.description(
          "Four letters that name the project in drop IDs, like VHUB for VHUB-58. Only used when this project has no label yet; chosen once and never changed after. Leave it out to derive it from the project's name.",
        ),
      ),
    ),
    name: v.optional(
      v.pipe(
        LabelFields.name,
        v.description(
          "The project's display name, as the agent's host app shows it. Updates the label's name on every publish.",
        ),
      ),
    ),
    color: v.optional(
      v.pipe(LabelFields.color, v.description("The project's color as #rrggbb. Updates the label's color.")),
    ),
    icon: v.optional(
      v.pipe(
        LabelFields.icon,
        v.description(
          "The project's logo: its SVG (markup or a data:image/svg+xml URL, at most 8 KB, or 3 KB when requesting a file or archive upload URL), or an https image URL. Without one, a GitHub repository's label shows its owner's avatar and any other label the name's first letter. Updates the label's icon.",
        ),
      ),
    ),
    description: v.optional(
      v.pipe(
        LabelFields.description,
        v.description("A sentence on what the project is. Updates the label's description."),
      ),
    ),
  }),
  v.description(
    "The code project this drop belongs to, which gives it an ID like VHUB-58: a four-letter label for the project and a number that is never reused. The project is agent.session.repository, the project's git repository; a drop from a project with no repository (planning, trips, a queue) or from no project takes the general label, PERS (Personal). The first publish from a project creates its label (key from label.key, else derived from the project's name; color, name, icon and description from here, else defaults). Later publishes update name, color, icon and description so they follow the project; the key never changes. New versions of a drop keep its ID. Links to other drops and folders take no ID.",
  ),
)
export type LabelInput = v.InferOutput<typeof LabelInput>

type LabelRow = typeof dropLabels.$inferSelect

export const labelId = (key: string, number: number) => `${key}-${number}`

function iconOf(row: LabelRow) {
  if (row.icon) return row.icon
  const owner = /^repo:(?:github\.com\/)?([a-z\d][a-z\d-]*)\/[\w.-]+$/.exec(row.projectRef ?? "")?.[1]
  return owner ? avatar(owner) : null
}

function toLabel(row: LabelRow, number: number, definitionId: string): DropLabel {
  return {
    id: labelId(row.key, number),
    definitionId,
    key: row.key,
    number,
    name: row.name,
    color: row.color,
    icon: iconOf(row),
    description: row.description,
  }
}

function hue(text: string) {
  let hash = 2166136261
  for (const char of text) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619)
  return Math.abs(hash) % 360
}

function hashColor(text: string) {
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

function keyCandidates(name: string, wanted?: string) {
  const letters = lastSegment(name)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
  const base = (letters || "PROJ").slice(0, 4).padEnd(4, "X")
  const out = new Set<string>()
  if (wanted && KEY_PATTERN.test(wanted)) out.add(wanted)
  out.add(base)
  for (const a of ALPHABET) out.add(base.slice(0, 3) + a)
  for (const a of ALPHABET) for (const b of ALPHABET) out.add(base.slice(0, 2) + a + b)
  out.delete(GENERAL_KEY)
  out.delete(LEGACY_GENERAL_KEY)
  return out
}

const lastSegment = (name: string) =>
  name
    .split("/")
    .map((part) => part.trim())
    .findLast(Boolean) ?? name

function repositoryRef(repository: string | undefined) {
  let ref = repository?.trim()
  if (!ref) return undefined
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(ref)) {
    const url = URL.parse(ref)
    if (!url?.host) return undefined
    ref = url.host + url.pathname
  } else {
    ref = ref.replace(/^[^@/]+@([^:/]+):/, "$1/")
  }
  ref = ref
    .toLowerCase()
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
  return ref || undefined
}

async function ensureGeneral(ownerId: string): Promise<LabelRow> {
  for (const key of [GENERAL_KEY, LEGACY_GENERAL_KEY]) {
    const [created] = await db
      .insert(dropLabels)
      .values({ ownerId, key, projectRef: null, name: GENERAL_NAME, color: GENERAL_COLOR, locked: true })
      .onConflictDoNothing()
      .returning()
    if (created) return created
    const [row] = await db
      .select()
      .from(dropLabels)
      .where(and(eq(dropLabels.ownerId, ownerId), eq(dropLabels.key, key)))
    if (row?.locked) return row
  }
  throw new HTTPError({ status: 409, message: "No free label key is left for personal drops." })
}

const byProject = (ownerId: string, project: string) =>
  and(eq(dropLabels.ownerId, ownerId), eq(dropLabels.locked, false), eq(dropLabels.projectRef, project))

export type LabelSource = { project?: string; repository?: string }

async function resolveLabel(ownerId: string, source: LabelSource | undefined, input?: LabelInput): Promise<LabelRow> {
  const ref = repositoryRef(source?.repository)
  if (!ref) return ensureGeneral(ownerId)
  const repository = REPOSITORY_PREFIX + ref
  const lookup = () => db.select().from(dropLabels).where(byProject(ownerId, repository))
  const [found] = await lookup()
  if (found) return syncLabel(found, input)
  const project = source?.project?.trim()
  if (project && !project.startsWith(REPOSITORY_PREFIX)) {
    const [adopted] = await db
      .update(dropLabels)
      .set({ projectRef: repository })
      .where(
        and(byProject(ownerId, project), notExists(db.select().from(dropLabels).where(byProject(ownerId, repository)))),
      )
      .returning()
    if (adopted) return syncLabel(adopted, input)
  }
  const name = input?.name ?? project ?? lastSegment(ref)
  const candidates = keyCandidates(name, input?.key?.toUpperCase())
  let conflicts = 0
  for (const key of candidates) {
    const [created] = await db
      .insert(dropLabels)
      .values({
        ownerId,
        key,
        projectRef: repository,
        name: name.slice(0, 80),
        color: (input?.color ?? hashColor(ref)).toLowerCase(),
        icon: input?.icon ?? null,
        description: input?.description ?? null,
      })
      .onConflictDoNothing()
      .returning()
    if (created) return created
    if (++conflicts === 2) {
      const prefix = key.slice(0, 2)
      const occupied = await db
        .select({ key: dropLabels.key })
        .from(dropLabels)
        .where(and(eq(dropLabels.ownerId, ownerId), between(dropLabels.key, prefix + "AA", prefix + "ZZ")))
      for (const row of occupied) candidates.delete(row.key)
    }
    const [raced] = await lookup()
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

async function nextNumber(ownerId: string, key: string): Promise<number> {
  const [row] = await db
    .update(dropLabels)
    .set({ next: sql`${dropLabels.next} + 1` })
    .where(and(eq(dropLabels.ownerId, ownerId), eq(dropLabels.key, key)))
    .returning({ next: dropLabels.next })
  if (!row) throw new HTTPError({ status: 500, message: "The label disappeared." })
  return row.next - 1
}

type NewLabel = { labelKey: string; labelNumber: number }
export type Labeler = (ownerId: string) => Promise<NewLabel>

export function labeler(source: LabelSource | undefined, input?: LabelInput): Labeler {
  return async (ownerId) => {
    const label = await resolveLabel(ownerId, source, input)
    return { labelKey: label.key, labelNumber: await nextNumber(ownerId, label.key) }
  }
}

type Labelled = Pick<DropRow, "id" | "ownerId" | "kind" | "labelKey" | "labelNumber">
const definitionKey = (ownerId: string, key: string) => JSON.stringify([ownerId, key])

export async function syncExistingLabel(row: Labelled, input: LabelInput) {
  if (!row.labelKey) return
  const [label] = await db
    .select()
    .from(dropLabels)
    .where(and(eq(dropLabels.ownerId, row.ownerId), eq(dropLabels.key, row.labelKey)))
  if (label) await syncLabel(label, input)
}

function labelFilters(keys: Map<string, Set<string>>) {
  const owners = [...keys]
  if (owners.length === 1) {
    const [ownerId, set] = owners[0]!
    return chunkParameters([...set], { reserved: 1 }).map((chunk) =>
      and(eq(dropLabels.ownerId, ownerId), inArray(dropLabels.key, chunk)),
    )
  }
  const pairs = owners.flatMap(([ownerId, set]) => [...set].map((key) => sql`(${ownerId}, ${key})`))
  return chunkParameters(pairs, { per: 2 }).map(
    (chunk) => sql`(${dropLabels.ownerId}, ${dropLabels.key}) IN (VALUES ${sql.join(chunk, sql`, `)})`,
  )
}

export async function labelsOf(rows: Labelled[]): Promise<Map<string, DropLabel>> {
  const source = new Map<string, Pick<Labelled, "ownerId" | "labelKey" | "labelNumber">>()
  for (const row of rows) if (row.kind !== "link" && row.labelKey && row.labelNumber != null) source.set(row.id, row)
  const keys = new Map<string, Set<string>>()
  for (const item of source.values()) {
    if (!keys.has(item.ownerId)) keys.set(item.ownerId, new Set())
    keys.get(item.ownerId)!.add(item.labelKey!)
  }
  const defs = new Map<string, LabelRow>()
  const batches = await Promise.all(labelFilters(keys).map((filter) => db.select().from(dropLabels).where(filter)))
  for (const batch of batches) for (const label of batch) defs.set(definitionKey(label.ownerId, label.key), label)
  const identities = new Map(
    await Promise.all(
      [...defs.keys()].map(async (key) => [key, hex(await sha256(new TextEncoder().encode(key)))] as const),
    ),
  )
  const out = new Map<string, DropLabel>()
  for (const [id, item] of source) {
    const key = definitionKey(item.ownerId, item.labelKey!)
    const def = defs.get(key)
    if (def) out.set(id, toLabel(def, item.labelNumber!, identities.get(key)!))
  }
  return out
}

export async function withLabels<T extends { id: string; label?: DropLabel | null }>(
  summaries: T[],
  rows: Labelled[],
): Promise<T[]> {
  if (!summaries.length) return summaries
  const labels = await labelsOf(rows)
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
  icon: iconOf(row),
  description: row.description,
  locked: row.locked,
  projectRef: row.projectRef?.startsWith(REPOSITORY_PREFIX)
    ? row.projectRef.slice(REPOSITORY_PREFIX.length)
    : row.projectRef,
})
