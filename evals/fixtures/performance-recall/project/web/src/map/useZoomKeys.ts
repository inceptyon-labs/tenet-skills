import { useEffect } from "react";

export function useZoomKeys(onZoom: (step: 1 | -1) => void) {
  useEffect(() => {
    const abort = new AbortController();
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "+") onZoom(1);
        if (event.key === "-") onZoom(-1);
      },
      { signal: abort.signal },
    );
    return () => abort.abort();
  }, [onZoom]);
}
