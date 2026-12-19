// What the live view may tell Drop.
import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import {
  LINK_EMBED_ALLOW,
  LINK_EMBED_MAX_HEIGHT,
  LINK_EMBED_MIN_HEIGHT,
  linkEmbedUrl,
  readLinkEmbed,
} from "../../shared/link-embed.ts"

const ORIGIN = "https://everyplace.dev"
const FRAME = { name: "the live view" }
const message = (data, origin = ORIGIN, source = FRAME) => ({ data, origin, source })
const live = { type: "everyplace:link-embed", state: "live", height: 120 }
const from = { origin: ORIGIN, frame: FRAME }

test("the live view is read from its origin and its own window", () => {
  assert.deepEqual(readLinkEmbed(message(live), from), { state: "live", height: 120 })
  assert.equal(readLinkEmbed(message(live, "https://evil.example"), from), null)
  assert.equal(readLinkEmbed(message(live, "https://everyplace.dev.evil.example"), from), null)
  assert.equal(readLinkEmbed(message(live, "null"), from), null)
  assert.equal(readLinkEmbed(message(live, ORIGIN, { name: "the page" }), from), null)
  assert.equal(readLinkEmbed(message(live), { origin: ORIGIN, frame: null }), null)
  assert.equal(readLinkEmbed(message(live, ORIGIN, null), { origin: ORIGIN, frame: null }), null)
})

test("the live view says a state and a height, and the height stays in bounds", () => {
  for (const state of ["unpaired", "live", "working", "gone"])
    assert.equal(readLinkEmbed(message({ ...live, state }), from).state, state)
  for (const data of [
    { ...live, state: "owned" },
    { ...live, height: "120" },
    { ...live, height: Infinity },
    { ...live, type: "x" },
    null,
    "live",
  ])
    assert.equal(readLinkEmbed(message(data), from), null)
  assert.equal(readLinkEmbed(message({ ...live, height: 1e6 }), from).height, LINK_EMBED_MAX_HEIGHT)
  assert.equal(readLinkEmbed(message({ ...live, height: -50 }), from).height, LINK_EMBED_MIN_HEIGHT)
  assert.equal(readLinkEmbed(message({ ...live, height: 120.6 }), from).height, 121)
})

test("the live view frame is delegated exactly the local network features", () => {
  assert.equal(LINK_EMBED_ALLOW, "local-network-access; local-network; loopback-network")
  assert.equal(linkEmbedUrl(ORIGIN, "a b/c?x"), `${ORIGIN}/link/embed?session=a%20b%2Fc%3Fx`)
})
