import { writeFile } from "node:fs/promises"
import { chromium } from "playwright"
import sharp from "sharp"

const html = new URL("og.html", import.meta.url).href
const out = new URL("../../public/og.png", import.meta.url).pathname

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
  await page.goto(html)
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((image) => image.decode())]))
  const png = await page.screenshot({ type: "png" })
  await writeFile(out, await sharp(png).png({ compressionLevel: 9 }).toBuffer())
} finally {
  await browser.close()
}
