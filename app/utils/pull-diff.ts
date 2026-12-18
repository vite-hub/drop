import type { PullDiff } from "#shared/types"

type Line = Pick<PullDiff["comments"][number], "side" | "lineNumber"> & { metadata: number[] }

/** One annotation per commented line of each file, for `ReviewDiff`. Its metadata is the numbers of the threads there. */
export function pullDiffAnnotations(comments: PullDiff["comments"]) {
  const files: Record<string, Line[]> = {}
  for (const { n, path, side, lineNumber } of comments) {
    const lines = (files[path] ??= [])
    const line = lines.find((item) => item.side === side && item.lineNumber === lineNumber)
    if (line) line.metadata.push(n)
    else lines.push({ side, lineNumber, metadata: [n] })
  }
  return files
}
