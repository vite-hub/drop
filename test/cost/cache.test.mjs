import assert from "node:assert/strict"
import { scripts as outlineScripts } from "comark-outline/html"
import { resolveCacheKeys } from "ocache"
import { beforeEach, test } from "vite-plus/test"
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"
import { state, calls } from "./harness.mjs"
const { cachedMarkdown, deleteMarkdownCache, MARKDOWN_CACHE_TTL } = await import("../../server/utils/markdown-cache.ts")
const { renderMarkdownCached } = await import("../../server/utils/markdown-document.ts")

const [KEY] = await resolveCacheKeys({
  options: { base: "", group: "nitro/functions", name: "markdown", getKey: () => "doc.md" },
})
beforeEach(() => {
  state.entries.clear()
  calls.writes.length = 0
  state.failCacheDelete = false
})
const render = async (text) => ({ title: text, html: `<p>${text}</p>` })
const nuxt = createRequire(import.meta.resolve("nuxt/package.json"))
const nitroServer = createRequire(nuxt.resolve("@nuxt/nitro-server"))
const { createStorage } = await import(pathToFileURL(nitroServer.resolve("unstorage")))

test("KV writes physically expire in 30 days through the actual unstorage driver", async () => {
  const { default: driver } = await import(
    pathToFileURL(nitroServer.resolve("unstorage/drivers/cloudflare-kv-binding"))
  )
  const writes = []
  const binding = { get: async () => null, delete: async () => {}, put: async (...args) => writes.push(args) }
  const previous = state.storage
  state.storage = createStorage({ driver: driver({ binding, base: "nitro-cache" }) })
  try {
    await cachedMarkdown("doc.md", async () => "source", render)
    // Nitro writes after it answers (waitUntil on Workers); let the write land.
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(writes.length, 1)
    assert.equal(writes[0][0], `nitro-cache:${KEY}`)
    assert.equal(writes[0][2].expirationTtl, MARKDOWN_CACHE_TTL)
    assert.equal(MARKDOWN_CACHE_TTL, 2592000)
    assert.equal(JSON.parse(writes[0][1]).value.source, "source")
  } finally {
    state.storage = previous
  }
})

test("off Cloudflare the memory cache keeps a 30-day render instead of dropping it at once", async () => {
  // Before unstorage alpha.11, this TTL overflowed setTimeout and evicted the render after 1 ms.
  const previous = state.storage
  state.storage = createStorage()
  try {
    await cachedMarkdown("doc.md", async () => "source", render)
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.ok(await state.storage.getItem(KEY), "the render should still be cached")
  } finally {
    state.storage.dispose()
    state.storage = previous
  }
})

test("expired memory/filesystem entries refetch and rerender rather than serving stale HTML", async () => {
  const first = await cachedMarkdown("doc.md", async () => "first", render)
  assert.equal(first.source, "first")
  state.entries.get(KEY).mtime = Date.now() - MARKDOWN_CACHE_TTL * 1000 - 1
  const next = await cachedMarkdown("doc.md", async () => "second", render)
  assert.equal(next.html, "<p>second</p>")
  assert.equal(calls.writes.length, 2)
})

test("renders from an older release of Drop's renderer are refreshed on the next read", async () => {
  for (const integrity of ["13", "0.7.6+drop.18", "0.15.3+drop.55", "0.16.0+drop.61"]) {
    state.entries.set(KEY, {
      integrity,
      mtime: Date.now(),
      value: { title: "Old", html: "<p>old</p>", source: "source" },
    })
    calls.writes.length = 0
    const next = await cachedMarkdown("doc.md", async () => "source", render)
    assert.equal(next.html, "<p>source</p>")
    assert.equal(calls.writes.length, 1)
  }
})

test("cached polls refresh both clipped replies and drafts under short titles", async () => {
  const start = "One queue handles our local builds and tests. The shortest jobs run first"
  const reply = start + ", so a quick check can finish while the next build waits."
  const draft = "I send long builds to another machine so I can keep working locally."
  const source = `::poll{#reply}\nWhich reply?\n\n- [ ] ${start}…\n  > ${reply}\n- [ ] Two machines\n  > ${draft}\n::`
  state.entries.set(KEY, {
    integrity: "0.15.4+drop.60",
    mtime: Date.now(),
    value: { title: "Poll", html: `<label>${start}…</label>`, source },
  })
  const { html } = await renderMarkdownCached("doc.md", async () => source)
  assert.ok(html.includes(reply))
  assert.ok(!html.includes(start + "…"))
  assert.ok(html.includes("Two machines"))
  assert.ok(html.includes(draft))
})

test("warm drafts without editable source refresh on the first read", async () => {
  const notes = "Somewhere **quiet** near [the map](https://example.com/map)."
  const source = `::draft{#d1}\n${notes}\n::`
  state.entries.set(KEY, {
    integrity: "0.15.3+drop.57",
    mtime: Date.now(),
    value: { title: "Trip", html: '<section data-draft="d1">Somewhere quiet</section>', source },
  })
  const { html } = await renderMarkdownCached("doc.md", async () => source)
  assert.ok(html.includes(`data-draft-source="${notes}"`))
  assert.match(html, /Somewhere <strong>quiet<\/strong>/)
  assert.match(html, /<a [^>]*href="https:\/\/example.com\/map"/)
})

test("a warm embed card from before the Drop player is refreshed on the next read", async () => {
  const source = '::embed{url="https://drop.vitehub.dev/d/k7f2q9m4x8wd" title="Demo"}\n::'
  state.entries.set(KEY, {
    integrity: "0.10.1+drop.18",
    mtime: Date.now(),
    value: {
      title: "Untitled document",
      html: '<a class="ce-card" href="https://drop.vitehub.dev/d/k7f2q9m4x8wd">Demo</a>',
      source,
    },
  })
  let reads = 0
  const next = await renderMarkdownCached("doc.md", async () => {
    reads++
    return source
  })
  assert.match(next.html, /data-drop-embed="k7f2q9m4x8wd"/)
  assert.doesNotMatch(next.html, /ce-card|render-error/)
  assert.equal(reads, 1)
  assert.equal(calls.writes.length, 1)
  const hit = await renderMarkdownCached("doc.md", () => {
    throw new Error("the refreshed render should be cached")
  })
  assert.equal(hit.html, next.html)
})

test("cache hits do not read source or render again, and deletion removes the render", async () => {
  await cachedMarkdown("doc.md", async () => "source", render)
  const never = () => {
    throw new Error("unexpected source read or render")
  }
  assert.equal((await cachedMarkdown("doc.md", never, never)).source, "source")
  await deleteMarkdownCache("doc.md")
  assert.equal(state.entries.size, 0)
})

test("a warm post render from before gallery zoom is refreshed on the next read", async () => {
  const source = '::post{author="Ada"}\n![One](https://example.com/1.png)\n![Two](https://example.com/2.png)\n::'
  state.entries.set(KEY, {
    integrity: "0.14.6+drop.51",
    mtime: Date.now(),
    value: { title: "Untitled document", html: '<div class="csl-media" data-count="2"></div>', source },
  })
  const refreshed = await renderMarkdownCached("doc.md", async () => source)
  assert.match(refreshed.html, /<div class="csl-media" data-count="2" data-zoom-gallery/)
  assert.equal(calls.writes.length, 1)
})

test("a warm render from before the foldable outline gets the new button and script", async () => {
  const sections = Array.from({ length: 10 }, (_, index) => `## Section ${index + 1}\n\nText.`).join("\n\n")
  const source = `# Plan\n\n${sections}`
  state.entries.set(KEY, {
    integrity: "0.14.6+drop.50",
    mtime: Date.now(),
    value: {
      title: "Plan",
      html: '<nav class="cto cto-rail"><p class="cto-title">On this page</p></nav>',
      source,
    },
  })
  const refreshed = await renderMarkdownCached("doc.md", async () => source)
  assert.match(refreshed.html, /<button[^>]+class="cto-title"[^>]+aria-expanded="true"/)
  for (const script of outlineScripts) assert.ok(refreshed.html.includes(`<script>${script}</script>`))
  assert.equal(calls.writes.length, 1)
})

test("a warm render with the previous outline script gets the current script", async () => {
  const sections = Array.from({ length: 10 }, (_, index) => `## Section ${index + 1}\n\nText.`).join("\n\n")
  const source = `# Plan\n\n${sections}`
  state.entries.set(KEY, {
    integrity: "0.15.4+drop.58",
    mtime: Date.now(),
    value: { title: "Plan", html: '<nav class="cto cto-rail"></nav><script>/* previous outline */</script>', source },
  })
  const refreshed = await renderMarkdownCached("doc.md", async () => source)
  assert.doesNotMatch(refreshed.html, /previous outline/)
  for (const script of outlineScripts) assert.ok(refreshed.html.includes(`<script>${script}</script>`))
  assert.equal(calls.writes.length, 1)
})

test.each(["0.12.2+drop.22", "0.12.2+drop.23"])(
  "tables cached under %s gain width metadata on their first read",
  async (integrity) => {
    const source =
      "| PR | Summary | Next step |\n|---|---|---|\n| #1596 | Each user keeps their own column layout in every table | Show when the layout differs from the default and add a reset button |"
    state.entries.set(KEY, {
      integrity,
      mtime: Date.now(),
      value: { title: "Untitled document", html: "<table><tr><td>#1596</td></tr></table>", source },
    })
    let reads = 0
    const next = await renderMarkdownCached("doc.md", async () => {
      reads++
      return source
    })
    assert.equal(reads, 1)
    assert.match(next.html, /data-width=/)
    assert.equal(calls.writes.length, 1)
    const hit = await renderMarkdownCached("doc.md", () => {
      throw new Error("the upgraded table should be cached")
    })
    assert.equal(hit.html, next.html)
  },
)
