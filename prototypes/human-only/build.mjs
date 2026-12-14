import { mkdir, readFile, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { build } from "vite-plus"
import { compileScript, parse } from "vue/compiler-sfc"

const root = fileURLToPath(new URL(".", import.meta.url))
const [bundle] = await build({
  configFile: false,
  root,
  logLevel: "error",
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    __REVIEW_URL__: JSON.stringify(process.env.REVIEW_URL || ""),
  },
  plugins: [
    {
      name: "prototype",
      transform(source, id) {
        if (!id.endsWith(".vue")) return
        const { descriptor } = parse(source, { filename: id })
        return { code: compileScript(descriptor, { id, inlineTemplate: true }).content, moduleType: "ts" }
      },
    },
  ],
  resolve: { dedupe: ["vue", "@tiptap/core", "@tiptap/pm", "@tiptap/vue-3", "comark-ui"] },
  build: { write: false, lib: { entry: root + "main.mjs", name: "Prototype", formats: ["iife"] }, minify: "oxc" },
})
const js = bundle.output.find((item) => item.type === "chunk").code
const css = bundle.output.find((item) => item.fileName.endsWith(".css")).source
const page = (await readFile(root + "index.html", "utf8"))
  .replace("<!--style-->", () => `<style>${css}</style>`)
  .replace("<!--script-->", () => `<script>${js.replace(/<\/script/gi, "<\\/script")}</script>`)
await mkdir(root + "dist", { recursive: true })
await writeFile(root + "dist/index.html", page)
