import { icons } from "@iconify-json/mingcute"
import { readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
const names = new Set(["loading-line"])
for (const directory of ["entrypoints", "components"]) {
  const root = fileURLToPath(new URL("../" + directory + "/", import.meta.url))
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!/\.(vue|ts)$/.test(file)) continue
    for (const [, name] of readFileSync(root + file, "utf8").matchAll(/i-mingcute-([\w-]+)/g)) if (name) names.add(name)
  }
}
export const iconBundle = {
  __DROP_ICONS__: JSON.stringify({
    prefix: icons.prefix,
    width: icons.width,
    height: icons.height,
    icons: Object.fromEntries([...names].map((name) => [name, icons.icons[name]])),
  }),
}
