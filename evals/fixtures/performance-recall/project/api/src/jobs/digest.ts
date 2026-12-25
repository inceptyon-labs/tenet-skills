import { db } from "../db/client";
import { reports } from "../db/schema";
import { sendDigest } from "./mailer";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export async function weeklyDigest(now = new Date()) {
  const all = await db.select().from(reports);
  const recent = all.filter((r) => r.status === "published" && now.getTime() - r.createdAt.getTime() < WEEK_MS);
  const byCondition = new Map<string, number>();
  for (const report of recent) byCondition.set(report.condition, (byCondition.get(report.condition) ?? 0) + 1);
  await sendDigest({ total: recent.length, byCondition: Object.fromEntries(byCondition) });
}
