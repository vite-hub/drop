export function homeLink({ homeLinkLabel, homeLinkUrl }: { homeLinkLabel?: string; homeLinkUrl?: string }) {
  const label = homeLinkLabel?.trim()
  const url = homeLinkUrl?.trim()
  if (!label || !url || !URL.canParse(url)) return
  const { href, protocol } = new URL(url)
  return protocol === "https:" ? { label, href } : undefined
}
