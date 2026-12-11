import { promiseTimeout } from "@vueuse/core"

export function retryingLoad(
  load: () => Promise<unknown>,
  {
    ready,
    failed,
    delays = [1000, 4000, 15000],
  }: {
    ready: () => void
    failed: (error: unknown) => void
    delays?: number[]
  },
) {
  let busy = false
  const attempt = async () => {
    for (let tries = 0; ; tries++) {
      try {
        await load()
        break
      } catch (error) {
        failed(error)
        const delay = delays[tries]
        if (delay === undefined) {
          busy = false
          return
        }
        await promiseTimeout(delay)
      }
    }
    busy = false
    ready()
  }
  return function start() {
    if (busy) return
    busy = true
    void attempt()
  }
}
