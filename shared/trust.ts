export function needsShareReview(
  enabled: boolean,
  owner?: { role?: string | null; shareApprovedAt?: number | null; banned?: boolean | null },
) {
  if (!enabled) return false
  return !owner || Boolean(owner.banned) || !(owner.role === "admin" || owner.shareApprovedAt != null)
}

export function fileReportTarget(key: string) {
  return `/f/${key.split("/").map(encodeURIComponent).join("/")}`
}

export function reportTarget(value: string) {
  if (value.length > 600) return null
  const version = value.startsWith("/d/") ? value.match(/\?v=([1-9]\d*)$/)?.[1] : undefined
  if (version) {
    if (!Number.isSafeInteger(Number(version))) return null
    value = value.slice(0, -(version.length + 3))
  }
  value = value.replace(/^(\/d\/[^/?#]+)\/[^/?#]*$/, "$1")
  if (!/^\/(?:d\/[^/?#]+|f\/[^?#]+)$/.test(value)) return null
  try {
    const canonical = new URL(value, "https://drop.invalid").pathname
    if (canonical !== value) return null
    if (value.startsWith("/f/")) {
      const key = decodeURIComponent(value.slice(3)).replace(/^\/+/, "")
      if (!key || key.split("/").some((part) => part === "." || part === "..")) return null
      return fileReportTarget(key)
    }
    return version ? `${canonical}?v=${version}` : canonical
  } catch {
    return null
  }
}
