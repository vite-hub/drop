import { readFileSync } from "node:fs"

export function packageVersion(): string {
  const manifest: unknown = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8"))
  if (
    !manifest ||
    typeof manifest !== "object" ||
    !("version" in manifest) ||
    typeof manifest.version !== "string" ||
    !manifest.version
  )
    throw new Error("Drop's root package.json needs a version.")
  return manifest.version
}
