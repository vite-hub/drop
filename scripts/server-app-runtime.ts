import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import type { NitroModule } from "nitro/types"
import { SERVER_APP_BASE } from "../shared/server-app.ts"

const runner = fileURLToPath(new URL("../app/server-app/runner.ts", import.meta.url))
const script = { "content-type": "text/javascript; charset=utf-8", "cross-origin-resource-policy": "same-origin" }

/** Builds the runner page's script and returns it with Vivari's files, each with its response headers. */
async function runtimeFiles() {
  const [{ prepareVivariAssets }, { build }] = await Promise.all([
    import("@vite-hub/web-container/vivari-assets"),
    import("vite-plus"),
  ])
  const { files } = await prepareVivariAssets({ base: SERVER_APP_BASE, networkPaths: [SERVER_APP_BASE] })
  const bundles = await build({
    configFile: false,
    logLevel: "warn",
    build: {
      write: false,
      minify: true,
      target: "es2022",
      rolldownOptions: {
        input: runner,
        output: { entryFileNames: "runner.js", chunkFileNames: "runner/[name]-[hash].js" },
      },
    },
  })
  for (const { output } of [bundles].flat() as { output: { fileName: string; code?: string }[] }[])
    for (const chunk of output)
      if (chunk.code !== undefined)
        files.push({
          path: SERVER_APP_BASE + chunk.fileName,
          contents: new TextEncoder().encode(chunk.code),
          headers: {
            ...script,
            "cache-control": chunk.fileName === "runner.js" ? "no-cache" : "public, max-age=31536000, immutable",
          },
        })
  return files
}

async function writeRuntime(dir: string) {
  const files = await runtimeFiles()
  for (const file of files) {
    const path = join(dir, file.path)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, file.contents)
  }
  const headers = Object.fromEntries(files.map((file) => [file.path, file.headers]))
  await writeFile(join(dir, SERVER_APP_BASE, "headers.json"), JSON.stringify(headers))
}

/**
 * Writes the files that a server app's origin serves under `/__drop/` (the runner's script and Vivari's files) beside
 * the public files, after Nitro lists those, so only Drop's handler serves them, and only on a server app's origin.
 * `#drop/server-app-runtime` names their folder, which in dev is in the build folder. Serverless hosts other than
 * Cloudflare don't give the server its public files, so there it names none and server apps don't start.
 */
export const serverAppRuntime: NitroModule["setup"] = (nitro) => {
  if (!nitro.options.dev && !/^(node|cloudflare)/.test(nitro.options.preset)) {
    nitro.options.virtual["#drop/server-app-runtime"] = "export const runtimeDir = null"
    return
  }
  if (nitro.options.dev) {
    const dir = join(nitro.options.buildDir, "server-app")
    nitro.options.virtual["#drop/server-app-runtime"] = `export const runtimeDir = () => ${JSON.stringify(dir)}`
    nitro.hooks.hook("build:before", () => writeRuntime(dir))
    return
  }
  const { publicDir, serverDir } = nitro.options.output
  nitro.options.virtual["#drop/server-app-runtime"] = `import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
export const runtimeDir = () => resolve(dirname(fileURLToPath(globalThis.__nitro_main__)), ${JSON.stringify(relative(serverDir, publicDir))})`
  nitro.hooks.hook("compiled", () => writeRuntime(publicDir))
}
