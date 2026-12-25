import { config } from "../config";

export type Place = { lat: number; lon: number; label: string };

const known = new Map<string, Place[]>();

export async function geocode(query: string): Promise<Place[]> {
  const cached = known.get(query);
  if (cached) return cached;
  const res = await fetch(`${config.geocoderUrl}/search?q=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error(`geocoder answered ${res.status}`);
  const places = (await res.json()) as Place[];
  known.set(query, places);
  return places;
}
