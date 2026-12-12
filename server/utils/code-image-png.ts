import { useLogger } from "evlog/nitro/v3"
import { type H3Event, HTTPError } from "vite-hub/server"
import { isBrowserAvailable, useBrowser } from "vite-hub/browser"

export const PNG_CODE_IMAGES = isBrowserAvailable()

export async function renderCodePng(
  event: H3Event,
  image: { svg: string; width: number; height: number; scale: number },
) {
  if (!PNG_CODE_IMAGES)
    throw new HTTPError({
      status: 501,
      statusText: 'PNG code images need Cloudflare Browser Run, which this Drop doesn\'t have. Use format "svg".',
    })
  const [error, png] = await useBrowser().screenshot({
    html: `<!doctype html><html><body style="margin:0;background:transparent">${image.svg}</body></html>`,
    selector: "svg",
    viewport: { width: image.width, height: image.height, deviceScaleFactor: image.scale },
    screenshotOptions: { type: "png", omitBackground: true },
  })
  if (error) {
    useLogger(event).error(error, { codeImage: { code: error.code } })
    throw new HTTPError({ status: 502, statusText: 'The PNG couldn\'t be rendered. Try format "svg".' })
  }
  return new Blob([png], { type: "image/png" })
}

export async function renderOgPng(event: H3Event, page: { html: string; width: number; height: number }) {
  if (!PNG_CODE_IMAGES) return null
  const [error, png] = await useBrowser().screenshot({
    html: page.html,
    viewport: { width: page.width, height: page.height },
    gotoOptions: { waitUntil: "networkidle0", timeout: 15_000 },
    screenshotOptions: { type: "png" },
  })
  if (error) {
    useLogger(event).error(error, { ogImage: { code: error.code } })
    return null
  }
  return new Blob([png], { type: "image/png" })
}
