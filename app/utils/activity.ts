import type { DropComment, DropVersion } from "#shared/types"

/** Two actions by one person on one version belong to the same burst when they're at most this far apart. */
export const BURST_GAP = 30 * 60 * 1000

export interface ActivityPerson {
  id: string
  name: string
}

export type ActivityEntry =
  | { type: "version"; key: string; at: number; version: DropVersion }
  | {
      type: "comments" | "resolved"
      key: string
      /** When the burst ended, which is where it sits in the timeline. */
      at: number
      person: ActivityPerson
      version: number
      /** The threads the burst touched, in the order they were first touched. */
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

function actionsOf(comments: DropComment[]): Action[] {
  return comments.flatMap((comment) => {
    const written: Action[] = [
      { id: comment.authorId, name: comment.authorName, at: comment.createdAt },
      ...comment.replies.map((reply) => ({ id: reply.authorId, name: reply.authorName, at: reply.createdAt })),
    ].map(({ at, ...person }) => ({ type: "comments", person, version: comment.version, thread: comment.id, at }))
    if (!comment.resolved || !comment.resolvedAt || !comment.resolvedBy) return written
    return [
      ...written,
      { type: "resolved", person: comment.resolvedBy, version: comment.version, thread: comment.id, at: comment.resolvedAt },
    ]
  })
}

/** Folds the actions into one entry per person, kind and version for each run with no gap over BURST_GAP. */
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

/** One newest-first timeline of the versions, the comments and replies people wrote, and the threads they resolved. */
export function buildActivity(versions: DropVersion[], comments: DropComment[]): ActivityEntry[] {
  const published = versions.map(
    (version): ActivityEntry => ({
      type: "version",
      key: `version:${version.version}`,
      at: version.createdAt,
      version,
    }),
  )
  return [...published, ...bursts(actionsOf(comments))].toSorted(
    (a, b) => b.at - a.at || rank(b) - rank(a) || b.key.localeCompare(a.key),
  )
}

/** On a tie, what was said on a version sits above the version. */
const rank = (entry: ActivityEntry) => (entry.type === "version" ? 0 : 1)

export function describeBurst(entry: Extract<ActivityEntry, { type: "comments" | "resolved" }>) {
  const who = entry.person.name
  const on = `on v${entry.version}`
  if (entry.type === "comments") return entry.count === 1 ? `${who} commented ${on}` : `${who} commented ${entry.count} times ${on}`
  return entry.count === 1 ? `${who} resolved a thread ${on}` : `${who} resolved ${entry.count} threads ${on}`
}
