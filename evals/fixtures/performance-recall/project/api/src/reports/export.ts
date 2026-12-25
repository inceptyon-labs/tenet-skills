import { and, desc, eq } from "drizzle-orm";
import { db } from "../db/client";
import { reports } from "../db/schema";
import { toCsvLine } from "./csv";

export async function exportTrail(trailId: number): Promise<string> {
  const rows = await db
    .select()
    .from(reports)
    .where(and(eq(reports.trailId, trailId), eq(reports.status, "published")))
    .orderBy(desc(reports.createdAt))
    .limit(1000);
  const lines = ["date,author,condition,body"];
  for (const row of rows) lines.push(await toCsvLine(row));
  return lines.join("\n");
}
