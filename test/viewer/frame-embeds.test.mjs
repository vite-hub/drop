import assert from "node:assert/strict"
import { Script } from "node:vm"
import { afterEach, expect, test, vi } from "vite-plus/test"
import { computed, effectScope, nextTick, onScopeDispose, ref, shallowRef, watch, watchEffect } from "vue"
import { useDocEmbeds } from "../../app/composables/useDocEmbeds.ts"
import { useViewerFrame } from "../../app/composables/useViewerFrame.ts"
import { answeredBy, frameAvatar } from "../../app/utils/frame-faces.ts"
import { injectRuntime } from "../../shared/plan-runtime.ts"
import { planDocument } from "../../shared/documents.ts"

const LINK = "k7f2q9m4x8wd"
const EMBED_URL = `/api/drops/${LINK}?embed=1`
const OTHER_LINK = "a1b2c3d4e5f6"
const ATTACHED = "/f/11111111-1111-4111-8111-111111111111.pdf"
const UNLISTED = "/f/22222222-2222-4222-8222-222222222222.pdf"
const RENDERED =
  `<figure class="drop-embed" data-drop-embed="${LINK}" data-title="Steps"></figure>` +
  `<figure class="drop-embed" data-drop-src="${ATTACHED}" data-kind="pdf" data-title="CV"></figure>` +
  `<figure class="drop-embed" data-drop-src="${UNLISTED}" data-kind="pdf" data-title="Old CV"></figure>`
const PRIVATE_HTML = "<!doctype html><html><body>Private source</body></html>"
vi.mock("../../skills/prototype/assets/picker.js?raw", () => {
  throw new Error("picker chunk unavailable")
})
const PAGE = { src: "data:image/png;base64,iVBORw0KGgo=", width: 1600, height: 2071 }
const PAGE_LINKS = [{ x: 118, y: 91, w: 327, h: 25, href: "https://example.com/" }]
let scope
let debounce = (fn) => fn

test("the Markdown frame only includes the media handlers its rendered HTML needs", () => {
  const image = '<img data-drop-image="/f/photo.png">'
  const video = '<video data-drop-media="/f/clip.mp4"></video>'
  const pdf = `<figure class="drop-embed" data-drop-file="${ATTACHED}"></figure>`
  for (const [body, files, embeds] of [
    ["<p>Text only</p>", false, false],
    [image, true, false],
    [video, true, false],
    [pdf, false, true],
    [RENDERED, false, true],
    [image + RENDERED, true, true],
  ]) {
    const html = planDocument("markdown", "", false, body)
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    assert.equal(
      scripts.some(([, source]) => source.includes("file-data")),
      files,
      body,
    )
    assert.equal(
      scripts.some(([, source]) => source.includes("embed-page-data")),
      embeds,
      body,
    )
    for (const [, source] of scripts) assert.doesNotThrow(() => new Script(source))
  }
})

afterEach(() => {
  scope?.stop()
  vi.unstubAllGlobals()
  debounce = (fn) => fn
})

// The figures of the rendered HTML, as an inert template would parse them.
const figures = (html) =>
  Array.from(html.matchAll(/<figure ([^>]*)>/g), ([, attrs]) => {
    const map = new Map(Array.from(attrs.matchAll(/([\w-]+)="([^"]*)"/g), ([, name, value]) => [name, value]))
    return { getAttribute: (name) => map.get(name) ?? null, hasAttribute: (name) => map.has(name) }
  })

function viewer(kind, fetch = async () => ({ kind: "html", content: PRIVATE_HTML }), errors, pinned = ref([])) {
  const drop = ref({ id: "doc", kind, content: "", html: RENDERED })
  const ready = ref(false)
  const editable = ref(false)
  const clicks = []
  const ask = vi.fn()
  const annotation = vi.fn()
  const states = []
  const sent = []
  const request = vi.fn(fetch)
  const pdfs = []
  const drawn = []
  let receive
  for (const [name, value] of Object.entries({
    computed,
    ref,
    shallowRef,
    watch,
    watchEffect,
    answeredBy,
    frameAvatar,
    onScopeDispose,
    onMounted: () => {},
    useCopy: () => ({ copy: () => {} }),
    useColorMode: () => ref("dark"),
    useMounted: () => ref(true),
    useBase64: () => ({ base64: ref("") }),
    useRequestURL: () => new URL("http://localhost"),
    useDocFrames: () => ({ element: ref(null), shown: ref(1), spareElements: () => [], ask }),
    useAttachmentData: () => ({
      ready: ref(true),
      deferred: ref(false),
      load: request,
      inline: (html) => html,
      // The doc's PDF boxes on this Drop: the first is among the 10 it shows, the second past them.
      pdfs: ref([ATTACHED]),
      pdfOf: (src) => src,
    }),
    useDocEmbeds,
    useDebounceFn: (fn) => debounce(fn),
    useEventListener: () => {},
    useToast: () => ({ add: () => {} }),
    useViewerQuiz: () => ({ receive: () => {} }),
    useDropFrame: (_frame, _origin, _spares, handler) => {
      receive = handler
      return {
        ready,
        send: (message) => {
          if (message.type === "editable") states.push(message.on)
          if (["embed-data", "embed-page-data", "file-data", "markers"].includes(message.type)) sent.push(message)
        },
      }
    },
    reportClientError: () => {},
    // pdf.js and FileReader live in the browser (test/viewer/pdf-pages-browser.test.mjs covers pdf-pages).
    openPdf: async (src) => {
      const pdf = { src, numPages: src.includes("long") ? 42 : 2, loadingTask: { destroy: vi.fn(async () => {}) } }
      pdfs.push(pdf)
      return pdf
    },
    renderPage: async (pdf, page) => {
      drawn.push(page)
      if (pdf.src.includes("broken")) throw new Error("Invalid page content")
      return { ...PAGE, page }
    },
    pageLinks: async () => PAGE_LINKS,
    blobDataUrl: async (blob) => `data:${blob.type};base64,${Buffer.from(await blob.text()).toString("base64")}`,
    // The browser parses the trusted rendered HTML in an inert template, never the frame's requested links.
    document: {
      createElement: (tag) => {
        assert.equal(tag, "template")
        const template = {
          innerHTML: "",
          content: {
            querySelectorAll: (selector) => {
              assert.equal(selector, "figure.drop-embed")
              assert.equal(template.innerHTML, drop.value.html)
              return figures(template.innerHTML)
            },
          },
        }
        return template
      },
    },
    $fetch: request,
  }))
    vi.stubGlobal(name, value)
  scope = effectScope()
  scope.run(() =>
    useViewerFrame({
      drop,
      editable,
      editAt: (point) => clicks.push(point),
      frame: ref(null),
      app: {
        files: ref({ "index.html": PRIVATE_HTML }),
        pages: ref(["index.html"]),
        page: ref("index.html"),
        location: ref("/"),
      },
      pinned,
      inset: ref(0),
      bottom: ref(0),
      width: ref("readable"),
      annotations: {
        receive: annotation,
        frameTool: ref("browse"),
        penStyle: ref({}),
        overlays: {},
        draftingArea: ref(null),
        popover: ref(null),
        onCancelShot: () => {},
      },
      errors,
    }),
  )
  return { drop, sent, request, receive, pdfs, drawn, ready, editable, states, clicks, ask, annotation }
}

test("markers resend when a cold agent logo loads without a comment update", async () => {
  const pinned = ref([
    {
      id: "thread",
      authorId: "reader",
      replies: [{ authorId: "agent", agent: { name: "Codex", image: "/agents/codex.svg" } }],
    },
  ])
  const { ready, sent } = viewer("markdown", undefined, undefined, pinned)
  ready.value = true
  await nextTick()
  const markerImages = () =>
    sent.filter(({ type }) => type === "markers").map(({ markers }) => markers[0].repliers[0].image)
  assert.deepEqual(markerImages(), [null])
  await vi.dynamicImportSettled()
  expect(markerImages()).toEqual([null, expect.stringMatching(/^data:image\/svg\+xml,/)])
})

test("markers credit the agent that started a thread and show the responsible account", async () => {
  const pinned = ref([
    {
      id: "thread",
      authorId: "reader",
      authorName: "Max",
      authorImage: "/max.png",
      agent: { name: "Codex", image: "/agents/codex.svg" },
      replies: [],
    },
  ])
  const { ready, sent } = viewer("markdown", undefined, undefined, pinned)
  ready.value = true
  await nextTick()
  await vi.dynamicImportSettled()
  const marker = sent.findLast(({ type }) => type === "markers").markers[0]
  assert.equal(marker.author, "Codex (Max)")
  assert.match(marker.image, /^data:image\/svg\+xml,/)
})

test("a frame stops formatting errors at its report limit and keeps logging to the console", () => {
  const html = injectRuntime("<p>App</p>", false, 0, true)
  const source = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(([, code]) =>
    code.includes('"runtime-error"'),
  )
  const messages = []
  const original = vi.fn()
  const logger = { error: original }
  const listeners = {}
  new Script(source[1]).runInNewContext({
    console: logger,
    addEventListener: (name, listener) => (listeners[name] = listener),
    parent: { postMessage: (message) => messages.push(message.message) },
  })
  logger.error("0")
  for (let i = 0; i < 20; i++) logger.error(String(i))
  const payload = { toJSON: vi.fn(() => "large") }
  logger.error(payload)
  listeners.unhandledrejection({ reason: payload })
  assert.deepEqual(
    messages,
    Array.from({ length: 20 }, (_, i) => String(i)),
  )
  assert.equal(original.mock.calls.length, 22)
  assert.equal(original.mock.lastCall[0], payload)
  assert.equal(payload.toJSON.mock.calls.length, 0)
})

test("an error the open page reports is sent for the version that threw it, and the viewer shows what Drop stored", async () => {
  const errors = ref([])
  const flushes = []
  debounce = (fn) => () => flushes.push(fn)
  const kept = [{ kind: "error", message: "TypeError: x", count: 3, lastAt: 1 }]
  const { drop, receive, request } = viewer(
    "html",
    async (_url, { body }) => (body.version === 2 ? { errors: kept } : undefined),
    errors,
  )
  drop.value = { ...drop.value, version: 2, trashedAt: null }
  const boom = { type: "runtime-error", kind: "error", message: "TypeError: x", source: "https://example.com/a.js:1:2" }
  receive(boom)
  await flushes.pop()()
  assert.deepEqual(errors.value, kept, "the list Drop stored, as read_drop shows it")
  receive({ ...boom, message: "Late" })
  drop.value = { ...drop.value, version: 3 }
  await flushes.pop()()
  assert.equal(request.mock.calls[1][1].body.version, 2, "the batch keeps the version it was reported on")
  assert.deepEqual(errors.value, kept, "the viewer moved on, so v2's list stays out")
  drop.value = { ...drop.value, version: 1 }
  receive(boom)
  await flushes.pop()()
  assert.deepEqual(errors.value, kept, "Drop stored nothing for an old version")
})

for (const kind of ["html", "app"])
  test(`${kind} frames cannot fetch another drop's source or title through the embed bridge`, async () => {
    const { receive, request, sent } = viewer(kind)
    receive({ type: "embeds", links: [LINK, OTHER_LINK, ATTACHED] })
    receive({ type: "embed-page", link: ATTACHED, page: 1 })
    await nextTick()
    assert.equal(request.mock.calls.length, 0)
    assert.deepEqual(sent, [])
  })

test("the viewer reports missing files for print and keeps late downloads out of the next doc", async () => {
  const old = Promise.withResolvers()
  const { drop, receive, sent } = viewer("markdown", (path) =>
    path === "/f/old.mp4" ? old.promise : Promise.resolve(path === "/f/pic.png" ? PAGE.src : null),
  )
  receive({ type: "files", paths: ["/f/old.mp4"] })
  drop.value = { ...drop.value, id: "next" }
  await nextTick()
  receive({ type: "files", paths: ["/f/pic.png", "/f/missing.png"] })
  old.resolve(new Blob(["old"]))
  await old.promise
  assert.deepEqual(sent, [
    { type: "file-data", path: "/f/pic.png", data: PAGE.src },
    { type: "file-data", path: "/f/missing.png", data: null },
  ])
})

test("Markdown frames may fetch only links in their server-rendered embed boxes", async () => {
  const { receive, request, sent } = viewer("markdown")
  receive({ type: "embeds", links: [OTHER_LINK, LINK] })
  await vi.waitFor(() => assert.equal(sent.length, 1))
  assert.deepEqual(request.mock.calls, [[EMBED_URL]])
  assert.equal(sent[0].type, "embed-data")
  assert.equal(sent[0].link, LINK)
  assert.equal(sent[0].kind, "html")
  assert.ok(sent[0].html.includes("Private source"))
  assert.ok(sent[0].html.includes('classList.toggle("dark", true)'))
})

// What the viewer reads for each kind of drop, as the reader: the detail, then its file.
const DROPS = {
  pdf: { kind: "file", filename: "deck.pdf", title: "Deck", url: "https://drop.example.com/f/deck.pdf" },
  image: { kind: "image", filename: "shot.png", title: "Shot", url: "https://drop.example.com/f/shot.png" },
  video: { kind: "file", filename: "demo.mp4", title: "Demo", url: "https://drop.example.com/f/demo.mp4" },
  doc: { kind: "markdown", filename: "notes.md", title: "Notes" },
  zip: { kind: "file", filename: "data.zip", title: "Data", url: "https://drop.example.com/f/data.zip" },
}
const reader = (found, pins = {}) =>
  async function (url, options) {
    if (url === EMBED_URL) {
      if (!found) throw new Error("Forbidden")
      return found
    }
    if (url === `/api/drops/${LINK}/pdf-pins`) return pins
    assert.equal(options.responseType, "blob")
    assert.equal(options.signal.aborted, false)
    return new Blob(["bytes"], { type: url.endsWith(".png") ? "image/png" : "video/mp4" })
  }

test("a doc's box answers with a PDF's page count, an image, or a video, and says which drops can show", async () => {
  const answers = {}
  for (const [name, found] of Object.entries({ ...DROPS, private: null })) {
    const { receive, sent, pdfs } = viewer("markdown", reader(found))
    receive({ type: "embeds", links: [LINK] })
    await vi.waitFor(() => assert.equal(sent.length, 1))
    const { type, link, ...data } = sent[0]
    assert.deepEqual({ type, link }, { type: "embed-data", link: LINK })
    answers[name] = data
    if (name === "pdf")
      assert.deepEqual(
        pdfs.map(({ src }) => src),
        [DROPS.pdf.url],
      )
    scope.stop()
  }
  assert.deepEqual(answers.pdf, { kind: "pdf", pages: 2, title: "Deck", href: `/d/${LINK}` })
  assert.equal(answers.image.kind, "image")
  assert.ok(answers.image.data instanceof Blob)
  assert.equal(answers.image.data.type, "image/png")
  assert.equal(await answers.image.data.text(), "bytes")
  assert.equal(answers.video.kind, "video")
  assert.equal(answers.video.mime, "video/mp4")
  assert.ok(answers.video.data instanceof Blob)
  for (const name of ["doc", "zip"])
    assert.deepEqual(answers[name], {
      error: `“${DROPS[name].title}” can't show here. Only HTML, PDF, image and video drops can show inside a doc.`,
    })
  assert.deepEqual(answers.private, { error: "This drop is private, expired, or deleted, so it can't show here." })
})

test("a Markdown prototype embed answers with its fallback when the picker chunk fails", async () => {
  const { receive, sent } = viewer(
    "markdown",
    reader({ kind: "html", title: "Prototype", content: '<section data-variant="One">One</section>' }),
  )
  receive({ type: "embeds", links: [LINK] })
  await vi.waitFor(() =>
    assert.deepEqual(sent, [{ type: "embed-data", link: LINK, error: "This drop couldn't load here." }]),
  )
})

test("linked PDF pages share one request for pins and draw only their own", async () => {
  const pins = {
    1: [{ n: 4, x: 100, y: 200 }],
    2: [
      { n: 1, x: 100, y: 200 },
      { n: 2, x: 100, y: 200, w: 300, h: 50 },
      { n: 3, x: 100, y: 200, resolved: true },
    ],
  }
  const { receive, request, sent, pdfs } = viewer("markdown", reader({ ...DROPS.pdf, url: "/f/long.pdf" }, pins))
  for (const page of [2, 1, 3]) receive({ type: "embed-page", link: LINK, page })
  await vi.waitFor(() => assert.equal(sent.length, 3))
  for (const page of [2, 1, 3]) {
    assert.deepEqual(
      sent.find((message) => message.page === page),
      {
        type: "embed-page-data",
        link: LINK,
        ...PAGE,
        page,
        links: PAGE_LINKS,
        pins: pins[page] ?? [],
      },
    )
  }
  assert.deepEqual(request.mock.calls.map(([url]) => url).sort(), [`/api/drops/${LINK}/pdf-pins`, EMBED_URL])
  assert.equal(pdfs.length, 1)
})

test("a PDF attached to the doc answers by its path, with no pins; one past the cap says so and links it", async () => {
  const { receive, request, sent, pdfs } = viewer("markdown")
  receive({ type: "embeds", links: [UNLISTED, ATTACHED, "/f/33333333-3333-4333-8333-333333333333.pdf"] })
  receive({ type: "embed-page", link: UNLISTED, page: 1 })
  await vi.waitFor(() => assert.equal(sent.length, 2))
  assert.deepEqual(
    sent.find((message) => message.link === UNLISTED),
    {
      type: "embed-data",
      link: UNLISTED,
      error: "Only the first 10 attached PDFs show inside a doc; open it: ",
      href: UNLISTED,
    },
  )
  assert.deepEqual(
    sent.find((message) => message.link === ATTACHED),
    { type: "embed-data", link: ATTACHED, kind: "pdf", pages: 2, title: "CV", href: ATTACHED },
  )
  receive({ type: "embed-page", link: ATTACHED, page: 1 })
  await vi.waitFor(() => assert.equal(sent.length, 3))
  assert.deepEqual(sent[2], { type: "embed-page-data", link: ATTACHED, ...PAGE, page: 1, links: PAGE_LINKS, pins: [] })
  assert.deepEqual(request.mock.calls, [])
  assert.deepEqual(
    pdfs.map(({ src }) => src),
    [ATTACHED],
  )
})

// A PDF drop whose file the test swaps, as a new version of it does, and whose detail can be held on its way.
function versioned() {
  const state = { url: "https://drop.example.com/f/v1.pdf", held: Promise.resolve() }
  const fetch = async (url) => {
    if (url === EMBED_URL) {
      const found = { ...DROPS.pdf, url: state.url }
      await state.held
      return found
    }
    if (url === `/api/drops/${LINK}/pdf-pins`) return {}
    throw new Error(url)
  }
  return { state, fetch }
}

test("updating a doc stops its linked videos and the new frame checks access again", async () => {
  const started = Promise.withResolvers()
  let allowed = true
  const { drop, receive, sent } = viewer("markdown", async (path, options) => {
    if (path === EMBED_URL) return allowed ? DROPS.video : null
    started.resolve(options.signal)
    return new Promise((_, reject) => {
      options.signal?.addEventListener("abort", () => reject(options.signal.reason))
    })
  })
  receive({ type: "embeds", links: [LINK] })
  const signal = await started.promise
  allowed = false
  drop.value = { ...drop.value, version: 2 }
  await nextTick()
  assert.equal(signal?.aborted, true)
  receive({ type: "embeds", links: [LINK] })
  await vi.waitFor(() => assert.equal(sent.length, 1))
  assert.match(sent[0].error, /private/)
})

test("opening an embedded image uses the version shown even if an older download finishes last", async () => {
  const started = Promise.withResolvers()
  const first = Promise.withResolvers()
  let url = DROPS.image.url
  const { receive, sent, annotation } = viewer("markdown", async (path) => {
    if (path === EMBED_URL) return { ...DROPS.image, url }
    if (path === DROPS.image.url) {
      started.resolve()
      return first.promise
    }
    return new Blob(["new"], { type: "image/png" })
  })

  receive({ type: "embeds", links: [LINK] })
  await started.promise
  url = "https://drop.example.com/f/new.png"
  receive({ type: "ready" })
  receive({ type: "embeds", links: [LINK] })
  await vi.waitFor(() => assert.equal(sent.length, 1))
  assert.equal(await sent[0].data.text(), "new")
  first.resolve(new Blob(["old"], { type: "image/png" }))
  await new Promise((resolve) => setImmediate(resolve))

  receive({ type: "image", src: "blob:current", embed: LINK })
  assert.equal(annotation.mock.lastCall[0].src, url)
  assert.equal(sent.length, 1)
})

test("after a new version of an embedded PDF drop, the reloaded doc draws its pages from the new file", async () => {
  const { state, fetch } = versioned()
  const { receive, sent, pdfs } = viewer("markdown", fetch)
  receive({ type: "embeds", links: [LINK] })
  receive({ type: "embed-page", link: LINK, page: 1 })
  await vi.waitFor(() => assert.equal(sent.length, 2))
  state.url = "https://drop.example.com/f/v2.pdf"
  // The frame reloads (theme, width, zen, a new version of the doc) and asks again.
  receive({ type: "ready" })
  receive({ type: "embeds", links: [LINK] })
  receive({ type: "embed-page", link: LINK, page: 1 })
  await vi.waitFor(() => assert.equal(sent.length, 4))
  assert.deepEqual(
    pdfs.map(({ src }) => src),
    ["https://drop.example.com/f/v1.pdf", "https://drop.example.com/f/v2.pdf"],
  )
  assert.equal(sent[3].type, "embed-page-data")
})

test("an answer still on its way when the frame reloads is dropped, and the reloaded frame gets its own", async () => {
  const { state, fetch } = versioned()
  let release
  state.held = new Promise((resolve) => (release = resolve))
  const { receive, sent, pdfs } = viewer("markdown", fetch)
  receive({ type: "embeds", links: [LINK] })
  receive({ type: "embed-page", link: LINK, page: 1 })
  await new Promise((resolve) => setTimeout(resolve, 10))
  state.url = "https://drop.example.com/f/v2.pdf"
  state.held = Promise.resolve()
  receive({ type: "ready" })
  receive({ type: "embeds", links: [LINK] })
  receive({ type: "embed-page", link: LINK, page: 1 })
  await vi.waitFor(() => assert.equal(sent.length, 2))
  release()
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(sent.length, 2)
  assert.deepEqual(
    sent.map(({ type, href }) => [type, href]),
    [
      ["embed-data", `/d/${LINK}`],
      ["embed-page-data", undefined],
    ],
  )
  assert.deepEqual(
    pdfs.map(({ src }) => src),
    ["https://drop.example.com/f/v2.pdf"],
  )
})

test("a page on its way when the doc is pinned still arrives, since the frame that asked for it stays", async () => {
  const { state, fetch } = versioned()
  let release
  state.held = new Promise((resolve) => (release = resolve))
  const { drop, receive, sent } = viewer("markdown", fetch)
  receive({ type: "embed-page", link: LINK, page: 1 })
  await new Promise((resolve) => setTimeout(resolve, 10))
  // Pinning or unpinning replaces the doc's detail with a copy (useDrops), at the same version.
  drop.value = { ...drop.value, pinned: true }
  await nextTick()
  release()
  await vi.waitFor(() => assert.equal(sent.length, 1))
  assert.equal(sent[0].type, "embed-page-data")
  assert.equal(sent[0].page, 1)
})

test("pages still queued when the frame reloads are neither opened nor drawn", async () => {
  const { receive, sent, drawn, pdfs } = viewer("markdown", reader(DROPS.pdf))
  let finish
  const first = new Promise((resolve) => (finish = resolve))
  vi.stubGlobal("renderPage", async (_pdf, page) => {
    drawn.push(page)
    if (page === 1) await first
    return { ...PAGE, page }
  })
  receive({ type: "embed-page", link: LINK, page: 1 })
  await vi.waitFor(() => assert.deepEqual(drawn, [1]))
  receive({ type: "embed-page", link: LINK, page: 2 })
  await new Promise((resolve) => setTimeout(resolve, 10))
  receive({ type: "ready" })
  finish()
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(drawn, [1], "page 2 waited behind page 1 and was for the frame that went")
  assert.deepEqual(sent, [])
  assert.equal(pdfs.length, 1)
})

test("a stalled PDF does not block the next version of a document", async () => {
  const { drop, receive, sent } = viewer("markdown", reader(DROPS.pdf))
  const stalled = Promise.withResolvers()
  const open = vi.fn(globalThis.openPdf).mockImplementationOnce((_src, signal) => {
    signal?.addEventListener("abort", () => stalled.reject(signal.reason))
    return stalled.promise
  })
  vi.stubGlobal("openPdf", open)
  receive({ type: "embed-page", link: LINK, page: 1 })
  await vi.waitFor(() => assert.equal(open.mock.calls.length, 1))
  drop.value = { ...drop.value, version: 2 }
  await nextTick()
  receive({ type: "embed-page", link: LINK, page: 2 })
  await vi.waitFor(() => assert.equal(sent.length, 1))
  assert.equal(sent[0].page, 2)
})

test("a new version of the doc closes the PDFs it had open", async () => {
  const { drop, receive, sent, pdfs } = viewer("markdown", reader(DROPS.pdf))
  receive({ type: "embed-page", link: LINK, page: 1 })
  await vi.waitFor(() => assert.equal(sent.length, 1))
  drop.value = { ...drop.value, version: 2 }
  await vi.waitFor(() => assert.equal(pdfs[0].loadingTask.destroy.mock.calls.length, 1))
})

test("a PDF of 42 pages draws its page 42, and the viewer closes its PDFs when the drop changes", async () => {
  const { drop, receive, sent, pdfs } = viewer(
    "markdown",
    reader({ ...DROPS.pdf, url: "https://drop.example.com/f/long.pdf" }),
  )
  // Past the last page, the last page, already on its way.
  receive({ type: "embed-page", link: LINK, page: 42 })
  receive({ type: "embed-page", link: LINK, page: 43 })
  await vi.waitFor(() => assert.equal(sent.length, 1))
  assert.equal(sent[0].page, 42)
  drop.value = { id: "next", kind: "markdown", content: "", html: "" }
  await vi.waitFor(() => assert.equal(pdfs[0].loadingTask.destroy.mock.calls.length, 1))
})

test("a page asked for again is drawn once, until the doc loads again", async () => {
  const { receive, sent, drawn, pdfs } = viewer("markdown", reader(DROPS.pdf))
  receive({ type: "embed-page", link: LINK, page: 1 })
  receive({ type: "embed-page", link: LINK, page: 1 })
  await vi.waitFor(() => assert.equal(sent.length, 1))
  receive({ type: "embed-page", link: LINK, page: 1 })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(drawn, [1])
  assert.equal(sent.length, 1)
  // A new document in the frame (a new version, a reload) has none of the pages.
  receive({ type: "ready" })
  receive({ type: "embed-page", link: LINK, page: 1 })
  await vi.waitFor(() => assert.equal(sent.length, 2))
  assert.deepEqual(drawn, [1, 1])
  assert.equal(pdfs.length, 1, "reloading the same version reuses the open PDF")
})

test("a page the viewer can't draw answers with why, so the doc stops waiting for it", async () => {
  const { receive, sent } = viewer("markdown", reader({ ...DROPS.pdf, url: "https://drop.example.com/f/broken.pdf" }))
  receive({ type: "embed-page", link: LINK, page: 2 })
  await vi.waitFor(() => assert.equal(sent.length, 1))
  assert.deepEqual(sent[0], { type: "embed-page-data", link: LINK, page: 2, error: "Page 2 couldn't be drawn." })
})

test("a pending embed cannot deliver its source after the viewer changes to an HTML drop", async () => {
  let finish
  const { drop, receive, request, sent } = viewer("markdown", () => new Promise((resolve) => (finish = resolve)))
  receive({ type: "embeds", links: [LINK] })
  assert.equal(request.mock.calls.length, 1)
  drop.value = { id: "attacker", kind: "html", content: PRIVATE_HTML, html: "" }
  finish({ kind: "html", content: PRIVATE_HTML })
  await nextTick()
  await nextTick()
  assert.deepEqual(sent, [])
})

test("returning from Save sends editability to the replacement reader of the same version", async () => {
  const { ready, receive, editable, states, clicks, ask } = viewer("markdown")
  const click = { type: "edit-at", id: 1 }
  editable.value = true
  await nextTick()
  ready.value = true
  receive({ type: "ready" })
  receive(click)
  editable.value = false
  await nextTick()
  receive(click)
  editable.value = true
  await nextTick()
  states.length = 0
  receive({ type: "ready" })
  assert.deepEqual(states, [true])
  receive(click)
  assert.equal(clicks.length, 2)
  assert.equal(ask.mock.calls.length, 0)
  const point = { blocks: [["p", "Hello"]], index: 0, offset: 1 }
  ask.mockResolvedValueOnce({ type: "edit-point", id: 1, point })
  assert.deepEqual(await clicks[1](), point)
  ask.mockResolvedValueOnce({ type: "edit-point", id: 2, point })
  assert.equal(await clicks[1](), undefined, "a different click cannot supply the insertion position")
})

test("a dropped detail request answers repeated embeds once per box and retries on reload", async () => {
  const pending = Promise.withResolvers()
  const { receive, sent, request } = viewer("markdown", () => pending.promise)
  receive({ type: "embeds", links: [LINK] })
  receive({ type: "embeds", links: [LINK] })
  assert.equal(request.mock.calls.length, 1)
  pending.reject(new TypeError("Failed to fetch"))
  await vi.waitFor(() => assert.equal(sent.length, 2))
  for (const answer of sent) assert.match(answer.error, /private, expired, or deleted/)
  request.mockResolvedValueOnce(DROPS.pdf)
  receive({ type: "ready" })
  receive({ type: "embeds", links: [LINK] })
  await vi.waitFor(() => assert.equal(sent.at(-1).kind, "pdf"))
  assert.equal(request.mock.calls.length, 2)
})
