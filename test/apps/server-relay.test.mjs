import assert from "node:assert/strict"
import { runInNewContext } from "node:vm"
import { test } from "vite-plus/test"

const { appUrl, relay } = await import("../../app/server-app/relay.ts")
const { serverAppRuntime } = await import("../../shared/plan-runtime.ts")

const viewer = { name: "viewer" }
const app = { name: "app" }
const ends = { viewer, viewerOrigin: "https://drop.example", app, appOrigin: "https://server-a.drop.example" }
const fromViewer = (data, overrides = {}) =>
  relay({ source: viewer, origin: ends.viewerOrigin, data, ...overrides }, ends)
const fromApp = (data, overrides = {}) => relay({ source: app, origin: ends.appOrigin, data, ...overrides }, ends)

test("the runner passes the viewer's messages to the app's frame and the app's to the viewer", () => {
  const markers = { __drop: true, type: "markers", markers: [] }
  assert.deepEqual(fromViewer(markers), { to: "app", message: markers })
  const area = { __drop: true, type: "area", selector: "#target" }
  assert.deepEqual(fromApp(area), { to: "viewer", message: area })
  assert.deepEqual(fromViewer({ __drop: true, type: "open", path: "/about?tab=1" }), { open: "/about?tab=1" })
})

test("the runner refuses messages from a wrong source or origin", () => {
  const focus = { __drop: true, type: "focus", id: "c1" }
  assert.equal(fromViewer(focus, { origin: "https://evil.example" }), null, "the viewer's window from another origin")
  assert.equal(fromViewer(focus, { source: { name: "other" } }), null, "another window at Drop's origin")
  assert.equal(fromViewer(focus, { source: null }), null)
  assert.equal(fromApp(focus, { origin: "https://evil.example" }), null, "the app's frame on another origin")
  assert.equal(fromApp(focus, { origin: ends.viewerOrigin }), null)
  assert.equal(fromApp(focus, { source: { name: "nested" } }), null, "a frame inside the app")
  assert.equal(fromViewer({ type: "focus" }), null, "not a Drop message")
  assert.equal(fromViewer("focus"), null)
})

test("the runner keeps the grant and the app frame's document requests from the app", () => {
  assert.equal(fromViewer({ __drop: true, type: "document", html: "", grant: "sealed" }), null)
  assert.equal(fromViewer({ __drop: true, type: "read", page: "index.html", grant: "sealed" }), null)
  for (const type of ["host", "page", "frame-request"]) assert.equal(fromApp({ __drop: true, type, path: "/" }), null)
  assert.equal(fromApp({ __drop: true, type: "open", path: "/" })?.to, "viewer", "only the viewer opens pages")
  assert.equal(fromViewer({ __drop: true, type: "open", path: "about" }), null)
})

test("a page the viewer opens stays under the app's preview", () => {
  const preview = "https://server-a.drop.example/preview/3000/?__vv_kernel=abc"
  assert.equal(appUrl("/", preview), "https://server-a.drop.example/preview/3000/")
  assert.equal(appUrl("/about?tab=1#top", preview), "https://server-a.drop.example/preview/3000/about?tab=1#top")
  assert.equal(appUrl("//evil.example/x", preview), "https://server-a.drop.example/preview/3000/evil.example/x")
  assert.equal(appUrl("/../__drop/server.json", preview), null)
  assert.equal(appUrl("/%2e%2e/x", preview), null)
})

/** Runs the script Drop adds to a server app's pages, in a frame two levels under the viewer, and returns what it reports. */
function appFrame(pathname) {
  const reported = []
  const origin = "https://server-a.drop.example"
  const location = { origin, pathname, search: "", hash: "" }
  const go = (_state, _title, url) => {
    const next = new URL(url, origin + location.pathname)
    Object.assign(location, { pathname: next.pathname, search: next.search, hash: next.hash })
  }
  const window = {
    location,
    history: { pushState: go, replaceState: go },
    parent: { parent: {}, postMessage: (message) => reported.push(message.path) },
    document: { readyState: "loading", addEventListener() {} },
    addEventListener() {},
  }
  window.window = window.self = window
  runInNewContext(serverAppRuntime(), window)
  return { history: window.history, reported }
}

test("a server app's page reports its address without the preview prefix, before and after a router drops it", () => {
  const { history, reported } = appFrame("/preview/3000/")
  // What Vue Router and others do on load: the address loses its prefix, and later navigations never have it.
  history.replaceState(null, "", "/")
  history.pushState(null, "", "/about?tab=1#top")
  history.pushState(null, "", "/preview/3000/docs")
  history.pushState(null, "", "/previews")
  assert.deepEqual(reported, ["/", "/", "/about?tab=1#top", "/docs", "/previews"])
})
