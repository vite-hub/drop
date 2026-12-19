import { constantTimeEqual } from "better-auth/crypto"

/** Compare two secrets, tokens or hashes without leaking where they differ. */
export const sameSecret = (a: string | null | undefined, b: string | null | undefined) =>
  typeof a === "string" && typeof b === "string" && constantTimeEqual(a, b)
