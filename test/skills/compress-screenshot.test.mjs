import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "vite-plus/test"

const script = fileURLToPath(
  new URL("../../skills/before-after-evidence/scripts/compress-screenshot.py", import.meta.url),
)

test("a JPEG comes back as it is on a computer without Pillow", async () => {
  const dir = await mkdtemp(join(tmpdir(), "drop-compress-"))
  try {
    await mkdir(join(dir, "PIL"))
    await writeFile(join(dir, "PIL/__init__.py"), 'raise ImportError("No module named \'PIL\'")\n')
    const photo = join(dir, "board.jpg")
    await writeFile(photo, "jpeg")
    const run = spawnSync("python3", [script, photo], { encoding: "utf8", env: { ...process.env, PYTHONPATH: dir } })
    assert.equal(run.stdout, `${photo}\n`)
    assert.equal(run.stderr, "")
  } finally {
    await rm(dir, { recursive: true })
  }
})
