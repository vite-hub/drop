export const latestDigest = (version: number, draft: boolean, updatedAt?: number) =>
  `${version}${updatedAt ? `@${updatedAt}` : ""}${draft ? "+draft" : ""}`

export function parseLatestDigest(digest: string | null | undefined) {
  const match = /^(\d+)(?:@(\d+))?(\+draft)?$/.exec(digest ?? "")
  return match
    ? { version: Number(match[1]), draft: Boolean(match[3]), ...(match[2] && { updatedAt: Number(match[2]) }) }
    : { version: 0, draft: false }
}

export type LatestState = { version: number; draft: boolean; rev: number; resync?: number; updatedAt?: number }
export const NO_LATEST: LatestState = { version: 0, draft: false, rev: 0 }
