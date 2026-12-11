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
  let pending: Promise<boolean> | undefined
  const attempt = async () => {
    for (let tries = 0; ; tries++) {
      try {
        await load()
        break
      } catch (error) {
        failed(error)
        const delay = delays[tries]
        if (delay === undefined) return false
        await promiseTimeout(delay)
      }
    }
    ready()
    return true
  }
  return function start() {
    return (pending ??= attempt().finally(() => (pending = undefined)))
  }
}
