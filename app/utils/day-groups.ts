const month = new Intl.DateTimeFormat("en", { timeZone: "UTC", month: "long", year: "numeric" })

export function dayGroup(at: number, now: number, timeZone?: "UTC") {
  const utc = timeZone === "UTC"
  const daysAgo = (days: number) => {
    const day = new Date(now)
    if (utc) {
      day.setUTCHours(0, 0, 0, 0)
      day.setUTCDate(day.getUTCDate() - days)
    } else {
      day.setHours(0, 0, 0, 0)
      day.setDate(day.getDate() - days)
    }
    return day.getTime()
  }
  if (at >= daysAgo(0)) return "Today"
  if (at >= daysAgo(1)) return "Yesterday"
  if (at >= daysAgo(6)) return "This week"
  const offset = utc ? 0 : new Date(at).getTimezoneOffset()
  return month.format(at - offset * 60_000)
}
