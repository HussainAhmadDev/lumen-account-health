import { useEffect, useState } from "react";

export type Loaded<T> =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; data: T; refreshing?: boolean };

/** Runs `load` when `deps` change. Data already on screen stays there while the next load runs. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): Loaded<T> & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Loaded<T>>({ state: "loading" });

  useEffect(() => {
    let current = true;
    setResult((last) => (last.state === "ready" ? { ...last, refreshing: true } : { state: "loading" }));
    load().then(
      (data) => {
        if (current) setResult({ state: "ready", data });
      },
      (error: unknown) => {
        if (current) setResult({ state: "error", message: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [...deps, attempt]);

  return { ...result, retry: () => setAttempt((n) => n + 1) };
}
