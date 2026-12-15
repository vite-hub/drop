import sharp from "sharp"

// Comark accepts raster data URLs for screenshot sources and strips inline SVG.
export async function screenshot(background, width = 320, height = 160) {
  const png = await sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer()
  return `data:image/png;base64,${png.toString("base64")}`
}
