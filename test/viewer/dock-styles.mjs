import { readFileSync } from "node:fs"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const css = (path) => readFileSync(require.resolve(path), "utf8")

export const dockStyles = [
  "@layer theme, base, comark, components, utilities;",
  `@layer base { ${css("tailwindcss/preflight.css")} }`,
  css("@vite-hub/ui/styles/review.css"),
  css("@vite-hub/ui/styles/core.css"),
  css("../../app/assets/css/review-dock.css"),
].join("\n")
