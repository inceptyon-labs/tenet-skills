import { index, integer, pgTable, primaryKey, serial, text, timestamp } from "drizzle-orm/pg-core";

export const regions = pgTable("regions", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  sessionHash: text("session_hash").unique(),
});

export const trails = pgTable(
  "trails",
  {
    id: serial("id").primaryKey(),
    regionId: integer("region_id").notNull().references(() => regions.id),
    name: text("name").notNull(),
    lengthMeters: integer("length_meters").notNull(),
    elevationMeters: integer("elevation_meters"),
  },
  (t) => [index("trails_region_name_idx").on(t.regionId, t.name)],
);

export const reports = pgTable(
  "reports",
  {
    id: serial("id").primaryKey(),
    trailId: integer("trail_id").notNull().references(() => trails.id),
    authorId: integer("author_id").notNull().references(() => users.id),
    status: text("status", { enum: ["draft", "published"] }).notNull(),
    condition: text("condition").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("reports_trail_created_idx").on(t.trailId, t.createdAt),
    index("reports_author_created_idx").on(t.authorId, t.createdAt),
    index("reports_created_idx").on(t.createdAt),
  ],
);

export const comments = pgTable("comments", {
  id: serial("id").primaryKey(),
  reportId: integer("report_id").notNull().references(() => reports.id, { onDelete: "cascade" }),
  authorName: text("author_name").notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const photos = pgTable(
  "photos",
  {
    id: serial("id").primaryKey(),
    reportId: integer("report_id").notNull().references(() => reports.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
  },
  (t) => [index("photos_report_idx").on(t.reportId)],
);

export const flags = pgTable("flags", {
  id: serial("id").primaryKey(),
  reportId: integer("report_id").notNull().references(() => reports.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
});

export const follows = pgTable(
  "follows",
  {
    userId: integer("user_id").notNull().references(() => users.id),
    trailId: integer("trail_id").notNull().references(() => trails.id),
  },
  (t) => [primaryKey({ columns: [t.userId, t.trailId] })],
);
