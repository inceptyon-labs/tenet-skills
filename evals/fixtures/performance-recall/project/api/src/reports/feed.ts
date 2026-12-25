import { asc, desc, eq } from "drizzle-orm";
import { db } from "../db/client";
import { photos, reports } from "../db/schema";

export async function latestFeed() {
  const rows = await db
    .select({ id: reports.id, condition: reports.condition, body: reports.body, createdAt: reports.createdAt })
    .from(reports)
    .where(eq(reports.status, "published"))
    .orderBy(desc(reports.createdAt))
    .limit(50);

  const feed = [];
  for (const row of rows) {
    const [cover] = await db
      .select({ url: photos.url })
      .from(photos)
      .where(eq(photos.reportId, row.id))
      .orderBy(asc(photos.id))
      .limit(1);
    feed.push({ ...row, coverUrl: cover?.url ?? null });
  }
  return feed;
}
