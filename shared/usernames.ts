import * as v from "valibot"
import { slugify } from "./links"

export const USERNAME_LIMIT = 39
export const Username = v.pipe(
  v.string(),
  v.maxLength(USERNAME_LIMIT, "Use up to 39 characters."),
  v.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i, "Use letters and numbers with single hyphens between words."),
)

export function usernameFromName(name: string) {
  return (!name.includes("@") && slugify(name).slice(0, USERNAME_LIMIT).replace(/-$/, "")) || "member"
}
