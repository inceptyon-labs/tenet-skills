import { useEffect, useState } from "react";
import { getJson, type FeedItem } from "../lib/api";

export function useFeed() {
  const [items, setItems] = useState<FeedItem[]>([]);
  useEffect(() => {
    const abort = new AbortController();
    const load = () => getJson<FeedItem[]>("/api/feed", abort.signal).then(setItems, () => undefined);
    void load();
    const timer = setInterval(load, 60_000);
    return () => {
      clearInterval(timer);
      abort.abort();
    };
  }, []);
  return items;
}
