import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import sharp from "sharp"
import { describe, expect, test } from "vite-plus/test"
import { ADMIN_EMAIL, withFixture } from "../../scripts/shots/fixture.mjs"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path) => readFileSync(join(root, path))
const manifest = JSON.parse(read("shared/shots.json"))
const executorDir = "executor-app/ui/public/screenshots"
const present = (shot) => !shot.planned || existsSync(join(root, `public/shots/${shot.name}.png`))
const sha = (path) => createHash("sha256").update(read(path)).digest("hex")

function walk(dir, keep) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === "node_modules" || entry.name.startsWith(".") ? [] : walk(path, keep)
    return keep(path) ? [path] : []
  })
}

describe("shot files", () => {
  for (const shot of manifest) {
    for (const format of shot.formats) {
      const scale = format === "webp" ? 2 : 1
      test(`${shot.name}.${format} is ${shot.width * scale}x${shot.height * scale}`, async (context) => {
        const path = shot.path ?? `public/shots/${shot.name}.${format}`
        if (shot.planned && !existsSync(join(root, path))) return context.skip()
        const meta = await sharp(read(path)).metadata()
        expect(meta.format).toBe(format)
        expect([meta.width, meta.height]).toEqual([shot.width * scale, shot.height * scale])
      })
    }
  }

  test("every file in public/shots has a manifest entry", () => {
    const known = new Set(
      manifest
        .filter((shot) => !shot.path)
        .flatMap((shot) => shot.formats.map((format) => `public/shots/${shot.name}.${format}`)),
    )
    const files = walk("public/shots", () => true)
    expect(files.filter((file) => !known.has(file))).toEqual([])
  })
})

describe("social card", () => {
  const og = manifest.find((shot) => shot.name === "og")

  test("the manifest lists public/og.png at 1200x630", () => {
    expect(og).toMatchObject({ path: "public/og.png", width: 1200, height: 630, formats: ["png"] })
    expect(og.alt.length).toBeGreaterThan(20)
    expect(og.explore ?? og.store).toBeUndefined()
  })

  test("og.png is 1200x630 at 1x", async () => {
    const meta = await sharp(read("public/og.png")).metadata()
    expect([meta.format, meta.width, meta.height]).toEqual(["png", 1200, 630])
  })

  test("the og script renders the real comments shot and runs last in pnpm shots", () => {
    expect(existsSync(join(root, "scripts/shots/og.mjs"))).toBe(true)
    expect(read("scripts/shots/og.html").toString()).toContain("../../public/shots/comments.png")
    const { scripts } = JSON.parse(read("package.json"))
    expect(scripts["shots:og"]).toBe("node scripts/shots/og.mjs")
    expect(scripts.shots.endsWith("&& node scripts/shots/og.mjs")).toBe(true)
  })
})

test("each shot run gets a fresh database shared with the production fixture process", async () => {
  const stub = await mkdtemp(join(tmpdir(), "drop-shots-test-"))
  const entry = join(stub, "server.mjs")
  try {
    await writeFile(
      entry,
      `
      import assert from "node:assert/strict"
      import { DatabaseSync } from "node:sqlite"
      assert.equal(process.env.NODE_ENV, "production")
      assert.equal(process.env.NITRO_HOST, "127.0.0.1")
      assert.equal(process.env.NITRO_PORT, "0")
      assert.equal(process.env.DROP_TEST_SIGNIN, "true")
      assert.equal(process.env.DROP_MODE, "team")
      assert.equal(process.env.DROP_ADMINS, ${JSON.stringify(ADMIN_EMAIL)})
      const database = new DatabaseSync(new URL(process.env.DROP_DATABASE_URL))
      database.exec("create table fixture (title text); insert into fixture values ('Billing migration')")
      database.close()
      console.log("➜ Listening on: http://127.0.0.1:12345/")
      setInterval(() => {}, 1000)
    `,
    )
    const directories = []
    for (let run = 0; run < 2; run++) {
      await withFixture(entry, (fixture) => {
        directories.push(fixture.DROP_SHOTS_DIR)
        expect(fixture.DROP_URL).toBe("http://127.0.0.1:12345")
        const database = new DatabaseSync(new URL(fixture.DROP_DATABASE_URL))
        try {
          expect(database.prepare("select title from fixture").all()).toEqual([{ title: "Billing migration" }])
          database.exec("insert into fixture values ('Left over from this capture')")
        } finally {
          database.close()
        }
      })
      expect(existsSync(directories.at(-1))).toBe(false)
    }
    expect(new Set(directories).size).toBe(2)
  } finally {
    await rm(stub, { recursive: true, force: true })
  }
})

describe("executor listing", () => {
  const explore = manifest.filter((shot) => shot.explore && present(shot)).sort((a, b) => a.explore - b.explore)

  test("at most five entries, in order", () => {
    expect(explore.length).toBeLessThanOrEqual(5)
    const orders = manifest.filter((shot) => shot.explore).map((shot) => shot.explore)
    expect(new Set(orders).size).toBe(orders.length)
    expect(Math.min(...orders)).toBe(1)
    expect(Math.max(...orders)).toBeLessThanOrEqual(5)
  })

  test("executor.screenshots matches the manifest", () => {
    const { executor } = JSON.parse(read("executor-app/package.json"))
    expect(executor.screenshots).toEqual(
      explore.map((shot) => ({ path: `ui/public/screenshots/${shot.name}.png`, alt: shot.alt })),
    )
  })

  test("the copies equal the source PNGs and nothing else is there", () => {
    for (const shot of explore)
      expect(sha(`${executorDir}/${shot.name}.png`)).toBe(sha(`public/shots/${shot.name}.png`))
    const wanted = explore.map((shot) => `${shot.name}.png`).sort()
    expect(readdirSync(join(root, executorDir)).sort()).toEqual(wanted)
  })
})

test("the generated Chrome listing table matches the manifest", () => {
  const table = read("packages/extension/store/CHROME-LISTING.md")
    .toString()
    .match(/<!-- shots:start -->\r?\n([\s\S]*?)\r?\n<!-- shots:end -->/)
  const store = manifest.filter((shot) => shot.store).sort((a, b) => a.store - b.store)
  expect(table?.[1].split(/\r?\n/)).toEqual([
    "| # | File | Shows | Caption |",
    "| --- | --- | --- | --- |",
    ...store.map(
      (shot) => `| ${shot.store} | \`${shot.name.replace("extension/", "")}.png\` | ${shot.alt} | ${shot.caption} |`,
    ),
  ])
})

describe("references", () => {
  test("every name= in the docs is in the manifest", () => {
    const names = new Set(manifest.map((shot) => shot.name))
    const used = walk("content/docs", (file) => file.endsWith(".md")).flatMap((file) =>
      [
        ...read(file)
          .toString()
          .matchAll(/::docs-figure\{[^}]*\bname="([^"]+)"/g),
      ].map((match) => match[1]),
    )
    expect(used.length).toBeGreaterThan(0)
    expect(used.filter((name) => !names.has(name))).toEqual([])
  })

  test("every /shots/ URL in a README exists", () => {
    const readmes = walk(".", (file) => file.endsWith("README.md") && !file.startsWith("node_modules"))
    const missing = readmes.flatMap((file) =>
      [
        ...read(file)
          .toString()
          .matchAll(/(?:\/shots\/|public\/shots\/)([\w/.-]+\.(?:png|webp))/g),
      ]
        .map((match) => `public/shots/${match[1]}`)
        .filter((path) => !existsSync(join(root, path)))
        .map((path) => `${file}: ${path}`),
    )
    expect(missing).toEqual([])
  })

  test("no /docs/features/ image reference is left", () => {
    const files = walk(
      ".",
      (file) =>
        /\.(md|vue|ts|mjs|json|jsonc|css|html|yaml)$/.test(file) &&
        !file.endsWith("pnpm-lock.yaml") &&
        !file.startsWith("test/marketing"),
    )
    const hits = files.filter((file) => /docs\/features\/[\w./-]*\.webp/.test(read(file).toString()))
    expect(hits).toEqual([])
  })
})
