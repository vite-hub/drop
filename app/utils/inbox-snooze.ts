export function inboxSnoozeOptions(now: Date) {
  const local = (days: number, hour: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour).getTime()
  const saturday = 6 - now.getDay()
  const tonight = local(0, 20)
  const time = now.getTime()
  return [
    { label: "In 1 hour", at: time + 3_600_000 },
    { label: "In 3 hours", at: time + 3 * 3_600_000 },
    ...(tonight > time ? [{ label: "Tonight", at: tonight }] : []),
    { label: "Tomorrow", at: local(1, 8) },
    { label: "Saturday", at: local(saturday === 0 && now.getHours() >= 8 ? 7 : saturday, 8) },
    { label: "Next Monday", at: local((8 - now.getDay()) % 7 || 7, 8) },
  ]
}

export const reminderTime = (at: number) =>
  new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
