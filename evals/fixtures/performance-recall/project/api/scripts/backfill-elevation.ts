import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { db } from "../src/db/client";

const BATCH = 500;
const file = process.argv[2];
if (!file) throw new Error("usage: backfill-elevation <trail_id,meters csv>");

const rows = readFileSync(file, "utf8")
  .trim()
  .split("\n")
  .map((line) => line.split(",").map(Number) as [number, number]);

for (let i = 0; i < rows.length; i += BATCH) {
  const values = sql.join(rows.slice(i, i + BATCH).map(([id, meters]) => sql`(${id}::int, ${meters}::int)`), sql`, `);
  await db.execute(sql`update trails set elevation_meters = v.meters from (values ${values}) as v(id, meters) where trails.id = v.id`);
}
process.exit(0);
