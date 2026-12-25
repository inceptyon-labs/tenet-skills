import { desc, eq } from "drizzle-orm";
import { db } from "../db/client";
import { follows, reports, trails } from "../db/schema";

export async function homeFor(userId: number) {
  const followed = await db
    .select({ id: trails.id, name: trails.name })
    .from(follows)
    .innerJoin(trails, eq(trails.id, follows.trailId))
    .where(eq(follows.userId, userId))
    .limit(50);
  const mine = await db
    .select({ id: reports.id, condition: reports.condition, createdAt: reports.createdAt })
    .from(reports)
    .where(eq(reports.authorId, userId))
    .orderBy(desc(reports.createdAt))
    .limit(10);
  return { followed, mine };
}
