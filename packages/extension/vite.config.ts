import { iconBundle } from "./scripts/icons"
import tailwindcss from "@tailwindcss/vite"
import vue from "@vitejs/plugin-vue"
import { defineConfig } from "vite-plus"

export default defineConfig({
  define: iconBundle,
  test: {
    setupFiles: ["test/setup.ts"],
    projects: [
      { extends: true, test: { name: "lib", include: ["test/*.test.ts"] } },
      {
        extends: true,
        plugins: [
          vue(),
          tailwindcss(),
          {
            name: "mockable-drop-review",
            resolveId: (id) => (id === "virtual:drop-review" ? `\0${id}` : undefined),
          },
        ],
        test: { name: "pages", include: ["test/pages/*.test.ts"], environment: "happy-dom" },
      },
    ],
  },
})
