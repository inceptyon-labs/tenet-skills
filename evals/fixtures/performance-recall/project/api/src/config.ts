import { readFileSync } from "node:fs";

const build = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { name: string };

export const config = {
  service: build.name,
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? "postgres://localhost/trails",
  geocoderUrl: process.env.GEOCODER_URL ?? "https://geocoder.example.com",
};
