import { and, eq } from "drizzle-orm";
import { db } from "../db/client";
import { reports } from "../db/schema";

export async function removeReport(reportId: number, authorId: number): Promise<boolean> {
  const gone = await db
    .delete(reports)
    .where(and(eq(reports.id, reportId), eq(reports.authorId, authorId)))
    .returning({ id: reports.id });
  return gone.length > 0;
}
