import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { test } from "vite-plus/test"

const entry = createRequire(import.meta.url).resolve("@excalidraw/excalidraw")
const bundle = readFileSync(new URL("../dev/index.js", `file://${entry}`), "utf8")
const between = (start, end) => bundle.slice(bundle.indexOf(start), bundle.indexOf(end, bundle.indexOf(start)))

function laserTrails(frames) {
  const code = [
    between("var AnimationFrameHandler = class", "// animated-trail.ts"),
    between("var LaserTrails = class", "\n};\n") + "\n};",
  ].join("\n")
  return new Function(
    "__publicField",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "AnimatedTrail",
    `${code}; return { AnimationFrameHandler, LaserTrails }`,
  )(
    (target, key, value) => (target[key] = value),
    (callback) => frames.push(callback),
    () => {},
    class {
      start() {}
      stop() {}
    },
  )
}

test("an open board with nobody else on it runs no frame loop for other people's lasers", () => {
  const frames = []
  const { AnimationFrameHandler, LaserTrails } = laserTrails(frames)
  const app = { state: { collaborators: new Map() } }
  const trails = new LaserTrails(new AnimationFrameHandler(), app)
  trails.start({})
  for (let n = 0; n < 5 && frames.length; n++) frames.shift()(n * 16)
  assert.equal(frames.length, 0)

  const handler = new AnimationFrameHandler()
  const shared = new LaserTrails(handler, { state: { collaborators: new Map([["peer", {}]]) } })
  shared.start({})
  for (let n = 0; n < 5; n++) frames.shift()(n * 16)
  assert.equal(frames.length, 1)
})
