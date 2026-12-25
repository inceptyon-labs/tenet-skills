import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { users } from "../db/schema";

export async function displayName(userId: number): Promise<string> {
  const [user] = await db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1);
  return user?.name ?? "Former member";
}
