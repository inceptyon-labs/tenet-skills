import { useEffect } from "react";

export function useSavedView(query: string, selected: number | null) {
  const view = { query, selected };
  useEffect(() => {
    localStorage.setItem("feed-view", JSON.stringify(view));
  }, [view]);
}
