import assert from "node:assert/strict"
import { beforeEach, test } from "vite-plus/test"
import { H3 } from "vite-hub/server"
import { absoluteFileLinks } from "../../shared/embedded-images.ts"
import {
  insertDrop,
  insertVersion,
  migrate,
  objects,
  queries,
  reset,
  settle,
  sql,
  state,
  who,
} from "../cost/harness.mjs"

const { default: dropAccess } = await import("../../server/middleware/0.drop-access.ts")
const { default: linkHandler } = await import("../../server/api/links/[id].get.ts")
const { default: detailHandler } = await import("../../server/api/drops/[id].get.ts")
const { dropMarkdownResponse } = await import("../../server/utils/drop-markdown.ts")
const { appFetch } = await import("../../server/utils/app-fetch.ts")
const { HTTPError } = await import("vite-hub/server")

/** What /d/<id>.md did before it read the blob itself: two internal requests that built the whole viewer payload. */
async function viaDetailRoute(event, key) {
  const read = async (path) => {
    const headers = new Headers({ accept: "application/json" })
    for (const name of ["cookie", "authorization", "user-agent"]) {
      const value = event.req.headers.get(name)
      if (value) headers.set(name, value)
    }
    const response = await appFetch(event, path, headers)
    return response.ok ? await response.json() : null
  }
  const pinned = event.url.searchParams.get("v")
  const target = await read(`/api/links/${encodeURIComponent(key)}${pinned ? `?v=${encodeURIComponent(pinned)}` : ""}`)
  const drop =
    target &&
    (await read(`/api/drops/${target.id}${pinned || target.version !== target.latest ? `?v=${target.version}` : ""}`))
  const markdown =
    drop?.content === undefined
      ? null
      : drop.kind === "markdown"
        ? absoluteFileLinks(drop.content, event.url.origin)
        : drop.kind === "html"
          ? (await import("mdream")).htmlToMarkdown(absoluteFileLinks(drop.content, event.url.origin), {
              origin: event.url.origin,
              minimal: true,
            })
          : null
  if (markdown === null) throw new HTTPError({ status: 404, statusText: "Not found" })
  return new Response(event.req.method === "HEAD" ? null : markdown, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  })
}

const serve = (markdown, gate) => {
  const app = new H3()
  if (gate) app.use(dropAccess)
  return app
    .get("/api/links/:id", linkHandler)
    .get("/api/drops/:id", detailHandler)
    .get("/d/:link.md", (event) => markdown(event, event.context.params.link))
    .get("/d/:link/:slug.md", (event) => markdown(event, event.context.params.link))
}
const before = { gate: serve(viaDetailRoute, true), bare: serve(viaDetailRoute, false) }
const after = { gate: serve(dropMarkdownResponse, true), bare: serve(dropMarkdownResponse, false) }

migrate()
beforeEach(reset)

const DAY = 24 * 60 * 60 * 1000
const peer = { ...who, userId: "peer", name: "Peer", email: "peer@example.com", teams: {} }
const visitors = {
  "signed out": null,
  owner: who,
  "owner's agent": { ...who, actorKind: "agent", actorName: "Claude" },
  member: peer,
  "member's agent": { ...peer, actorKind: "agent", actorName: "Claude" },
  admin: { ...peer, userId: "admin", role: "admin" },
}
const versionRows = (id) => {
  insertVersion(id, 1, { blob_key: `${id}-v1.md` })
  objects.set(`${id}-v1.md`, { body: new Blob(["# First\n\n[plan](/f/plan.pdf)"]), uploadedAt: new Date() })
}
const content = (key, text) => objects.set(key, { body: new Blob([text]), uploadedAt: new Date() })
const doc = (overrides = {}) => {
  insertDrop("doc", { version: 2, ...overrides })
  versionRows("doc")
  content("doc.md", "# Second\n\n![shot](/f/shot.png)")
}
const folderOf = (share) => insertDrop("folder", { kind: "folder", blob_key: null, share })

const states = {
  private: () => doc({ share: "private" }),
  team: () => doc({ share: "team" }),
  "team can edit": () => doc({ share: "team_edit" }),
  public: () => doc({ share: "public" }),
  "public, anyone comments": () => doc({ share: "public_comment" }),
  "public, anyone edits": () => doc({ share: "public_edit" }),
  "team mode, private": () => {
    state.mode = "team"
    doc({ share: "private" })
  },
  "team mode, team": () => {
    state.mode = "team"
    doc({ share: "team" })
  },
  "private in a public folder": () => {
    folderOf("public")
    doc({ share: "private", parent_id: "folder" })
  },
  "public in a private folder": () => {
    folderOf("private")
    doc({ share: "public", parent_id: "folder" })
  },
  "public once it was shared with the team": () => {
    state.mode = "team"
    doc({ share: "public" })
  },
  "not opened for a long time": () => doc({ share: "public", last_accessed_at: Date.now() - 400 * DAY }),
  trashed: () => doc({ share: "public", trashed_at: Date.now() - DAY, trash_reason: "deleted" }),
  "waiting for review": () => {
    state.shareApproval = true
    doc({ share: "public", share_review: "pending" })
  },
  "review rejected": () => {
    state.shareApproval = true
    doc({ share: "public", share_review: "rejected" })
  },
  quarantined: () => doc({ share: "public", quarantined_at: 1 }),
  "owner banned": () => {
    doc({ share: "public" })
    sql.exec("UPDATE user SET banned = 1 WHERE id = 'owner'")
  },
  "draft image": () => doc({ share: "public", draft_image: 1 }),
  "html page": () => {
    doc({ share: "public", kind: "html", filename: "doc.html" })
    content("doc.md", '<h1>Page</h1><p>Hello <a href="/f/plan.pdf">plan</a></p>')
  },
  "html page, markdown first version": () => {
    doc({ share: "public", kind: "html", filename: "doc.html" })
    content("doc.md", "<h1>Page</h1>")
  },
  "markdown, html first version": () => {
    doc({ share: "public" })
    sql.exec("UPDATE drop_versions SET kind = 'html' WHERE drop_id = 'doc'")
    content("doc-v1.md", "<h1>Old page</h1>")
  },
  "empty markdown": () => {
    doc({ share: "public" })
    content("doc.md", "")
  },
  "app (no Markdown)": () => doc({ share: "public", kind: "app", blob_key: null }),
  "file (no Markdown)": () => doc({ share: "public", kind: "file", filename: "doc.csv" }),
  "image (no Markdown)": () => doc({ share: "public", kind: "image", filename: "doc.png" }),
  "folder (no Markdown)": () => doc({ share: "public", kind: "folder", blob_key: null }),
  "no file stored": () => doc({ share: "public", blob_key: null }),
  "file missing from storage": () => {
    doc({ share: "public" })
    objects.delete("doc.md")
  },
  "first version missing from storage": () => {
    doc({ share: "public" })
    objects.delete("doc-v1.md")
  },
  "first version has no file": () => {
    doc({ share: "public" })
    sql.exec("UPDATE drop_versions SET blob_key = NULL WHERE drop_id = 'doc'")
  },
  "only one version": () => {
    insertDrop("doc", { share: "public" })
    content("doc.md", "# Only")
  },
}
const pins = [undefined, "1", "2", "3", "0", "-1", "1.5", "abc", "", "1&v=2"]
const reads = pins.flatMap((pin) =>
  (pin === undefined || pin === "1" ? ["GET", "HEAD"] : ["GET"]).map((method) => [pin, method]),
)
const clean = () => {
  reset()
  sql.exec("DELETE FROM drop_versions; DELETE FROM drop_visits")
}

async function answer(apps, gated, visitor, key, pin, method) {
  state.who = visitor
  const pinned = pin === undefined ? "" : `?v=${pin}`
  const answered = await apps[gated ? "gate" : "bare"].fetch(
    new Request(`https://drop.example/d/${key}.md${pinned}`, { method, headers: { accept: "text/markdown" } }),
  )
  await settle()
  const rows = (table, columns) => sql.prepare(`SELECT ${columns} FROM ${table} ORDER BY 1, 2`).all()
  return {
    status: answered.status,
    body: await answered.text(),
    headers: ["content-type", "cache-control", "x-robots-tag"].map((header) => answered.headers.get(header)),
    seen: rows("drop_viewers", "drop_id, id, viewer"),
    visits: rows("drop_visits", "user_id, drop_id"),
  }
}

for (const gated of [true, false]) {
  test(
    `a Markdown read answers as it did through the detail route (${gated ? "behind the access check" : "route alone"})`,
    { timeout: 900_000 },
    async () => {
      const statuses = new Set()
      for (const [name, arrange] of Object.entries(states))
        for (const [person, visitor] of Object.entries(visitors))
          for (const [pin, method] of reads) {
            const seen = {}
            for (const [label, apps] of Object.entries({ before, after })) {
              clean()
              arrange()
              seen[label] = await answer(apps, gated, visitor, "doc", pin, method)
            }
            assert.deepEqual(seen.after, seen.before, `${name} / ${person} / v=${pin} / ${method}`)
            statuses.add(seen.after.status)
          }
      assert.deepEqual([...statuses].sort(), gated ? [200, 403, 404, 410] : [200, 404])
    },
  )
}

test("a link that names no drop, or no readable id, answers 404 either way", async () => {
  for (const key of ["missing", "doc%20", "doc%2Fx", "x".repeat(70), "..", "doc;x"])
    for (const gated of [true, false]) {
      const seen = {}
      for (const [label, apps] of Object.entries({ before, after })) {
        clean()
        doc({ share: "public" })
        seen[label] = await answer(apps, gated, who, key, undefined, "GET")
      }
      assert.equal(seen.after.status, 404, key)
      assert.deepEqual(seen.after, seen.before, key)
    }
})

test("a Markdown read looks up the drop and reads its file, with no viewer payload or internal request", async () => {
  doc({ share: "public" })
  state.who = peer
  const internal = []
  const app = new H3()
    .use(dropAccess)
    .get("/api/**", (event) => internal.push(event.url.pathname))
    .get("/d/:link.md", (event) => dropMarkdownResponse(event, event.context.params.link))
  queries.length = 0
  const response = await app.fetch(
    new Request("https://drop.example/d/doc.md", { headers: { accept: "text/markdown" } }),
  )
  assert.equal(response.status, 200)
  assert.equal(await response.text(), "# Second\n\n![shot](/f/shot.png)")
  assert.deepEqual(internal, [])
  const sent = queries.map((item) => item.query)
  assert.deepEqual(
    sent.filter((query) =>
      /vitehub_comment|drop_pins|drop_labels|drop_seen|drop_versions|drop_files|drop_approvals/.test(query),
    ),
    [],
  )
  assert.ok(sent.length <= 4, sent.join("\n"))
})
