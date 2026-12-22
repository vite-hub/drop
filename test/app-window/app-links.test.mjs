import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { H3Event } from "vite-hub/server"
import { test } from "vite-plus/test"
import openRoute from "../../server/routes/open.get.ts"
import { appLink, appLinkTarget, isDropLink } from "../../shared/app-link.ts"

const manifest = JSON.parse(readFileSync(new URL("../../public/manifest.webmanifest", import.meta.url), "utf8"))
const HREF = "https://drop.example/d/abc123/my-doc/guide?v=2&comment=x#part"

function open(link) {
  const url = manifest.protocol_handlers[0].url.replace("%s", encodeURIComponent(link))
  const response = openRoute(new H3Event(new Request(new URL(url, "https://drop.example"))))
  return { status: response.status, location: response.headers.get("location") }
}

test("a link handed to the app opens the same page there", () => {
  assert.equal(manifest.protocol_handlers[0].protocol, "web+drop")
  assert.deepEqual(open(appLink(HREF)), { status: 302, location: "/d/abc123/my-doc/guide?v=2&comment=x#part" })
  assert.equal(appLinkTarget(appLink(HREF), "drop.example").href, HREF)
})

test("a link to another site, or to a page that isn't a drop, opens the drops list", () => {
  for (const link of [
    "",
    HREF,
    appLink("https://evil.example/d/abc123"),
    appLink("https://drop.example//evil.example/d/abc123"),
    appLink("https://drop.example/api/auth/sign-out"),
    appLink("javascript:alert(1)"),
    appLink("/d/abc123"),
  ])
    assert.deepEqual(open(link), { status: 302, location: "/drops" }, link)
})

test("only a drop's page is handed over", () => {
  for (const path of ["/d/abc123", "/d/abc123/doc", "/drops/abc123"]) assert.ok(isDropLink(path), path)
  for (const path of ["/", "/drops", "/drops/", "/inbox", "/docs/drops/x", "/review/connect"])
    assert.ok(!isDropLink(path), path)
})

test("a launch loads its page in the open window, since `focus-existing` drops the files of a share", () => {
  assert.deepEqual(manifest.launch_handler, { client_mode: "navigate-existing" })
  assert.ok(manifest.share_target)
})
