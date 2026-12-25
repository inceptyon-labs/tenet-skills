import { asc } from "drizzle-orm";
import { db } from "../db/client";
import { regions } from "../db/schema";

export async function listRegions() {
  return db.select().from(regions).orderBy(asc(regions.name));
}
