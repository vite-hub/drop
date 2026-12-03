import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { endSwipe, moveSwipe, resisted, startSwipe } from "../../app/utils/swipe.ts"

const WIDTH = 390

function drag(points, width = WIDTH) {
  const [[x, y, t], ...rest] = points
  const track = startSwipe(x, y, t, width)
  if (!track) return null
  for (const [px, py, pt] of rest) moveSwipe(track, px, py, pt)
  return track
}

test("a slow drag past a third of the card moves to the next card, or the previous one the other way", () => {
  const left = drag([
    [300, 400, 0],
    [280, 402, 100],
    [200, 405, 400],
    [150, 406, 700],
  ])
  assert.equal(endSwipe(left, 1000, WIDTH), 1)
  const right = drag([
    [90, 400, 0],
    [110, 402, 100],
    [200, 405, 400],
    [250, 406, 700],
  ])
  assert.equal(endSwipe(right, 1000, WIDTH), -1)
})

test("a short slow drag settles back", () => {
  const track = drag([
    [300, 400, 0],
    [280, 400, 200],
    [240, 400, 600],
  ])
  assert.equal(endSwipe(track, 800, WIDTH), 0)
})

test("a quick flick moves on before the drag is long", () => {
  const track = drag([
    [300, 400, 0],
    [285, 400, 16],
    [260, 401, 33],
    [240, 401, 50],
  ])
  assert.equal(endSwipe(track, 55, WIDTH), 1)
})

test("a flick back toward where the finger started cancels a long drag", () => {
  const track = drag([
    [300, 400, 0],
    [100, 400, 600],
    [130, 400, 616],
    [170, 400, 650],
  ])
  assert.equal(endSwipe(track, 655, WIDTH), 0)
})

test("a long drag that rests before release counts by distance alone", () => {
  const track = drag([
    [300, 400, 0],
    [120, 400, 500],
  ])
  assert.equal(endSwipe(track, 900, WIDTH), 1)
})

test("a mostly vertical move is a scroll and never a swipe, even if it later goes sideways", () => {
  const track = drag([
    [200, 400, 0],
    [204, 380, 30],
  ])
  assert.equal(track.axis, "y")
  assert.equal(moveSwipe(track, 40, 380, 300), null)
  assert.equal(endSwipe(track, 320, WIDTH), 0)
})

test("a diagonal move under the 1.5 to 1 ratio is a scroll", () => {
  const track = drag([
    [200, 400, 0],
    [214, 390, 30],
  ])
  assert.equal(track.axis, "y")
})

test("the axis waits for the finger to pass the slop", () => {
  const track = drag([
    [200, 400, 0],
    [205, 401, 20],
  ])
  assert.equal(track.axis, null)
  assert.equal(moveSwipe(track, 220, 402, 40), 20)
  assert.equal(track.axis, "x")
})

test("a touch that starts at a screen edge belongs to the browser's back gesture", () => {
  assert.equal(startSwipe(10, 400, 0, WIDTH), null)
  assert.equal(startSwipe(WIDTH - 10, 400, 0, WIDTH), null)
  assert.notEqual(startSwipe(40, 400, 0, WIDTH), null)
})

test("past the folder's ends the card follows the finger less and less", () => {
  assert.equal(resisted(0), 0)
  assert.ok(resisted(100) < 100 && resisted(100) > 0)
  assert.ok(resisted(-100) > -100 && resisted(-100) < 0)
  assert.ok(resisted(400) - resisted(300) < resisted(100) - resisted(0))
})
