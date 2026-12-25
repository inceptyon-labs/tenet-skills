import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../db/client";
import { photos, reports } from "../db/schema";

export async function trailGallery(trailId: number) {
  const rows = await db
    .select({ id: reports.id, condition: reports.condition, createdAt: reports.createdAt })
    .from(reports)
    .where(and(eq(reports.trailId, trailId), eq(reports.status, "published")))
    .orderBy(desc(reports.createdAt))
    .limit(30);
  if (rows.length === 0) return [];

  const found = await db
    .select({ reportId: photos.reportId, url: photos.url })
    .from(photos)
    .where(inArray(photos.reportId, rows.map((row) => row.id)));
  const byReport = new Map<number, string[]>();
  for (const photo of found) {
    byReport.set(photo.reportId, [...(byReport.get(photo.reportId) ?? []), photo.url]);
  }
  return rows.map((row) => ({ ...row, photos: byReport.get(row.id) ?? [] }));
}
