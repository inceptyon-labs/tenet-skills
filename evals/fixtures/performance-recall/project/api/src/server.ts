import { serve } from "@hono/node-server";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import cron from "node-cron";
import { z } from "zod";
import { config } from "./config";
import { elevationAt } from "./geo/elevation";
import { geocode } from "./geo/geocode";
import { weeklyDigest } from "./jobs/digest";
import { sharePage } from "./pages/share";
import { reportsForTrail } from "./reports/byTrail";
import { reportDetail } from "./reports/detail";
import { exportTrail } from "./reports/export";
import { latestFeed } from "./reports/feed";
import { trailGallery } from "./reports/gallery";
import { reportHistory } from "./reports/history";
import { publishReport } from "./reports/publish";
import { removeReport } from "./reports/remove";
import { browseRegion } from "./trails/browse";
import { listRegions } from "./trails/regions";
import { homeFor } from "./users/home";
import { requireUser, type Env } from "./users/session";

const app = new Hono<Env>();
const id = zValidator("param", z.object({ id: z.coerce.number().int().positive() }));

app.get("/share/:id{[0-9]+}", sharePage);
app.get("/api/feed", async (c) => c.json(await latestFeed()));
app.get("/api/regions", async (c) => c.json(await listRegions()));
app.get("/api/regions/:id/trails", id, async (c) => c.json(await browseRegion(c.req.valid("param").id)));
app.get("/api/trails/:id/reports", id, async (c) => c.json(await reportsForTrail(c.req.valid("param").id)));
app.get("/api/trails/:id/gallery", id, async (c) => c.json(await trailGallery(c.req.valid("param").id)));
app.get("/api/reports/:id", id, async (c) => {
  const report = await reportDetail(c.req.valid("param").id);
  return report ? c.json(report) : c.json({ error: "not found" }, 404);
});

app.use("/api/me/*", requireUser);
app.get("/api/me/home", async (c) => c.json(await homeFor(c.get("userId"))));
app.get("/api/me/history", zValidator("query", z.object({ before: z.coerce.date().optional() })), async (c) =>
  c.json(await reportHistory(c.get("userId"), c.req.valid("query").before ?? new Date())),
);
app.get("/api/me/trails/:id/export", id, async (c) => c.text(await exportTrail(c.req.valid("param").id)));
app.get("/api/me/places", zValidator("query", z.object({ q: z.string().min(2).max(200) })), async (c) =>
  c.json(await geocode(c.req.valid("query").q)),
);
app.get(
  "/api/me/elevation",
  zValidator("query", z.object({ lat: z.coerce.number().min(-90).max(90), lon: z.coerce.number().min(-180).max(180) })),
  async (c) => {
    const { lat, lon } = c.req.valid("query");
    return c.json({ meters: await elevationAt(lat, lon) });
  },
);
app.post(
  "/api/me/reports/:id/publish",
  id,
  zValidator("json", z.object({ photoUrls: z.array(z.string().url()).max(12) })),
  async (c) => {
    const done = await publishReport(c.req.valid("param").id, c.get("userId"), c.req.valid("json").photoUrls);
    return done ? c.body(null, 204) : c.json({ error: "not found" }, 404);
  },
);
app.delete("/api/me/reports/:id", id, async (c) => {
  const done = await removeReport(c.req.valid("param").id, c.get("userId"));
  return done ? c.body(null, 204) : c.json({ error: "not found" }, 404);
});

cron.schedule("0 6 * * 1", () => {
  weeklyDigest().catch((error) => console.error("weekly digest failed", error));
});

serve({ fetch: app.fetch, port: config.port });
