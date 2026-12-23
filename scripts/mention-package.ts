import { execFile } from "node:child_process"
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { SCRIPTS } from "./mention-service.mjs"

const root = fileURLToPath(new URL("..", import.meta.url))

export async function packMentions(dir: string) {
  const { version, license, engines } = JSON.parse(await readFile(join(root, "package.json"), "utf8"))
  const manifest = {
    name: "@vite-hub/drop-mentions",
    version,
    description: "Wakes a Codex or Claude Code session when someone mentions it on Drop",
    homepage: "https://drop.vitehub.dev/docs/mentions",
    license,
    type: "module",
    bin: { "drop-inbox": "inbox.mjs", "drop-mentions": "mentions.mjs" },
    files: SCRIPTS,
    engines,
  }
  const staging = await mkdtemp(join(tmpdir(), "drop-mentions-package-"))
  try {
    await writeFile(join(staging, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`)
    await cp(join(root, "LICENSE"), join(staging, "LICENSE"))
    for (const name of SCRIPTS) await cp(join(root, "scripts", name), join(staging, name))
    const pack = ["pack", "--ignore-scripts"]
    if (process.platform === "win32")
      await promisify(execFile)("cmd.exe", ["/d", "/c", "npm.cmd", ...pack], { cwd: staging })
    else await promisify(execFile)("npm", pack, { cwd: staging })
    await mkdir(dir, { recursive: true })
    await cp(join(staging, `vite-hub-drop-mentions-${version}.tgz`), join(dir, "drop-mentions.tgz"))
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}
