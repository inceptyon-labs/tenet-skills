export type Trail = { id: number; name: string; lengthMeters: number; reports: number };
export type Report = { id: number; condition: string; body: string; createdAt: string };
export type FeedItem = Report & { coverUrl: string | null };
export type Region = { id: number; name: string };

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, { signal });
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return (await res.json()) as T;
}
