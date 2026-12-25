import { and, asc, eq } from "drizzle-orm";
import { db } from "../db/client";
import { comments, reports } from "../db/schema";

export async function reportDetail(reportId: number) {
  const [report] = await db
    .select({ id: reports.id, condition: reports.condition, body: reports.body, createdAt: reports.createdAt })
    .from(reports)
    .where(and(eq(reports.id, reportId), eq(reports.status, "published")))
    .limit(1);
  if (!report) return null;
  const thread = await db
    .select({ id: comments.id, authorName: comments.authorName, body: comments.body })
    .from(comments)
    .where(eq(comments.reportId, report.id))
    .orderBy(asc(comments.createdAt))
    .limit(100);
  return { ...report, comments: thread };
}
