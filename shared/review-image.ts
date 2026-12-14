import type { ReviewThread } from "./types"

export async function highlightedScreenshot(source: Blob | HTMLImageElement, box: ReviewThread["box"]) {
  const image = await createImageBitmap(source)
  const { width, height } = image
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext("2d")!
  ctx.drawImage(image, 0, 0)
  image.close()
  if (box?.ow && box.oh) {
    const stroke = Math.max(2, Math.round(Math.max(width, height) / 600))
    ctx.roundRect(
      (box.ox * width) / 1000,
      (box.oy * height) / 1000,
      (box.ow * width) / 1000,
      (box.oh * height) / 1000,
      stroke * 2,
    )
    ctx.lineWidth = stroke * 2
    ctx.strokeStyle = "white"
    ctx.stroke()
    ctx.lineWidth = stroke
    ctx.strokeStyle = "#0a0a0a"
    ctx.stroke()
  }
  return canvas.convertToBlob()
}
