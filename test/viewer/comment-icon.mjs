import assert from "node:assert/strict"
import { icons } from "@iconify-json/mingcute"

export async function assertCommentIcon(control, state = "line") {
  const icon = await control.evaluate((element) => {
    const path = element.querySelector("svg path")
    if (!path) return null
    const { color, fill, stroke } = getComputedStyle(path)
    return { d: path.getAttribute("d"), viewBox: path.ownerSVGElement.getAttribute("viewBox"), fill, stroke, color }
  })
  assert.ok(icon, "the comment button has a bubble")
  assert.equal(icon.d, icons.icons["chat-1-" + state].body.match(/ d="([^"]+)"/)[1])
  assert.equal(icon.viewBox, "0 0 24 24")
  assert.equal(icon.fill, icon.color)
  assert.equal(icon.stroke, "none")
}
