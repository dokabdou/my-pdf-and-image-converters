import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, runTool, waitForJob, type ApiJob } from "./api";

export type JobPhase = "idle" | "running" | "done" | "error";

export interface JobControls {
  phase: JobPhase;
  job: ApiJob | null;
  error: string | null;
  start: (
    toolId: string,
    payload: { files: string[]; options?: Record<string, unknown>; extras?: Record<string, string> },
  ) => Promise<void>;
  reset: () => void;
}

export function useJob(): JobControls {
  const [phase, setPhase] = useState<JobPhase>("idle");
  const [job, setJob] = useState<ApiJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const start = useCallback(
    async (
      toolId: string,
      payload: { files: string[]; options?: Record<string, unknown>; extras?: Record<string, string> },
    ) => {
      controller.current?.abort();
      const abort = new AbortController();
      controller.current = abort;
      setPhase("running");
      setError(null);
      setJob(null);
      try {
        const { jobId } = await runTool(toolId, payload, abort.signal);
        const result = await waitForJob(jobId, (update) => setJob(update), abort.signal);
        setJob(result);
        if (result.status === "error") {
          setError(result.error?.message ?? "Le traitement a échoué.");
          setPhase("error");
        } else {
          setPhase("done");
        }
      } catch (issue) {
        if (abort.signal.aborted) return;
        const message =
          issue instanceof ApiError ? issue.message : issue instanceof Error ? issue.message : "Le traitement a échoué.";
        setError(message);
        setPhase("error");
      }
    },
    [],
  );

  const reset = useCallback(() => {
    controller.current?.abort();
    setPhase("idle");
    setJob(null);
    setError(null);
  }, []);

  return { phase, job, error, start, reset };
}
