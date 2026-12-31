import type { BatchItem } from "drizzle-orm/batch"
import { retainedDropDeletion } from "./quota-deletion"
import { findDrops } from "./drops/query"
import { drainBlobCleanup } from "./drops/write"
import { deliveryHash } from "./delivery"
import { and, desc, eq, gt, inArray, isNull, ne, sql, type SQL } from "drizzle-orm"
import { type H3Event, HTTPError } from "vite-hub/server"
import * as v from "valibot"
import { chunkParameters, db } from "vite-hub/database"
import type { AgentMetadata } from "#shared/agent"
import { choiceAt, questionSeal } from "#shared/poll-results"
import { MAX_COMMENT_IMAGES } from "#shared/schemas"
import type {
  CommentAttachment,
  DropChoice,
  DropDecision,
  DropPick,
  DropPickMessage,
  DropThreadResolution,
  PollVoter,
} from "#shared/types"
import {
  dropPickMessages,
  dropPickResolutions,
  dropPicks,
  drops,
  inboxPickMentions,
  user,
} from "../databases/default/index"
import { nameAgents } from "./agent-mentions"
import {
  actorOf,
  agentOf,
  appendToGroup,
  checkQuestionMentions,
  commentCleanupFor,
  drainCommentCleanup,
  sessionThreadOf,
} from "./comments"
import { permissions } from "./drops/access"
import type { DropRow } from "./drops/types"
import type { Identity } from "./identity"
import { answerImagesById, type CommentImage, deleteImages, imageParent, storeImages } from "./comment-images"
import { MAX_POLLS_MARKDOWN, pollsOf } from "./decision-polls"
import { isAttachment } from "./nodes"
import { notifyInbox } from "./inbox-notices"
import { afterSave } from "./logs"
import { noticeApproval } from "./presence"

export const DecisionsInput = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(MAX_POLLS_MARKDOWN),
  v.description(
    'Questions this version asks people to answer, written as comark-ui ::poll blocks and nothing else, 1 to 10 of them. Each poll needs an #id, its question on the next line, and 2 to 6 options as "- [ ] Option", up to 300 characters each. For long options use short titles that distinguish the choices. Indent a "> detail" line by two spaces for the description (up to 400 characters). For drafts put the exact reply there once, in full, with the title in the reader’s language. Use {recommended} after the one you would pick, multiple when people may pick several, columns=2 to 6 to show the options as a grid of cards, where an option that starts with an image ("- [ ] ![alt](url) Label") is a picture card, note="placeholder" for the box where they write their own answer or a comment, and decide when the poll takes one answer for everyone instead of one per person. When republishing an older clipped option, add a space and {full-title} after its … or ... and keep its full text on the > line to preserve votes; use {full-title recommended} to combine the markers. Example: "::poll{#layout}\\nWhich layout?\\n\\n- [ ] Rows {recommended}\\n  > Scans fastest.\\n- [ ] Cards\\n::". Drop shows them as a checklist on the drop\'s page, one open at a time, and people can always write their own answer, or add a comment and images next to the option they pick. Each person answers for themselves and sees everyone else\'s answers once they have; read_drop then shows each question by its id with every answer, counted per option and by name (the options picked, any words written, the ids of any images to read with read_file, and the version it was made on). Answers follow the id, so keep an id when you reword its question. Each version declares its own: a version published without decisions has none, so pass them again when they still apply. A Markdown doc asks its questions with ::poll blocks in its body instead, so leave this out for one.',
  ),
)

export const toDecisions = (input: string | undefined) => (input === undefined ? undefined : pollsOf(input))

type PickRow = {
  dropId: string
  id: string
  voter: string
  ownerId: string
  decisions: DropDecision[] | null
  at: number | null
  version: number | null
  choices: DropChoice[] | null
  text: string | null
  images: string[] | null
  question: string | null
  by: string | null
  image: string | null
  revisedAt: number | null
}

const revisedAt = sql<number>`coalesce(${drops.decisionsRevisedAt}, 0)`

export const reviseDecisions = (now: number) => sql`
  case when ${drops.decisions} is not null then max(${now}, ${revisedAt} + 1,
    coalesce((select max(${dropPicks.at}) from ${dropPicks} where ${dropPicks.dropId} = ${drops.id}), 0) + 1) end`

type Files = Map<string, CommentAttachment>

const sharedVoter = ""
const voterFor = (shared: boolean, who: Identity) => (shared ? sharedVoter : who.userId)
const threadKey = (id: string, shared: boolean) => `${Number(shared)}:${id}`

function toPick(row: PickRow | undefined, who: Identity | null, files: Files): DropPick | null {
  if (row?.at == null || row.version == null || row.choices == null || row.question == null) return null
  const images = (row.images ?? []).flatMap((id) => files.get(id) ?? [])
  return {
    id: row.id,
    choices: row.choices,
    ...(row.text ? { text: row.text } : {}),
    ...(images.length ? { images } : {}),
    question: row.question,
    version: row.version,
    at: row.at,
    by: who ? row.by : null,
    ...(who && row.image ? { image: row.image } : {}),
    ...(row.at < (row.revisedAt ?? 0) ? { beforeEdit: true as const } : {}),
    ...(who && row.voter === who.userId ? { mine: true as const } : {}),
  }
}

function asked(
  decision: DropDecision,
  picks: DropPick[],
  thread: DropPickMessage[],
  revealed: boolean,
  resolved: DropThreadResolution | undefined,
  voters: PollVoter[],
): DropDecision & {
  pick: DropPick | null
  thread: DropPickMessage[]
  votes?: DropPick[]
  voters?: PollVoter[]
  resolved?: DropThreadResolution
} {
  const answers = picks.filter((pick) => pick.id === decision.id)
  const closed = resolved ? { resolved } : {}
  if (decision.decide) return { ...decision, pick: answers.at(-1) ?? null, thread, ...closed }
  const mine = answers.find((pick) => pick.mine) ?? null
  const open = revealed || Boolean(mine)
  const visible = open ? thread : thread.filter((message) => message.mine)
  return {
    ...decision,
    pick: mine,
    thread: visible,
    ...(open ? { votes: answers, ...closed } : voters.length ? { voters } : {}),
    ...(!open && resolved && visible.length ? { resolved: { at: resolved.at, by: null, agent: null } } : {}),
  }
}

export async function decisionsOf(
  row: Pick<DropRow, "id" | "decisions" | "version" | "ownerId">,
  who: Identity | null,
  includeRemoved: boolean,
  messagesSince = 0,
) {
  const count = row.decisions?.length ?? 0
  if (!count && !includeRemoved) return undefined
  const owner = Boolean(who && who.userId === row.ownerId)
  const voters = new Map<string, PollVoter[]>()
  const [picks, threads, resolutions] = await Promise.all([
    picksOf([row.id], who, voters).then((found) => found.get(row.id) ?? []),
    count ? threadsOf(row.id, who, owner ? messagesSince : 0) : new Map<string, DropPickMessage[]>(),
    count ? resolutionsOf(row.id, who) : new Map<string, DropThreadResolution>(),
  ])
  // A reply can also be the pick text. Keep both copies identical so chat shows it once.
  const messages = [...threads.values()].flat()
  const named = await nameAgents(messages)
  if (named !== messages) {
    for (const decision of row.decisions ?? []) {
      const thread = threads.get(threadKey(decision.id, Boolean(decision.decide)))
      if (!thread) continue
      for (const pick of picks) {
        if (pick.id !== decision.id || !pick.text) continue
        const source = thread.find((message) => !message.agent && message.body === pick.text)
        if (source) pick.text = named[messages.indexOf(source)]!.body
      }
    }
    named.forEach((message, index) => Object.assign(messages[index]!, message))
  }
  return {
    decisions: count
      ? row.decisions?.map((decision) =>
          asked(
            decision,
            picks,
            threads.get(threadKey(decision.id, Boolean(decision.decide))) ?? [],
            owner,
            resolutions.get(threadKey(decision.id, Boolean(decision.decide))),
            voters.get(decision.id) ?? [],
          ),
        )
      : undefined,
    previousDecisionAnswers: includeRemoved
      ? picks.filter((pick) => !row.decisions?.some(({ id }) => id === pick.id) && pick.version < row.version)
      : [],
  }
}

type MessageRow = typeof dropPickMessages.$inferSelect & { by: string | null; image?: string | null }

const toMessage = (row: MessageRow, who: Identity | null, files: Files): DropPickMessage => {
  const agent = agentOf(row.agent ?? undefined, who && row.userId === who.userId ? row.agent?.thread : undefined)
  const images = (row.images ?? []).flatMap((image) => files.get(image) ?? [])
  return {
    id: row.id,
    body: row.body,
    ...(row.mentions ? { mentions: row.mentions } : {}),
    ...(row.mentionNames ? { mentionNames: row.mentionNames } : {}),
    ...(images.length ? { images } : {}),
    by: who ? (agent?.name ?? row.by) : null,
    ...(who && row.image ? { image: row.image } : {}),
    ...(agent && who && row.by ? { onBehalfOf: row.by } : {}),
    agent,
    version: row.version,
    at: row.at,
    editedAt: row.editedAt,
    mine: Boolean(who && !row.agent && row.userId === who.userId),
    ...(row.replyTo ? { replyTo: row.replyTo } : {}),
  }
}

async function threadsOf(dropId: string, who: Identity | null, since: number) {
  const rows = await db
    .select({ ...messageColumns, by: user.name, image: user.image })
    .from(dropPickMessages)
    .leftJoin(user, eq(user.id, dropPickMessages.userId))
    .where(and(eq(dropPickMessages.dropId, dropId), since ? gt(dropPickMessages.at, since) : undefined))
    .orderBy(dropPickMessages.at)
  const files = await answerImagesById(rows.flatMap((row) => row.images ?? []))
  const found = new Map<string, DropPickMessage[]>()
  for (const row of rows) appendToGroup(found, threadKey(row.questionId, row.shared), toMessage(row, who, files))
  return found
}

async function resolutionsOf(dropId: string, who: Identity | null) {
  const rows = await db
    .select({
      questionId: dropPickResolutions.questionId,
      shared: dropPickResolutions.shared,
      userId: dropPickResolutions.userId,
      agent: dropPickResolutions.agent,
      at: dropPickResolutions.at,
      by: user.name,
    })
    .from(dropPickResolutions)
    .leftJoin(user, eq(user.id, dropPickResolutions.userId))
    .where(eq(dropPickResolutions.dropId, dropId))
  return new Map(rows.map((row) => [threadKey(row.questionId, row.shared), toResolution(row, who)]))
}

type ResolutionRow = Pick<typeof dropPickResolutions.$inferSelect, "userId" | "agent" | "at"> & { by: string | null }

function toResolution(row: ResolutionRow, who: Identity | null): DropThreadResolution {
  const agent = agentOf(row.agent ?? undefined, who && row.userId === who.userId ? row.agent?.thread : undefined)
  return {
    at: row.at,
    by: who ? (agent?.name ?? row.by) : null,
    ...(agent && who && row.by ? { onBehalfOf: row.by } : {}),
    agent,
  }
}

const messageColumns = {
  id: dropPickMessages.id,
  dropId: dropPickMessages.dropId,
  questionId: dropPickMessages.questionId,
  shared: dropPickMessages.shared,
  userId: dropPickMessages.userId,
  agent: dropPickMessages.agent,
  body: dropPickMessages.body,
  mentions: dropPickMessages.mentions,
  mentionNames: dropPickMessages.mentionNames,
  images: dropPickMessages.images,
  version: dropPickMessages.version,
  at: dropPickMessages.at,
  editedAt: dropPickMessages.editedAt,
  replyTo: dropPickMessages.replyTo,
}

function notifyMentions(id: string) {
  return db
    .insert(inboxPickMentions, "userId", "messageId")
    .select(sql`SELECT u.id, m.id FROM drop_pick_messages m
            JOIN user u ON u.id IN (SELECT value FROM json_each(m.mentions))
            WHERE m.id = ${id} AND (m.agent IS NOT NULL OR m.user_id <> u.id)`)
    .onConflictDoNothing()
    .returning({ id: inboxPickMentions.userId })
}

async function validatedMentions(
  drop: DropRow,
  who: Identity,
  decision: DropDecision,
  body: string,
  mentions: string[] = [],
  previous?: Record<string, string> | null,
  voting = false,
) {
  const ids = [...new Set(mentions)]
  if (!ids.length) return {}
  const mentionNames = await checkQuestionMentions(drop, who, body, ids, previous)
  const hidden = [...new Set(ids.map((id) => (id.startsWith("agent:") ? who.userId : id)))].filter(
    (id) => id !== drop.ownerId && (!voting || id !== who.userId),
  )
  if (!decision.decide && hidden.length) {
    const voters = await db
      .select({ id: dropPicks.voter })
      .from(dropPicks)
      .where(
        and(eq(dropPicks.dropId, drop.id), eq(dropPicks.questionId, decision.id), inArray(dropPicks.voter, hidden)),
      )
    if (voters.length !== hidden.length)
      throw new HTTPError({
        status: 400,
        message: "Someone you mentioned cannot see this thread yet. Use the drop chat.",
      })
  }
  return { mentions: ids, mentionNames }
}

async function savedMessage(
  id: string,
  dropId: string,
  decision: DropDecision,
  body: string,
  mentions: string[] | null,
  replyTo: string | null,
) {
  const [existing] = await db.select().from(dropPickMessages).where(eq(dropPickMessages.id, id))
  if (!existing) return
  if (
    existing.dropId !== dropId ||
    existing.questionId !== decision.id ||
    existing.body !== body ||
    existing.shared !== Boolean(decision.decide) ||
    existing.replyTo !== replyTo ||
    JSON.stringify(existing.mentions) !== JSON.stringify(mentions)
  )
    throw stale()
  return existing
}

async function addMessage(
  drop: DropRow,
  who: Identity,
  decision: DropDecision,
  body: string,
  {
    at = Date.now(),
    pick,
    current,
    declared,
    images = [],
    requestId,
    mentions = [],
    mentionNames,
    replyTo,
  }: {
    pick?: BatchItem<"sqlite">
    current?: SQL
    replyTo?: string
    requestId?: string
    mentions?: string[]
    mentionNames?: Record<string, string>
    at?: number
    declared?: AgentMetadata
    images?: string[]
  } = {},
) {
  const actor = actorOf(who, declared)
  const thread = actor && sessionThreadOf(declared)
  const row = {
    id: requestId ? await deliveryHash([who.userId, requestId]) : crypto.randomUUID(),
    dropId: drop.id,
    questionId: decision.id,
    shared: Boolean(decision.decide),
    userId: who.userId,
    agent: actor ? { ...actor, ...(thread ? { thread } : {}) } : null,
    body,
    mentions: mentions.length ? mentions : null,
    mentionNames: mentionNames ?? null,
    images: images.length ? images : null,
    version: drop.version,
    at,
    editedAt: null,
    replyTo: replyTo ?? null,
  }
  const fields = { id: dropPickMessages.id }
  const insert = (() => {
    if (!current) return db.insert(dropPickMessages).values(row).onConflictDoNothing().returning(fields)
    const write = db.insert(
      dropPickMessages,
      "id",
      "dropId",
      "questionId",
      "shared",
      "userId",
      "body",
      "mentions",
      "mentionNames",
      "images",
      "version",
      "at",
      "replyTo",
    ).select(sql`SELECT ${row.id}, ${row.dropId}, ${row.questionId}, ${Number(row.shared)}, ${row.userId}, ${row.body},
          ${row.mentions && JSON.stringify(row.mentions)}, ${row.mentionNames && JSON.stringify(row.mentionNames)},
          ${row.images && JSON.stringify(row.images)}, ${row.version}, ${row.at}, ${row.replyTo} FROM ${drops} WHERE ${current}`)
    return (pick ? write : write.onConflictDoNothing()).returning(fields)
  })()
  const reopen = db.delete(dropPickResolutions).where(and(resolution(drop.id, decision), sql`changes() = 1`))
  const notify = row.mentions ? [notifyMentions(row.id)] : []
  let written: { id: string }[]
  let recipients: { id: string }[] | undefined
  if (actor) [written, recipients] = await db.batch([insert, ...notify])
  else if (pick) [written, , , recipients] = await db.batch([insert, reopen, pick, ...notify])
  else [written, , recipients] = await db.batch([insert, reopen, ...notify])
  if (!written.length) {
    await afterSave(deleteImages(images), "image-delete", drop.id)
    const existing = await savedMessage(row.id, drop.id, decision, body, row.mentions, row.replyTo)
    if (!existing) throw stale()
    return toMessage(
      { ...existing, by: who.name, image: who.image },
      who,
      await answerImagesById(existing.images ?? []),
    )
  }
  if (recipients?.length) await notifyInbox(recipients.map(({ id }) => id))
  return toMessage({ ...row, by: who.name, image: who.image }, who, await answerImagesById(images))
}

export async function replyToQuestion(
  event: H3Event,
  drop: DropRow,
  who: Identity,
  questionId: string,
  body: string,
  declared?: AgentMetadata,
  { mentions = [], requestId }: { mentions?: string[]; requestId?: string } = {},
) {
  const decision = questionOf(drop, questionId)
  const checked = await validatedMentions(drop, who, decision, body, mentions)
  const message = await addMessage(drop, who, decision, body, { declared, ...checked, requestId })
  await noticeApproval(event, drop)
  return message
}

const resolution = (dropId: string, decision: DropDecision) =>
  and(
    eq(dropPickResolutions.dropId, dropId),
    eq(dropPickResolutions.questionId, decision.id),
    eq(dropPickResolutions.shared, Boolean(decision.decide)),
  )

async function reopenQuestion(dropId: string, decision: DropDecision) {
  await db.delete(dropPickResolutions).where(resolution(dropId, decision))
}

async function mayResolveQuestion(drop: DropRow, who: Identity, decision: DropDecision) {
  if (permissions(drop, who).manage) return true
  const [wrote] = await db
    .select({ id: dropPickMessages.id })
    .from(dropPickMessages)
    .where(
      and(
        eq(dropPickMessages.dropId, drop.id),
        eq(dropPickMessages.questionId, decision.id),
        eq(dropPickMessages.shared, Boolean(decision.decide)),
        eq(dropPickMessages.userId, who.userId),
      ),
    )
    .limit(1)
  return Boolean(wrote)
}

export function questionOf(drop: DropRow, questionId: string) {
  const decision = drop.decisions?.find((item) => item.id === questionId)
  if (!decision) throw new HTTPError({ status: 404, statusText: `This version asks no question #${questionId}.` })
  return decision
}

export async function checkResolveQuestion(drop: DropRow, who: Identity, decision: DropDecision) {
  if (!(await mayResolveQuestion(drop, who, decision)))
    throw new HTTPError({
      status: 403,
      statusText: `Only the drop's owner or someone who wrote under #${decision.id} resolves it.`,
    })
}

export async function resolveQuestion(
  event: H3Event,
  drop: DropRow,
  who: Identity,
  decision: DropDecision,
  resolved: boolean,
  declared?: AgentMetadata,
) {
  if (!resolved) {
    await reopenQuestion(drop.id, decision)
    await noticeApproval(event, drop)
    return null
  }
  const actor = actorOf(who, declared)
  const thread = actor && sessionThreadOf(declared)
  const values = {
    userId: who.userId,
    agent: actor ? { ...actor, ...(thread ? { thread } : {}) } : null,
    at: Date.now(),
  }
  await db
    .insert(dropPickResolutions)
    .values({ dropId: drop.id, questionId: decision.id, shared: Boolean(decision.decide), ...values })
    .onConflictDoUpdate({
      target: [dropPickResolutions.dropId, dropPickResolutions.questionId, dropPickResolutions.shared],
      set: values,
    })
  await noticeApproval(event, drop)
  return toResolution({ ...values, by: who.name }, who)
}

export async function editAnswerMessage(
  event: H3Event,
  drop: DropRow,
  who: Identity,
  id: string,
  body: string,
  mentions?: string[],
) {
  pickable(drop, who)
  const mine = and(
    eq(dropPickMessages.id, id),
    eq(dropPickMessages.dropId, drop.id),
    eq(dropPickMessages.userId, who.userId),
    isNull(dropPickMessages.agent),
  )
  const [row] = await db.select(messageColumns).from(dropPickMessages).where(mine)
  if (!row) throw gone()
  const decision = drop.decisions?.find((question) => question.id === row.questionId)
  if (decision && Boolean(decision.decide) !== row.shared) throw stale()
  const text = body.trim()
  const editedAt = Date.now()
  const latest = db
    .select({ body: dropPickMessages.body })
    .from(dropPickMessages)
    .where(
      and(
        eq(dropPickMessages.dropId, drop.id),
        eq(dropPickMessages.questionId, row.questionId),
        eq(dropPickMessages.shared, row.shared),
        isNull(dropPickMessages.agent),
        ne(dropPickMessages.body, ""),
        text ? undefined : ne(dropPickMessages.id, id),
        row.shared ? undefined : eq(dropPickMessages.userId, who.userId),
      ),
    )
    .orderBy(desc(dropPickMessages.at))
    .limit(1)
  const exists = sql`exists (select 1 from ${dropPickMessages} where ${mine})`
  const answer = and(
    eq(dropPicks.dropId, drop.id),
    eq(dropPicks.questionId, row.questionId),
    eq(dropPicks.voter, voterFor(row.shared, who)),
    exists,
  )
  const settle = [
    latest,
    db
      .update(dropPicks)
      .set({ text: sql`${latest}` })
      .where(answer),
    db
      .delete(dropPicks)
      .where(
        and(answer, isNull(dropPicks.text), isNull(dropPicks.images), sql`json_array_length(${dropPicks.choices}) = 0`),
      ),
  ] as const
  let said: { body: string }[] = []
  if (text) {
    if (mentions !== undefined) {
      if (!decision && mentions.length) throw stale()
      const checked = decision ? await validatedMentions(drop, who, decision, text, mentions, row.mentionNames) : {}
      row.mentions = checked.mentions ?? null
      row.mentionNames = checked.mentionNames ?? null
    }
    const update = db
      .update(dropPickMessages)
      .set({ body: text, editedAt, mentions: row.mentions, mentionNames: row.mentionNames })
      .where(mine)
      .returning({ id: dropPickMessages.id })
    let updated: { id: string }[]
    let recipients: { id: string }[] = []
    if (mentions === undefined) [updated, said] = await db.batch([update, ...settle])
    else
      [updated, , recipients, said] = await db.batch([
        update,
        db
          .delete(inboxPickMentions)
          .where(
            and(
              eq(inboxPickMentions.messageId, id),
              sql`${inboxPickMentions.userId} NOT IN (SELECT value FROM json_each(${JSON.stringify(row.mentions ?? [])}))`,
            ),
          ),
        notifyMentions(id),
        ...settle,
      ])
    if (!updated.length) throw gone()
    if (recipients.length) await notifyInbox(recipients.map((recipient) => recipient.id))
  } else {
    const images = await findDrops(row.images ?? [])
    const cleanup = []
    for (const image of images.values())
      cleanup.push(
        ...retainedDropDeletion(image, await commentCleanupFor(image), {
          eligible: sql`not exists (select 1 from ${dropPickMessages} where ${mine})`,
          drafts: false,
        }),
      )
    const remove = db.delete(dropPickMessages).where(mine).returning({ id: dropPickMessages.id })
    let removed: { id: string }[]
    if (row.body) [said, , , removed] = await db.batch([...settle, remove, ...cleanup])
    else [removed] = await db.batch([remove, ...cleanup])
    if (!removed.length) throw gone()
    if (images.size) await afterSave(Promise.all([drainBlobCleanup(), drainCommentCleanup()]), "image-cleanup", drop.id)
    if (!row.body) {
      await noticeApproval(event, drop)
      const state = decision ? await answerState(drop, who, decision) : undefined
      return { message: null, text: state?.pick?.text ?? null, ...state }
    }
  }
  await noticeApproval(event, drop)
  return {
    message: text
      ? toMessage(
          { ...row, body: text, editedAt, by: who.name, image: who.image },
          who,
          await answerImagesById(row.images ?? []),
        )
      : null,
    text: said[0]?.body ?? null,
    ...(decision ? await answerState(drop, who, decision) : {}),
  }
}

const place = sql`coalesce((select key from json_each(${drops.decisions}) where json_extract(value, '$.id') = ${dropPicks.questionId}), ${Number.MAX_SAFE_INTEGER})`
const pickKey = (row: PickRow) => JSON.stringify([row.dropId, row.id])

export async function picksOf(ids: string[], who: Identity | null, voters?: Map<string, PollVoter[]>) {
  const rows = []
  for (const chunk of chunkParameters(ids, { reserved: 10 }))
    rows.push(
      ...(await db
        .select({
          dropId: dropPicks.dropId,
          id: dropPicks.questionId,
          voter: dropPicks.voter,
          ownerId: drops.ownerId,
          decisions: drops.decisions,
          at: dropPicks.at,
          version: dropPicks.version,
          choices: dropPicks.choices,
          text: dropPicks.text,
          images: dropPicks.images,
          question: dropPicks.question,
          by: user.name,
          image: user.image,
          revisedAt,
        })
        .from(dropPicks)
        .innerJoin(drops, eq(drops.id, dropPicks.dropId))
        .leftJoin(user, eq(user.id, dropPicks.userId))
        .where(inArray(dropPicks.dropId, chunk))
        .orderBy(dropPicks.dropId, place, dropPicks.at)),
    )
  const answered = new Set(rows.flatMap((row) => (who && row.voter === who.userId ? [pickKey(row)] : [])))
  const shown = rows.filter((row) => {
    const decision = row.decisions?.find(({ id }) => id === row.id)
    if (decision?.decide) return row.voter === sharedVoter
    if (row.voter === sharedVoter) return !decision && who?.userId === row.ownerId
    return who && (row.voter === who.userId || row.ownerId === who.userId || answered.has(pickKey(row)))
  })
  if (voters && who)
    for (const { id, voter, by, image } of rows)
      if (voter !== sharedVoter) appendToGroup(voters, id, { name: by ?? "Someone", ...(image ? { image } : {}) })
  const files = await answerImagesById(shown.flatMap((row) => row.images ?? []))
  const found = new Map<string, DropPick[]>()
  for (const row of shown) {
    const pick = toPick(row, who, files)
    if (pick) appendToGroup(found, row.dropId, pick)
  }
  return found
}

function pickable(drop: DropRow, who: Identity) {
  if (who.actorKind !== "browser")
    throw new HTTPError({ status: 403, statusText: "Only people can pick an option, not agents." })
  if (drop.trashedAt || drop.expired || isAttachment(drop))
    throw new HTTPError({ status: 400, statusText: "This drop can't take a decision." })
  if (!permissions(drop, who).comment)
    throw new HTTPError({ status: 403, statusText: "Only people who can comment on this drop can pick an option." })
}

export type Answer = {
  options: number[]
  text?: string
  images?: string[]
  message?: boolean
  mentions?: string[]
  replyTo?: string
}

const gone = () => new HTTPError({ status: 404, statusText: "You can only edit what you wrote." })

const stale = () =>
  new HTTPError({ status: 409, statusText: "A newer revision is available. Open it before deciding." })

const changed = () =>
  new HTTPError({
    status: 409,
    statusText: "This question changed in the newer revision. Read it again, then send your answer.",
  })

async function pickBefore(dropId: string, id: string, voter: string) {
  const [row] = await db
    .select({
      answerId: dropPicks.answerId,
      by: user.name,
      choices: dropPicks.choices,
      text: dropPicks.text,
      images: dropPicks.images,
      at: dropPicks.at,
      version: dropPicks.version,
    })
    .from(dropPicks)
    .leftJoin(user, eq(user.id, dropPicks.userId))
    .where(and(eq(dropPicks.dropId, dropId), eq(dropPicks.questionId, id), eq(dropPicks.voter, voter)))
  return row
}

async function answerState(drop: DropRow, who: Identity, decision: DropDecision) {
  const seen = (await decisionsOf(drop, who, false))?.decisions?.find((item) => item.id === decision.id)
  return {
    pick: seen?.pick ?? null,
    thread: seen?.thread ?? [],
    resolved: seen?.resolved ?? null,
    ...(seen?.votes ? { votes: seen.votes } : {}),
  }
}

export async function changePick(
  event: H3Event,
  drop: DropRow,
  who: Identity,
  id: string,
  answer: Answer | null,
  files: CommentImage[] = [],
  requestId?: string,
) {
  pickable(drop, who)
  const version = drop.version
  const revision = drop.decisionsRevisedAt ?? 0
  const binding = event.url.searchParams.get("v")
  const bound =
    (binding === null || binding === String(version)) &&
    (event.url.searchParams.get("revision") ?? "0") === String(revision)
  const seen = event.url.searchParams.get("seen")
  if (!bound && (!answer || !seen)) throw stale()
  const decision = drop.decisions?.find((question) => question.id === id)
  if (!decision) {
    if (bound) throw new HTTPError({ status: 400, statusText: "This drop has no such question." })
    throw new HTTPError({ status: 409, statusText: "The newer revision no longer asks this question." })
  }
  if (answer?.mentions?.length && (!answer.message || !answer.text?.trim()))
    throw new HTTPError({ status: 400, message: "Write a message to mention someone." })
  const checked = await validatedMentions(
    drop,
    who,
    decision,
    answer?.text?.trim() ?? "",
    answer?.mentions,
    undefined,
    true,
  )
  if (requestId && answer?.message) {
    const existing = await savedMessage(
      await deliveryHash([who.userId, requestId]),
      drop.id,
      decision,
      answer.text?.trim() ?? "",
      checked.mentions ?? null,
      answer.replyTo ?? null,
    )
    if (existing) return { ok: true as const }
  }
  const voter = voterFor(Boolean(decision.decide), who)
  const current = and(eq(drops.id, drop.id), eq(drops.version, version), eq(revisedAt, revision))!
  const post = async (body: string, images: string[], at?: number, pick?: BatchItem<"sqlite">) => {
    const message = await addMessage(drop, who, decision, body, {
      at,
      current,
      pick,
      images,
      requestId,
      replyTo: answer?.replyTo,
      ...checked,
    })
    await noticeApproval(event, drop)
    return { message, ...(await answerState(drop, who, decision)) }
  }
  if (!bound && answer) {
    const seal = await questionSeal(decision)
    const carries = seen === seal && drop.kind !== "board" && binding !== null && binding !== String(version)
    if (!carries) {
      const said = answer.text?.trim()
      if (!answer.message || seen?.[0] !== seal[0] || (!said && !files.length))
        throw seen === seal ? stale() : changed()
      if (files.length > MAX_COMMENT_IMAGES)
        throw new HTTPError({ status: 400, statusText: `An answer takes at most ${MAX_COMMENT_IMAGES} images.` })
      if (files.length && drop.kind === "folder")
        throw new HTTPError({ status: 400, statusText: "Answers on folders take no images." })
      const added = files.length
        ? (await storeImages(await imageParent(drop), files, who.name)).map((row) => row.id)
        : []
      const pick = said
        ? db
            .update(dropPicks)
            .set({ text: said })
            .where(
              and(
                eq(dropPicks.dropId, drop.id),
                eq(dropPicks.questionId, id),
                eq(dropPicks.voter, voter),
                sql`exists (select 1 from ${drops} where ${current})`,
              ),
            )
        : undefined
      return post(said ?? "", added, undefined, pick)
    }
  }
  if (answer === null) {
    const [matched, removed] = await db.batch([
      db.select({ id: drops.id }).from(drops).where(current),
      db
        .delete(dropPicks)
        .where(
          and(
            eq(dropPicks.dropId, drop.id),
            eq(dropPicks.questionId, id),
            eq(dropPicks.version, version),
            eq(dropPicks.voter, voter),
            sql`exists (select 1 from ${drops} where ${current})`,
          ),
        )
        .returning({ images: dropPicks.images }),
    ])
    if (!matched.length) throw stale()
    await deleteImages(removed.flatMap((row) => row.images ?? []))
    await noticeApproval(event, drop)
    return { ok: true as const, ...(await answerState(drop, who, decision)) }
  }
  const options = [...new Set(answer.options)].sort((a, b) => a - b)
  if (options.some((option) => !Number.isInteger(option) || !decision.options[option]))
    throw new HTTPError({ status: 400, statusText: "That option doesn't exist." })
  const said = answer.text?.trim() || undefined
  const before = await pickBefore(drop.id, id, voter)
  const previousImages = before?.images ?? []
  const standing = before && before.at >= revision && (drop.kind !== "board" || before.version === version)
  const text = said ?? (answer.message && standing ? (before.text ?? undefined) : undefined)
  const kept = [...new Set(answer.images ?? [])]
  if (kept.some((image) => !previousImages.includes(image)))
    throw new HTTPError({ status: 400, statusText: "That image isn't part of this answer." })
  if ((answer.message ? files.length : kept.length + files.length) > MAX_COMMENT_IMAGES)
    throw new HTTPError({ status: 400, statusText: `An answer takes at most ${MAX_COMMENT_IMAGES} images.` })
  if (!options.length && !text && !kept.length && !files.length)
    throw new HTTPError({ status: 400, statusText: "Pick an option, write an answer, or add an image." })
  if (!decision.multiple && options.length > 1)
    throw new HTTPError({ status: 400, statusText: "This decision takes one option." })
  if (files.length && drop.kind === "folder")
    throw new HTTPError({ status: 400, statusText: "Answers on folders take no images." })
  const choices = options.map((option) => choiceAt(decision, option))
  const added = files.length ? (await storeImages(await imageParent(drop), files, who.name)).map((row) => row.id) : []
  const images = answer.message ? kept : [...kept, ...added]
  const at = Math.max(Date.now(), revision)
  const unchanged =
    standing &&
    !(answer.message && (said || added.length)) &&
    !added.length &&
    before.version === version &&
    (before.text ?? undefined) === text &&
    JSON.stringify(before.choices) === JSON.stringify(choices) &&
    JSON.stringify(previousImages) === JSON.stringify(images)
  const pickAt = unchanged ? before.at : at
  if (!choices.length && !text && !images.length) {
    const [matched] = await db.select({ id: drops.id }).from(drops).where(current)
    if (!matched) {
      await deleteImages(added)
      throw stale()
    }
    return post("", added, at)
  }
  const answerId = unchanged ? before.answerId : answer.message && (said || added.length) ? null : crypto.randomUUID()
  const save = db
    .insert(dropPicks)
    .select(
      db
        .select({
          dropId: drops.id,
          questionId: sql<string>`${id}`.as("question_id"),
          voter: sql<string>`${voter}`.as("voter"),
          answerId: sql<string | null>`${answerId}`.as("answer_id"),
          userId: sql<string>`${who.userId}`.as("user_id"),
          choices: sql<string>`${JSON.stringify(choices)}`.as("choices"),
          text: sql<string | null>`${text ?? null}`.as("text"),
          images: sql<string | null>`${images.length ? JSON.stringify(images) : null}`.as("images"),
          question: sql<string>`${decision.question}`.as("question"),
          version: drops.version,
          at: sql<number>`${pickAt}`.as("at"),
        })
        .from(drops)
        .where(current),
    )
    .onConflictDoUpdate({
      target: [dropPicks.dropId, dropPicks.questionId, dropPicks.voter],
      set: {
        ...(unchanged ? {} : { userId: who.userId }),
        answerId,
        choices,
        text: text ?? null,
        images: images.length ? images : null,
        question: decision.question,
        version,
        at: pickAt,
      },
    })
    .returning({ dropId: dropPicks.dropId })
  const message =
    answer.message && (said || added.length)
      ? await addMessage(drop, who, decision, said ?? "", {
          at,
          current,
          pick: save,
          images: added,
          requestId,
          replyTo: answer.replyTo,
          ...checked,
        })
      : undefined
  if (!message && !(await save).length) {
    await deleteImages(added)
    throw stale()
  }
  await deleteImages(previousImages.filter((image) => !kept.includes(image)))
  await noticeApproval(event, drop)
  const shownText =
    decision.decide && !said && text?.includes("@agent.") ? (await answerState(drop, who, decision)).pick?.text : text
  const attached = await answerImagesById(images)
  const shown = images.flatMap((image) => attached.get(image) ?? [])
  return {
    id,
    choices,
    ...(shownText ? { text: shownText } : {}),
    ...(shown.length ? { images: shown } : {}),
    question: decision.question,
    version,
    at: pickAt,
    by: unchanged ? before.by : who.name,
    ...(decision.decide ? {} : { mine: true as const }),
    ...(message ? { message } : {}),
    ...(decision.decide ? {} : await answerState(drop, who, decision)),
  }
}
