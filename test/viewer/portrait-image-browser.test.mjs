import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { typesetStylesheet } from "comark-ui/client"
import { chromium } from "playwright"
import { test } from "vite-plus/test"
import { renderMarkdownDocument } from "../../server/utils/markdown-document.ts"
import { siteTile } from "../../shared/site-tile.ts"
import { migrate } from "../cost/harness.mjs"

migrate()

test("Markdown image width caps are rendered without typed CSS attributes", async () => {
  const image = "https://portrait.test/portrait.svg"
  const markdown = `**![Sized](${image}){width="400" height="1000"}**

![Width only](${image}){width="80"}

![Plain](${image})`
  const document = await renderMarkdownDocument(async () => markdown, "/f/image-widths.md", "image-widths.md")
  assert.match(document, /<img(?=[^>]+alt="Sized")(?=[^>]+style="--drop-image-width:400px")/)
  assert.match(document, /<img(?=[^>]+alt="Width only")(?=[^>]+style="--drop-image-width:80px")/)
  assert.doesNotMatch(document, /<img(?=[^>]+alt="Plain")(?=[^>]+--drop-image-width)/)
})

test("an image with its text on the next line of the paragraph is a figure, with that line as its caption", async () => {
  const image = "https://portrait.test/photo.svg"
  const markdown = `![Line](${image})
**18 Jul 2022.** Wat Arun.

[![Linked](${image})](https://example.com)
Under a linked image.

![Same line](${image}) beside it.

Before ![In a sentence](${image})
and after.

![Alone](${image})`
  const document = await renderMarkdownDocument(async () => markdown, "/f/captioned.md", "captioned.md")
  const figures = [
    ...document.matchAll(
      /<figure>\s*(?:<a\b[^>]*>)?<img[^>]+alt="([^"]+)"[\s\S]*?<figcaption>\s*([\s\S]*?)\s*<\/figcaption>/g,
    ),
  ]
  assert.deepEqual(
    figures.map(([, alt, caption]) => [alt, caption]),
    [
      ["Line", "<strong>18 Jul 2022.</strong> Wat Arun."],
      ["Linked", "Under a linked image."],
    ],
  )
  assert.equal(document.match(/<figure>/g).length, 2)
})

test("a direct Markdown page fits a portrait photo in the window and shows long captures at their own size, without stretching the zoom or resizing screenshots", async () => {
  const origin = "https://portrait.test"
  const path = "/f/portrait.md"
  const image = `${origin}/portrait.svg`
  const photo = `${origin}/photo.svg`
  const markdown = `:::screenshot{src="${image}" alt="Screenshot"}
::::annotation{x=5 y=5 w=20 h=20}
Mark.
::::
:::

:::screenshot{src="${image}" alt="Small screenshot" viewport="200x500"}
:::

**![Bold portrait](${image})**

![Photo](${photo})

**![Bold photo](${photo})**

![Captioned photo](${photo})
**18 Jul 2022.** Wat Arun.

![Title caption wide](${photo} "A title caption"){.wide}

![Next-line caption wide](${photo}){.wide}
A next-line caption.

| Photo |
| --- |
| ![Table portrait](${image}){link="https://vite.dev/guide/"} |

![Sized portrait](${image}){width="400" height="1000"}

![Thumbnail](${image}){width="80" height="200"}

![Width-only thumbnail](${image}){width="80"}

[the guide](https://vite.dev/guide/)
`
  const document = await renderMarkdownDocument(async () => markdown, path, "portrait.md")
  assert.match(document, /<strong><img[^>]+alt="Bold portrait"/)
  assert.match(document, /<figure[^>]*>\s*<img(?=[^>]+alt="Title caption wide")(?=[^>]+class="wide")/)
  assert.match(document, /<figure>\s*<img(?=[^>]+alt="Next-line caption wide")(?=[^>]+class="wide")/)
  assert.match(document, /<td><img(?=[^>]+alt="Table portrait")(?=[^>]+data-zoom-thumb)(?=[^>]+loading="lazy")/)
  assert.match(document, /<img(?=[^>]+alt="Sized portrait")(?=[^>]+width="400")(?=[^>]+height="1000")/)
  assert.match(document, /<img(?=[^>]+class="cp-img")(?=[^>]+src="\/api\/favicons\/vite\.dev")/)
  const [localStyles, shell, zoom, mediumZoom] = await Promise.all(
    [
      "../../shared/typeset.css",
      "../../shared/document-shell.css",
      "../../public/document-zoom.js",
      "../../node_modules/medium-zoom/dist/medium-zoom.min.js",
    ].map((file) => readFile(new URL(file, import.meta.url), "utf8")),
  )

  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const resizeErrors = []
    page.on("pageerror", (error) => {
      if (error.message.includes("ResizeObserver loop")) resizeErrors.push(error.message)
    })
    await page.route(`${origin}${path}`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: document.replace(
          "</head>",
          `<style>${typesetStylesheet(".typeset")}${localStyles}${shell}</style></head>`,
        ),
      }),
    )
    await page.route(image, (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="1000"><rect width="400" height="1000"/></svg>',
      }),
    )
    await page.route(photo, (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800"/></svg>',
      }),
    )
    await page.route(`${origin}/api/favicons/vite.dev`, (route) =>
      route.fulfill({ contentType: "image/svg+xml", body: siteTile("vite") }),
    )
    await page.route(`${origin}/document-zoom.js`, (route) =>
      route.fulfill({ contentType: "text/javascript", body: zoom }),
    )
    await page.route(`${origin}/vendor/medium-zoom/medium-zoom.min.js`, (route) =>
      route.fulfill({ contentType: "text/javascript", body: mediumZoom }),
    )
    await page.goto(`${origin}${path}`)

    const screenshot = page.locator(".ca-frame img").first()
    assert.equal(await screenshot.evaluate((img) => getComputedStyle(img).maxHeight), "none")
    await page.locator('img[alt="Bold portrait"][data-tall]').waitFor()

    for (const [alt, expected] of [
      // A capture at least twice as tall as it is wide keeps its size, however tall: a reader scrolls past it.
      ["Bold portrait", [400, 1000]],
      // A portrait photo fits the window: 70% of its 800px.
      ["Photo", [420, 560]],
      ["Bold photo", [420, 560]],
      ["Title caption wide", [600, 800]],
      ["Next-line caption wide", [600, 800]],
      // A screenshot captured at 2x shows at its viewport width, not stretched to the column (onmax/comark-ui#510).
      ["Small screenshot", [200, 500]],
      // A thumbnail: comark-zoom gives an image in a table cell with no size written a 3:2 box.
      ["Table portrait", [96, 64]],
      ["Sized portrait", [400, 1000]],
      ["Thumbnail", [80, 200]],
      ["Width-only thumbnail", [80, 200]],
    ]) {
      const portrait = page.locator(`img[alt="${alt}"]`)
      await portrait.scrollIntoViewIfNeeded()
      await portrait.evaluate((img) => img.decode())
      const { width, height } = await portrait.boundingBox()
      assert.deepEqual([width, height], expected, alt)
    }

    // The line under a photo is its caption: centered below it, not beside its bottom corner.
    const captioned = await page.locator('img[alt="Captioned photo"]').boundingBox()
    const line = await page.locator("figure:has(img[alt='Captioned photo']) figcaption > strong").boundingBox()
    assert.deepEqual([captioned.width, captioned.height], [420, 560])
    assert.ok(line.x > captioned.x && line.x + line.width < captioned.x + captioned.width)
    assert.ok(line.y >= captioned.y + captioned.height)

    const favicon = page.locator('.cp-img[src="/api/favicons/vite.dev"]')
    await favicon.evaluate((img) => img.decode())
    const icon = await favicon.boundingBox()
    assert.deepEqual([icon.width, icon.height], [14, 14])

    const thumbnail = page.locator('img[alt="Table portrait"]')
    assert.equal(await thumbnail.getAttribute("role"), null)
    await thumbnail.click()
    const dialog = page.locator(".cz-dialog")
    await dialog.waitFor()
    assert.equal(await page.locator(".medium-zoom-image--opened").count(), 0)
    assert.equal(await dialog.locator(".cz-link").getAttribute("href"), "https://vite.dev/guide/")
    const zoomed = await dialog.locator('img[alt="Table portrait"]').boundingBox()
    assert.ok(zoomed.height > 64 * 4)
    await page.keyboard.press("Escape")
    await dialog.waitFor({ state: "detached" })

    await page.getByRole("button", { name: "Zoom Sized portrait" }).click()
    const clone = page.locator(".medium-zoom-image--opened")
    await clone.waitFor()
    const { width, height } = await clone.boundingBox()
    assert.ok(Math.abs(width / height - 0.4) < 0.001)
    assert.deepEqual(resizeErrors, [])

    await page.emulateMedia({ media: "print" })
    for (const alt of ["Title caption wide", "Next-line caption wide"]) {
      const maxHeight = await page.locator(`img[alt="${alt}"]`).evaluate((img) => getComputedStyle(img).maxHeight)
      assert.equal(maxHeight, "560px", alt)
    }
  } finally {
    await browser.close()
  }
}, 30_000)
