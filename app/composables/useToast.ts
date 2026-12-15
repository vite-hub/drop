type Notice = {
  id?: string
  title: string
  description?: string
  color?: string
  icon?: string
  position?: "top" | "bottom"
  duration?: number
  actions?: { label: string; onClick: () => void }[]
}
export function useToast() {
  const notices = useState<(Notice & { id: string })[]>("notices", () => [])
  const remove = (id: string) => {
    notices.value = notices.value.filter((note) => note.id !== id)
  }
  function add(note: Notice) {
    const id = note.id ?? crypto.randomUUID()
    if (!notices.value.some((n) => n.id === id)) notices.value.push({ ...note, id })
  }
  return { add, notices, remove }
}
