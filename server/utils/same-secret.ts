import { constantTimeEqual } from "better-auth/crypto"

export const sameSecret = (a: string | null | undefined, b: string | null | undefined) =>
  typeof a === "string" && typeof b === "string" && constantTimeEqual(a, b)
