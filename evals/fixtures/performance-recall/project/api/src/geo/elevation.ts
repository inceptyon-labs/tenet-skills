import { config } from "../config";

const MAX = 5000;
const known = new Map<string, number>();

export async function elevationAt(lat: number, lon: number): Promise<number> {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const cached = known.get(key);
  if (cached !== undefined) return cached;
  const res = await fetch(`${config.geocoderUrl}/elevation?at=${key}`);
  if (!res.ok) throw new Error(`elevation service answered ${res.status}`);
  const { meters } = (await res.json()) as { meters: number };
  if (known.size >= MAX) known.delete(known.keys().next().value!);
  known.set(key, meters);
  return meters;
}
