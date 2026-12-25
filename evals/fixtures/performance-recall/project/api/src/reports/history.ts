import { and, desc, eq, lt } from "drizzle-orm";
import { db } from "../db/client";
import { reports } from "../db/schema";

const PAGE = 25;

export async function reportHistory(authorId: number, before: Date) {
  const rows = await db
    .select({ id: reports.id, condition: reports.condition, createdAt: reports.createdAt })
    .from(reports)
    .where(and(eq(reports.authorId, authorId), lt(reports.createdAt, before)))
    .orderBy(desc(reports.createdAt))
    .limit(PAGE + 1);
  return { items: rows.slice(0, PAGE), more: rows.length > PAGE };
}
