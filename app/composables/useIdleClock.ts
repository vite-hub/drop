import { useIntervalFn, useNow } from "@vueuse/core"
import { watch } from "vue"

export function useIdleClock(active: () => boolean) {
  const { now, pause, resume } = useNow({
    controls: true,
    scheduler: (update) => useIntervalFn(update, 1000, { immediate: false }),
  })
  watch(
    active,
    (on) => {
      if (on) {
        now.value = new Date()
        resume()
      } else pause()
    },
    { immediate: true },
  )
  return now
}
