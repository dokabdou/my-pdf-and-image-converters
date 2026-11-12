import { useEffect, useState } from "react";
import { getCapabilities, type Capabilities } from "./api";

let cache: Capabilities | null = null;
let pending: Promise<Capabilities> | null = null;

export function useCapabilities(): { caps: Capabilities | null; error: boolean } {
  const [caps, setCaps] = useState<Capabilities | null>(cache);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (cache) {
      setCaps(cache);
      return;
    }
    if (!pending) {
      pending = getCapabilities().catch((issue) => {
        pending = null;
        throw issue;
      });
    }
    pending
      .then((value) => {
        cache = value;
        if (!cancelled) setCaps(value);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { caps, error };
}

export function capabilityAvailable(caps: Capabilities | null, key?: string): boolean {
  if (!key) return true;
  if (!caps) return true;
  const entry = (caps as unknown as Record<string, { available?: boolean }>)[key];
  return entry ? entry.available !== false : true;
}
