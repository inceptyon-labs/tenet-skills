import { and, desc, eq } from "drizzle-orm";
import { db } from "../db/client";
import { reports } from "../db/schema";

export async function reportsForTrail(trailId: number) {
  return db
    .select({ id: reports.id, condition: reports.condition, body: reports.body, createdAt: reports.createdAt })
    .from(reports)
    .where(and(eq(reports.trailId, trailId), eq(reports.status, "published")))
    .orderBy(desc(reports.createdAt));
}
