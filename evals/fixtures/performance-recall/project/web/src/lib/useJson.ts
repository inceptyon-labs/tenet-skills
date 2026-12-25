import { useEffect, useState } from "react";
import { getJson } from "./api";

export function useJson<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; failed?: boolean }>({ path });
  useEffect(() => {
    const abort = new AbortController();
    getJson<T>(path, abort.signal).then(
      (data) => setState({ path, data }),
      () => {
        if (!abort.signal.aborted) setState({ path, failed: true });
      },
    );
    return () => abort.abort();
  }, [path]);
  return state.path === path ? state : { path };
}
