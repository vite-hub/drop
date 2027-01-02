import assert from "node:assert/strict"
import { afterEach, test, vi } from "vite-plus/test"
import { computed, effectScope, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue"
import { planDocument } from "../../shared/documents.ts"
import { CAPTURE } from "../../shared/viewport-capture.ts"

afterEach(() => vi.unstubAllGlobals())

test("useAttachmentData clears image and media caches on drop.id change and scope dispose", async () => {
  const fetches = []
  vi.stubGlobal("computed", computed)
  vi.stubGlobal("shallowRef", shallowRef)
  vi.stubGlobal("watch", watch)
  vi.stubGlobal("onScopeDispose", onScopeDispose)
  vi.stubGlobal("useRequestURL", () => ({ host: "drop.test", origin: "https://drop.test" }))
  vi.stubGlobal("keys", { image: (path) => `img:${path}` })
  vi.stubGlobal("readKept", async (_key, read) => read())
  vi.stubGlobal("blobDataUrl", async (blob) => `data:image/png;base64,${await blob.text()}`)
  vi.stubGlobal("reportClientError", () => {})
  vi.stubGlobal("$fetch", async (path) => {
    fetches.push(path)
    return new Blob([`${path}#${fetches.length}`], { type: "image/png" })
  })

  const { useAttachmentData } = await import("../../app/composables/useAttachmentData.ts")
  const drop = ref({
    id: "drop-a",
    kind: "markdown",
    content: "",
    html: '<img src="/f/pic.png"><video src="/f/clip.mp4"></video>',
    attachments: [
      { kind: "image", url: "https://drop.test/f/pic.png" },
      { kind: "video", url: "https://drop.test/f/clip.mp4" },
    ],
  })

  const scope = effectScope()
  const attached = scope.run(() => useAttachmentData(drop))

  assert.deepEqual(fetches, [], "Markdown waits for an image request")
  drop.value.kind = "html"
  await nextTick()
  assert.deepEqual(fetches, ["/f/pic.png"], "HTML starts loading the same image immediately")
  const firstImage = await attached.load("/f/pic.png")
  assert.equal(await attached.load("/f/pic.png"), firstImage, "cache hits within the same drop")
  const firstMedia = await attached.load("/f/clip.mp4")
  assert.equal(await attached.load("/f/clip.mp4"), firstMedia, "media cache hits within the same drop")
  assert.deepEqual(fetches, ["/f/pic.png", "/f/clip.mp4"])

  drop.value = { ...drop.value, id: "drop-b", kind: "markdown" }
  await nextTick()
  assert.equal(fetches.length, 2, "switching back restores deferred loading")
  const secondImage = await attached.load("/f/pic.png")
  const secondMedia = await attached.load("/f/clip.mp4")
  assert.ok(secondImage instanceof Blob, "Markdown sends the original blob to the frame")
  assert.equal(await secondImage.text(), "/f/pic.png#3")
  assert.notEqual(secondImage, firstImage, "drop.id change clears cached images")
  assert.notEqual(secondMedia, firstMedia, "drop.id change clears cached media")
  assert.deepEqual(fetches, ["/f/pic.png", "/f/clip.mp4", "/f/pic.png", "/f/clip.mp4"])

  scope.stop()
  const afterDispose = await attached.load("/f/pic.png")
  assert.notEqual(afterDispose, secondImage, "scope dispose clears cached images")
  assert.equal(fetches.length, 5)
})

test("DEFERRED_FILES_SCRIPT revokes created media object URLs on pagehide", () => {
  const html = planDocument("markdown", "", false, '<video data-drop-media="/f/demo.mp4"></video>')
  const match = html.match(/<script>([\s\S]*?)<\/script><\/body>/)
  assert.ok(match, "document includes deferred scripts")
  const deferredStart = match[1].indexOf(
    'const waiting = document.querySelectorAll("img[data-drop-image], [data-drop-media]");',
  )
  assert.ok(deferredStart > 0)
  const scriptEnd = match[1].indexOf("})();", deferredStart)
  const deferredScript = `(() => {\n  ${match[1].slice(deferredStart, scriptEnd + 5)}`

  const listeners = new Map()
  const media = {
    tagName: "VIDEO",
    dataset: { dropMedia: "/f/demo.mp4" },
    poster: "poster.png",
    readyState: 2,
    src: "",
    removeAttribute(name) {
      if (name === "data-drop-media") delete this.dataset.dropMedia
    },
  }
  const created = []
  const revoked = []
  const parent = { postMessage() {} }
  const run = new Function(
    "document",
    "parent",
    "addEventListener",
    "IntersectionObserver",
    "URL",
    "Blob",
    deferredScript,
  )
  run(
    {
      querySelectorAll(selector) {
        if (selector.includes("data-drop-media")) return media.dataset.dropMedia ? [media] : []
        return []
      },
      addEventListener() {},
    },
    parent,
    (type, fn) => listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    class {
      observe() {}
      unobserve() {}
    },
    {
      createObjectURL() {
        const url = `blob:null/${created.length + 1}`
        created.push(url)
        return url
      },
      revokeObjectURL(url) {
        revoked.push(url)
      },
    },
    Blob,
  )

  for (const onMessage of listeners.get("message") ?? []) {
    onMessage({ source: parent, data: { __drop: true, type: "file-data", path: "/f/demo.mp4", data: new Blob(["x"]) } })
  }
  assert.deepEqual(created, ["blob:null/1"])
  assert.equal(media.src, "blob:null/1")
  assert.deepEqual(revoked, [])

  for (const onPageHide of listeners.get("pagehide") ?? []) onPageHide({ persisted: true })
  assert.deepEqual(revoked, [], "a page kept in the back/forward cache keeps its media")

  for (const onPageHide of listeners.get("pagehide") ?? []) onPageHide({ persisted: false })
  assert.deepEqual(revoked, ["blob:null/1"])
})

test("CAPTURE resolves self-hosted modern-screenshot without referencing esm.sh", () => {
  assert.doesNotMatch(CAPTURE, /esm\.sh/)
  assert.match(CAPTURE, /\/vendor\/modern-screenshot\/index\.mjs\?v=\d+\.\d+\.\d+/)

  const resolveIn = (env) => {
    const fn = new Function(
      "drop",
      "parent",
      "window",
      "location",
      "document",
      "addEventListener",
      `${CAPTURE}\nreturn { screenshotUrl };`,
    )
    return fn(env.drop, env.parent, env.window, env.location, env.document, env.addEventListener)
  }

  // review.js resolves against the Drop origin from script.src.
  const win = {}
  const fromReview = resolveIn({
    drop: "https://drop.example",
    parent: win,
    window: win,
    location: { origin: "https://site.example" },
    document: { referrer: "" },
    addEventListener() {},
  })
  assert.match(fromReview.screenshotUrl(), /^https:\/\/drop\.example\/vendor\/modern-screenshot\/index\.mjs\?v=/)

  // Opaque-origin srcdoc iframe learns Drop's origin from parent's __drop message.
  let onMessage
  const parentWin = {}
  const fromIframe = resolveIn({
    drop: undefined,
    parent: parentWin,
    window: win,
    location: { origin: "null" },
    document: { referrer: "" },
    addEventListener(type, fn) {
      if (type === "message") onMessage = fn
    },
  })
  onMessage({ source: parentWin, origin: "https://drop.example", data: { __drop: true, type: "mode" } })
  assert.match(fromIframe.screenshotUrl(), /^https:\/\/drop\.example\/vendor\/modern-screenshot\/index\.mjs\?v=/)
})

test("deferring a document without image or media tags skips source and attachment discovery", async () => {
  const { deferAttachments } = await import("../../app/composables/useAttachmentData.ts")
  const html = '<p>Notes</p><a href="/f/photo.jpg">Photo</a>'
  const drop = {
    html,
    get content() {
      return assert.fail("scanned Markdown without an image or media tag in the rendered document")
    },
    get attachments() {
      return assert.fail("read attachments without an image or media tag in the rendered document")
    },
  }
  const url = new URL("https://drop.test")
  assert.equal(deferAttachments(drop, url), html)
  const path = "/F/00000000-0000-4000-8000-000000000000.PNG"
  assert.ok(deferAttachments({ html: `<IMG src="${path}">` }, url).includes(`data-drop-image="${path}"`))
})
