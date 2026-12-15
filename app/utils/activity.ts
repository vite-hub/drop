import { formatAuthor } from "whoacted"
import type { CommentAgent, DropAction, DropComment, DropVersion } from "#shared/types"

export const BURST_GAP = 30 * 60 * 1000

interface ActivityPerson {
  id: string
  name: string
  account?: string
  agent?: CommentAgent
}

export type ActivityEntry =
  | { type: "action"; key: string; at: number; action: DropAction }
  | { type: "version"; key: string; at: number; version: DropVersion }
  | {
      type: "comments" | "resolved"
      key: string
      at: number
      person: ActivityPerson
      version: number
      threads: string[]
      count: number
    }

interface Action {
  type: "comments" | "resolved"
  person: ActivityPerson
  version: number
  thread: string
  at: number
}

const personOf = (id: string, name: string, agent: CommentAgent | null, actionId: string): ActivityPerson =>
  agent
    ? {
        id: JSON.stringify([id, agent.name, agent.via, agent.model, agent.thread ?? { actionId }]),
        name: agent.name,
        account: name,
        agent,
      }
    : { id, name }

function actionsOf(comments: DropComment[]): Action[] {
  return comments.flatMap((comment) => {
    const written: Action[] = [
      { person: personOf(comment.authorId, comment.authorName, comment.agent, comment.id), at: comment.createdAt },
      ...comment.replies.map((reply) => ({
        person: personOf(reply.authorId, reply.authorName, reply.agent, `reply:${reply.id}`),
        at: reply.createdAt,
      })),
    ].map(({ person, at }) => ({ type: "comments", person, version: comment.version, thread: comment.id, at }))
    const by = comment.resolvedBy
    if (!comment.resolved || !comment.resolvedAt || !by) return written
    return [
      ...written,
      {
        type: "resolved",
        person: personOf(by.id, by.name, by.agent, comment.id),
        version: comment.version,
        thread: comment.id,
        at: comment.resolvedAt,
      },
    ]
  })
}

function bursts(actions: Action[]): ActivityEntry[] {
  const groups = new Map<string, Action[]>()
  for (const action of actions) {
    const key = `${action.type}:${action.person.id}:${action.version}`
    groups.set(key, [...(groups.get(key) ?? []), action])
  }
  return [...groups.values()].flatMap((group) => {
    const runs: Action[][] = []
    for (const action of group.toSorted((a, b) => a.at - b.at)) {
      const run = runs.at(-1)
      if (run && action.at - run.at(-1)!.at <= BURST_GAP) run.push(action)
      else runs.push([action])
    }
    return runs.map((run): ActivityEntry => {
      const first = run[0]!
      const last = run.at(-1)!
      return {
        type: first.type,
        key: `${first.type}:${first.person.id}:v${first.version}:${first.at}`,
        at: last.at,
        person: last.person,
        version: first.version,
        threads: [...new Set(run.map((action) => action.thread))],
        count: run.length,
      }
    })
  })
}

export function buildActivity(
  versions: DropVersion[],
  comments: DropComment[],
  actions: DropAction[] = [],
): ActivityEntry[] {
  const changes = actions.map((action): ActivityEntry => ({
    type: "action",
    key: `action:${action.id}`,
    at: action.at,
    action,
  }))
  const published = versions.map((version): ActivityEntry => ({
    type: "version",
    key: `version:${version.version}`,
    at: version.createdAt,
    version,
  }))
  return [...published, ...changes, ...bursts(actionsOf(comments))].toSorted(
    (a, b) => b.at - a.at || rank(b) - rank(a) || b.key.localeCompare(a.key),
  )
}

const rank = (entry: ActivityEntry) => (entry.type === "version" ? 0 : 1)

export function describeBurst(entry: Extract<ActivityEntry, { type: "comments" | "resolved" }>) {
  const { name, account } = entry.person
  const who = account ? formatAuthor(account, name) : name
  const on = `on v${entry.version}`
  if (entry.type === "comments")
    return entry.count === 1 ? `${who} commented ${on}` : `${who} commented ${entry.count} times ${on}`
  return entry.count === 1 ? `${who} resolved a thread ${on}` : `${who} resolved ${entry.count} threads ${on}`
}
