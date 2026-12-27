import { chromium } from "playwright"
import { expect, test } from "vite-plus/test"
import { recordScenes } from "../../packages/extension/lib/scenes.ts"

test(
  "scroll capture reuses unchanged attributes and records changes after a node returns",
  { timeout: 30_000 },
  async () => {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
      await page.setContent(`<!doctype html><body style="height:1800px;margin:0">
      <header data-size="large">Menu</header><main hidden>More</main><footer>End</footer>`)
      await page.evaluate(() => {
        const header = document.querySelector("header")
        const main = document.querySelector("main")
        const footer = document.querySelector("footer")
        const attributes = footer.attributes
        window.reads = 0
        Object.defineProperty(footer, "attributes", {
          get() {
            window.reads++
            return attributes
          },
        })
        document.addEventListener("scroll", () => {
          header.dataset.size = scrollY > 300 ? "small" : "large"
          main.hidden = scrollY !== 300
          if (scrollY === 0) delete main.dataset.loaded
          if (scrollY === 450) main.remove()
          if (scrollY === 600) {
            main.dataset.loaded = "yes"
            footer.before(main)
          }
        })
      })
      await page.evaluate(recordScenes)
      const result = await page.evaluate(() => {
        const { played, shown } = globalThis.dropScenes
        const main = document.querySelector("main")
        return {
          reads: window.reads,
          sizes: played.get(document.querySelector("header")).steps.map(({ attributes }) => attributes["data-size"]),
          loaded: played.get(main).steps.at(-1).attributes["data-loaded"],
          shown: shown.has(main),
        }
      })
      expect(result.reads).toBeLessThanOrEqual(3)
      expect(result).toMatchObject({ sizes: ["large", "small"], loaded: "yes", shown: true })
    } finally {
      await browser.close()
    }
  },
)
