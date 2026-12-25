export type Digest = { total: number; byCondition: Record<string, number> };

export async function sendDigest(digest: Digest): Promise<void> {
  const url = process.env.DIGEST_WEBHOOK_URL;
  if (!url) return;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(digest),
  });
  if (!res.ok) throw new Error(`digest webhook answered ${res.status}`);
}
