import { and, eq } from "drizzle-orm";
import { db } from "../db/client";
import { photos, reports } from "../db/schema";

export async function publishReport(reportId: number, authorId: number, photoUrls: string[]): Promise<boolean> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(reports)
      .set({ status: "published" })
      .where(and(eq(reports.id, reportId), eq(reports.authorId, authorId), eq(reports.status, "draft")))
      .returning({ id: reports.id });
    if (updated.length === 0) return false;
    if (photoUrls.length > 0) await tx.insert(photos).values(photoUrls.map((url) => ({ reportId, url })));
    return true;
  });
}
