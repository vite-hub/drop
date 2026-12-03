/* eslint-disable unicorn/consistent-function-scoping -- the helpers stay inside: the doc header builds its frame script from this function's source */
export function labelTones(hex: string): Record<string, string> {
  const n = (i: number) => Number.parseInt(hex.slice(i, i + 2), 16) / 255
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const [r, g, b] = [lin(n(1)), lin(n(3)), lin(n(5))] as const
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  let hue = (Math.atan2(bb, a) * 180) / Math.PI
  if (hue < 0) hue += 360
  const c = Math.min(Math.hypot(a, bb), 0.2)
  const h = hue.toFixed(0)
  const f = (x: number) => x.toFixed(3)
  return {
    "--c-ic": hex,
    "--c-bg": `oklch(0.962 ${f(c * 0.2)} ${h})`,
    "--c-line": `oklch(0.9 ${f(c * 0.38)} ${h})`,
    "--c-fg": `oklch(0.43 ${f(c * 0.7)} ${h})`,
    "--c-dbg": `oklch(0.29 ${f(c * 0.28)} ${h})`,
    "--c-dline": `oklch(0.38 ${f(c * 0.4)} ${h})`,
    "--c-dfg": `oklch(0.87 ${f(c * 0.45)} ${h})`,
  }
}
/* eslint-enable unicorn/consistent-function-scoping */

export function labelLetter(name: string): string {
  const part =
    name
      .split("/")
      .map((value) => value.trim())
      .findLast(Boolean) ?? ""
  return (part.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase()
}

export const labelStyle = (hex: string) =>
  Object.entries(labelTones(/^#[0-9a-f]{6}$/i.test(hex) ? hex : "#737373"))
    .map(([key, value]) => `${key}:${value}`)
    .join(";")
