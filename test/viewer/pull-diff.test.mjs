import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { pullDiffAnnotations } from "../../app/utils/pull-diff.ts"

test("each commented line of a pull request file gets one annotation, however many threads it has", () => {
  assert.deepEqual(
    pullDiffAnnotations([
      { n: 1, path: "a.ts", side: "additions", lineNumber: 12 },
      { n: 2, path: "a.ts", side: "additions", lineNumber: 12 },
      { n: 3, path: "a.ts", side: "deletions", lineNumber: 12 },
      { n: 4, path: "b.ts", side: "additions", lineNumber: 3 },
    ]),
    {
      "a.ts": [
        { side: "additions", lineNumber: 12, metadata: [1, 2] },
        { side: "deletions", lineNumber: 12, metadata: [3] },
      ],
      "b.ts": [{ side: "additions", lineNumber: 3, metadata: [4] }],
    },
  )
})
