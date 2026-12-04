import { defineContent } from "vite-hub/content"
import { glob } from "vite-hub/source"

export default defineContent({
  sources: { docs: glob("content/docs/**/*.md"), releases: glob("content/releases/*.md") },
  seo: { markdown: true },
})
