import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import {
  deferImages,
  deferMedia,
  deferPdfs,
  embeddedImagePaths,
  embeddedMediaPaths,
  embeddedPdfPaths,
} from "../../shared/embedded-images.ts"

const a = "11111111-1111-4111-8111-111111111111"
const b = "22222222-2222-4222-8222-222222222222"
const c = "33333333-3333-4333-8333-333333333333"

test("a doc's linked screenshots are inlined, not only its attachments", () => {
  // A pr-evidence doc: screenshots published as their own drops, embedded by their absolute fileUrl.
  const content = `![Before](https://drop.quiver.dk/f/${a}.png)\n![After](/f/${b}.webp?raw)`
  const html = `<img src="https://drop.quiver.dk/f/${a}.png"><img src="/f/${b}.webp?raw">`
  assert.deepEqual(embeddedImagePaths({ content, html }, "drop.quiver.dk", [`/f/${c}.png`]), [
    `/f/${a}.png`,
    `/f/${b}.webp`,
    `/f/${c}.png`,
  ])
})

test("attachments a doc no longer shows don't push the images it does show past the cap", () => {
  const stale = Array.from({ length: 75 }, (_, i) => `/f/${String(i).padStart(8, "0")}-0000-4000-8000-000000000000.png`)
  const paths = embeddedImagePaths({ html: `<img src="/f/${a}.png">` }, "drop.vitehub.dev", stale)
  assert.equal(paths.length, 60)
  assert.equal(paths[0], `/f/${a}.png`)
})

test("rendered images, video and audio take slots ahead of plain file links", () => {
  const ids = Array.from({ length: 60 }, (_, i) => `${String(i).padStart(8, "0")}-0000-4000-8000-000000000000`)
  const content = ids.flatMap((id) => ["png", "mp4"].map((ext) => `[link](/f/${id}.${ext})`)).join("\n")
  const links = ids.flatMap((id) => ["png", "mp4"].map((ext) => `<a href="/f/${id}.${ext}">link</a>`)).join("")
  const variants = ids.map((id, i) => `/f/${id}.png ${100 + i}w`).join(", ")
  const html = `${links}<img srcset="/f/${b}.webp 99w, ${variants}"><img src="/f/${a}.png"><video src="/f/${a}.mp4"></video><audio src="/f/${c}.mp3"></audio>`
  const images = embeddedImagePaths({ content, html }, "drop.vitehub.dev", [`/f/${a}.png`, `/f/${c}.png`])
  const media = embeddedMediaPaths({ content, html }, "drop.vitehub.dev", [`/f/${a}.mp4`, `/f/${b}.mp4`])
  assert.deepEqual(images.slice(0, 3), [`/f/${b}.webp`, `/f/${a}.png`, `/f/${c}.png`])
  assert.deepEqual(media.slice(0, 3), [`/f/${a}.mp4`, `/f/${c}.mp3`, `/f/${b}.mp4`])
  assert.equal(images.length, 60)
  assert.equal(media.length, 60)
  assert.match(deferImages(html, images), new RegExp(`data-drop-image="/f/${a}.png"`))
  assert.match(deferMedia(html, media), new RegExp(`data-drop-media="/f/${a}.mp4"`))
})

test("other files and other Drops' images stay links", () => {
  const html = `<a href="/f/${a}.zip">logs</a><img src="https://drop.vitehub.dev/f/${b}.png"><img src="https://drop.quiver.dk/f/${c}.png">`
  assert.deepEqual(embeddedImagePaths({ html }, "drop.quiver.dk"), [`/f/${c}.png`])
})

test("the same image twice is fetched once, and a long doc stops at 60", () => {
  const ids = Array.from({ length: 70 }, (_, i) => `${String(i).padStart(8, "0")}-0000-4000-8000-000000000000`)
  const html = ids.map((id) => `<img src="/f/${id}.png">`).join("\n")
  assert.equal(embeddedImagePaths({ html: html + html }, "drop.quiver.dk").length, 60)
  const markdown = ids.map((id) => `![](/f/${id}.png)`).join("\n")
  assert.equal(embeddedImagePaths({ content: markdown }, "drop.quiver.dk").length, 60)
  assert.deepEqual(embeddedImagePaths({ content: `![](/f/${a}.png)`, html: `<img src="/f/${a}.png">` }, "x"), [
    `/f/${a}.png`,
  ])
})

test("a Markdown doc's images wait in the frame, keyed by path; other images and links stay as they are", () => {
  const html = `<p><img src="https://drop.quiver.dk/f/${a}.png" alt="Before" loading="lazy"> <img src="/f/${b}.webp?raw" alt=""><img src="/f/${c}.png" srcset="/f/${c}.png 1x" sizes="100vw"></p><a href="/f/${a}.png">full size</a><img src="https://example.com/x.png"><img src="/f/${c}.png">`
  const deferred = deferImages(html, [`/f/${a}.png`, `/f/${b}.webp`])
  assert.match(
    deferred,
    new RegExp(
      `<img src="data:image/gif;base64,[^"]+" data-drop-image="/f/${a}.png" data-drop-src="https://drop.quiver.dk/f/${a}.png" alt="Before" loading="lazy">`,
    ),
  )
  assert.match(
    deferred,
    new RegExp(
      `<img src="data:image/gif;base64,[^"]+" data-drop-image="/f/${b}.webp" data-drop-src="/f/${b}.webp\\?raw" alt="">`,
    ),
  )
  assert.match(
    deferred,
    new RegExp(`<a href="/f/${a}.png">full size</a><img src="https://example.com/x.png"><img src="/f/${c}.png">$`),
  )
})

test("srcset candidates are deferred and srcset-only images get a placeholder", () => {
  const html = `<img src="/fallback.png" srcset="/f/${a}.png 1x, /f/${b}.webp 2x" sizes="50vw"><img srcset="/f/${b}.webp 1x, /f/${c}.png 2x" sizes="100vw">`
  const attachment = `/f/${a}.jpg`
  const paths = embeddedImagePaths({ html }, "drop.quiver.dk", [attachment])
  assert.deepEqual(paths, [`/f/${a}.png`, `/f/${b}.webp`, attachment, `/f/${c}.png`])
  const deferred = deferImages(html, paths)
  assert.match(
    deferred,
    new RegExp(
      `<img src="data:image/gif;base64,[^"]+" data-drop-image="/f/${a}.png" data-drop-src="/f/${a}.png"><img src="data:image/gif;base64,[^"]+" data-drop-image="/f/${b}.webp" data-drop-src="/f/${b}.webp">`,
    ),
  )
  assert.doesNotMatch(deferred, /srcset|sizes/)
})

test("a doc's videos and audio on this Drop are handed in too, and its attachments that play", () => {
  const html = `<video src="https://drop.quiver.dk/f/${a}.mp4" loop muted></video><audio src="/f/${b}.mp3"></audio><video src="https://drop.vitehub.dev/f/${c}.webm"></video><img src="/f/${c}.png">`
  const content = `![The flow](https://drop.quiver.dk/f/${a}.mp4){loop muted}\n![](/f/${b}.mp3)\n![](https://drop.vitehub.dev/f/${c}.webm)\n![](/f/${c}.png)`
  assert.deepEqual(embeddedMediaPaths({ content, html }, "drop.quiver.dk", [`/f/${c}.mov`, `/f/${c}.pdf`]), [
    `/f/${a}.mp4`,
    `/f/${b}.mp3`,
    `/f/${c}.mov`,
  ])
})

test("a Markdown doc's videos and audio wait in the frame without a source; other players stay as they are", () => {
  const html = `<span class="cm cm-video"><video src="https://drop.quiver.dk/f/${a}.mp4" controls playsinline preload="metadata" loop muted><a href="https://drop.quiver.dk/f/${a}.mp4">The flow</a></video></span><audio src="/f/${b}.mp3" controls></audio><video src="https://example.com/x.mp4" controls></video>`
  const deferred = deferMedia(html, [`/f/${a}.mp4`, `/f/${b}.mp3`])
  assert.match(
    deferred,
    new RegExp(
      `<video data-drop-media="/f/${a}.mp4" controls playsinline preload="metadata" loop muted><a href="https://drop.quiver.dk/f/${a}.mp4">`,
    ),
  )
  assert.match(deferred, new RegExp(`<audio data-drop-media="/f/${b}.mp3" controls>`))
  assert.match(deferred, /<video src="https:\/\/example.com\/x.mp4" controls>/)
})

// A PDF box as server/utils/markdown-document.ts renders `![title](src)` alone on a line.
const box = (src, title = "PDF") =>
  `<figure class="drop-embed" data-drop-src="${src}" data-kind="pdf" data-title="${title}"><a class="drop-embed-link" href="${src}">${title}</a></figure>`

test("a doc shows the pages of its first 10 PDF boxes on this Drop; links to PDFs and other files don't count", () => {
  const ids = Array.from({ length: 12 }, (_, i) => `${String(i).padStart(8, "0")}-0000-4000-8000-000000000000`)
  // Ten references to PDFs as plain links, then the one PDF the doc shows: a CV under a cover letter.
  const references = ids.slice(0, 10).map((id) => `<p><a href="/f/${id}.pdf">Reference</a></p>`)
  const unrelated = `<figure data-drop-src="/f/${b}.pdf"><figcaption>Not an embed</figcaption></figure>`
  const html = `${references.join("")}${unrelated}${box(`/f/${a}.pdf?raw`, "CV")}<p><img src="/f/${c}.png"></p>`
  assert.deepEqual(embeddedPdfPaths(html, "https://drop.example.com"), [`/f/${a}.pdf`])
  assert.ok(deferPdfs(html, "https://drop.example.com").includes(unrelated))

  const boxes = ids.map((id, i) => box(i % 2 ? `https://drop.example.com/f/${id}.pdf` : `/f/${id}.pdf`)).join("")
  assert.deepEqual(
    embeddedPdfPaths(boxes + box(`/f/${ids[0]}.pdf`), "https://drop.example.com"),
    ids.slice(0, 10).map((id) => `/f/${id}.pdf`),
  )
})

test("a PDF box on another Drop stays its link, and one on this Drop is handed its file", () => {
  const external =
    box(`https://other.example.com/f/${b}.pdf`, "Deck") + box(`http://drop.example.com/f/${b}.pdf`, "HTTP deck")
  const html = box(`https://drop.example.com/f/${a}.pdf`, "CV") + external
  assert.deepEqual(embeddedPdfPaths(html, "https://drop.example.com"), [`/f/${a}.pdf`])
  assert.equal(
    deferPdfs(html, "https://drop.example.com"),
    `<figure class="drop-embed" data-drop-src="https://drop.example.com/f/${a}.pdf" data-kind="pdf" data-drop-file="/f/${a}.pdf" data-title="CV"><a class="drop-embed-link" href="https://drop.example.com/f/${a}.pdf">CV</a></figure>` +
      external,
  )
})

test("only root PDF file URLs can claim attachment slots", () => {
  const path = `/f/${a}.pdf`
  const origin = "https://drop.example.com"
  for (const src of [`${origin}/preview${path}`, `${origin}/preview/..${path}`, `${origin}${path}?next=${path}`]) {
    const html = box(src)
    assert.deepEqual(embeddedPdfPaths(html, origin), [])
    assert.equal(deferPdfs(html, origin), html)
  }
})
