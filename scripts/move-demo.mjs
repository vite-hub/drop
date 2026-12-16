// Builds the Move spike as one HTML file to publish as a drop: the sample page with app/lib/move.ts and a stand-in
// for Drop's viewer (scripts/move-demo/demo.ts) inlined. Run it with `node scripts/move-demo.mjs [out.html]`.
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "vite-plus"

const root = fileURLToPath(new URL("./move-demo/", import.meta.url))
const out = resolve(process.argv[2] ?? fileURLToPath(new URL("../dist/move-demo.html", import.meta.url)))

const [{ output }] = [
  await build({
    root,
    configFile: false,
    logLevel: "warn",
    build: { write: false, lib: { entry: resolve(root, "demo.ts"), formats: ["iife"], name: "MoveDemo" } },
  }),
].flat()
const page = await readFile(resolve(root, "page.html"), "utf8")
await mkdir(dirname(out), { recursive: true })
await writeFile(
  out,
  page.replace("</body>", () => `<script>${output[0].code.replaceAll("</script", "<\\/script")}</script>\n  </body>`),
)
console.log(`${out} ${(Buffer.byteLength(output[0].code) / 1024).toFixed(0)} kB of script`)
