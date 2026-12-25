import { afterAll } from "vite-plus/test"

// One browser per engine for the whole test file. Each `launch()` hands a test a view of it that closes only the
// contexts and pages the test opened, so cases stay isolated without paying for a browser start each.
const running = new Map()

afterAll(async () => {
  await Promise.all([...running.values()].map(async (browser) => (await browser).close()))
  running.clear()
})

export async function launch(engine) {
  if (!running.has(engine)) running.set(engine, engine.launch())
  const browser = await running.get(engine).catch((error) => {
    running.delete(engine)
    throw error
  })
  const contexts = []
  const newContext = async (options) => {
    const context = await browser.newContext(options)
    contexts.push(context)
    return context
  }
  const close = () => Promise.all(contexts.splice(0).map((context) => context.close()))
  return {
    browserType: () => browser.browserType(),
    newContext,
    newPage: async (options) => (await newContext(options)).newPage(),
    close,
    [Symbol.asyncDispose]: close,
  }
}
