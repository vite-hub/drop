
export function usePasteSend() {
  let pending: (() => unknown) | undefined
  const { start } = useTimeoutFn(() => pending?.(), 0, { immediate: false })
  return (event: ClipboardEvent, send: () => unknown) => {
    const data = event.clipboardData
    if (!data || (!data.files.length && !data.getData("text/plain").trim())) return
    pending = send
    start()
  }
}
