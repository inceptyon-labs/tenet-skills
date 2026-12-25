# trail-reports

Hikers report the condition of trails: mud, snow, fallen trees, closures. `api/` is a Hono server on
Node with Postgres through Drizzle. `web/` is a React app built with Vite.

About 40,000 trails, 2 million reports and 300,000 users. A popular trail gets several hundred reports a
year. The `regions` table has one row per county and is edited by hand (67 rows).
