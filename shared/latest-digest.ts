export const latestDigest = (version: number, draft: boolean) => (draft ? `${version}+draft` : String(version))

export function parseLatestDigest(digest: string | null | undefined) {
  const match = /^(\d+)(\+draft)?$/.exec(digest ?? "")
  return match ? { version: Number(match[1]), draft: Boolean(match[2]) } : { version: 0, draft: false }
}

export type LatestState = { version: number; draft: boolean; rev: number; resync?: number }
export const NO_LATEST: LatestState = { version: 0, draft: false, rev: 0 }
