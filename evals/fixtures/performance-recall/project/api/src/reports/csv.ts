import type { reports } from "../db/schema";
import { displayName } from "../users/names";

const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;

export async function toCsvLine(row: typeof reports.$inferSelect): Promise<string> {
  const author = await displayName(row.authorId);
  return [row.createdAt.toISOString(), quote(author), quote(row.condition), quote(row.body)].join(",");
}
