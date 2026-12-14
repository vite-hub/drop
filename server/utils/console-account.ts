import { and, eq, isNull, or } from "drizzle-orm"
import { db } from "vite-hub/database"
import { user as users } from "../databases/default/index"

export async function consoleAccount(user: { email?: string; emailVerified?: boolean }) {
  if (!user.emailVerified || !user.email) return
  const [account] = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(
      and(
        eq(users.email, user.email.toLowerCase()),
        eq(users.emailVerified, true),
        or(isNull(users.banned), eq(users.banned, false)),
      ),
    )
    .limit(1)
  return account
}
