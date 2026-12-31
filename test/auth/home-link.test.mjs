import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { migrate, state, who } from "../cost/harness.mjs"

const { default: me } = await import("../../server/api/me.get.ts")

migrate()

const viewer = async (homeLinkLabel, homeLinkUrl) => {
  Object.assign(state, { who, homeLinkLabel, homeLinkUrl })
  return me(new H3Event(new Request("https://drop.example.com/api/me")))
}

test("the viewer gets the home link when its label and URL are set", async () => {
  assert.deepEqual((await viewer(" Team home ", "https://example.com")).homeLink, {
    label: "Team home",
    href: "https://example.com/",
  })
})

test("there is no home link without both values or an https URL", async () => {
  for (const [label, url] of [
    [undefined, undefined],
    ["Home", ""],
    ["", "https://example.com"],
    ["Home", "http://example.com"],
    ["Home", "javascript:alert(1)"],
    ["Home", "example.com"],
  ])
    assert.equal("homeLink" in (await viewer(label, url)), false, `${label} ${url}`)
})
