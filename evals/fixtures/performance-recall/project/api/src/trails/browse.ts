import { asc, count, eq } from "drizzle-orm";
import { db } from "../db/client";
import { reports, trails } from "../db/schema";

export async function browseRegion(regionId: number) {
  const rows = await db
    .select({ id: trails.id, name: trails.name, lengthMeters: trails.lengthMeters })
    .from(trails)
    .where(eq(trails.regionId, regionId))
    .orderBy(asc(trails.name))
    .limit(40);
  return Promise.all(
    rows.map(async (trail) => {
      const [total] = await db.select({ value: count() }).from(reports).where(eq(reports.trailId, trail.id));
      return { ...trail, reports: total?.value ?? 0 };
    }),
  );
}
