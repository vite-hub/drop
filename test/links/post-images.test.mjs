import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { deferAttachments } from "../../app/composables/useAttachmentData.ts"

const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")

const origin = "https://drop.vitehub.dev"
const host = "drop.vitehub.dev"
const uuid = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`
const file = (n) => `${origin}/f/${uuid(n)}.png`

// A doc that attaches more images than a page defers (a launch-week plan keeps every card it ever drew), and shows
// the last-attached one inside a post and again outside it.
const attachments = Array.from({ length: 70 }, (_, n) => ({ kind: "image", url: file(n) }))
const shown = file(69)
const source = `# Plan

::post{platform="x" author="Maxi" handle="_onmax" time="2026-12-06T18:43:00+01:00"}
This week is ViteHub launch week

![In the post](${shown})
::

![Outside the post](${shown})
`

test("a private image is deferred inside a ::post and outside it, however many images the doc attaches", async () => {
  const { html } = await renderMarkdownCached("post-images.md", async () => source)
  const deferred = deferAttachments({ content: source, html, attachments }, { host, origin })
  const images = [...deferred.matchAll(/<img\b[^>]*>/g)].map(([tag]) => tag)
  const mine = images.filter((tag) => tag.includes(uuid(69)))
  assert.equal(mine.length, 2, "the post's image and the plain one")
  for (const tag of mine) assert.match(tag, /data-drop-image="\/f\/00000069-0000-4000-8000-000000000000\.png"/, tag)
})
