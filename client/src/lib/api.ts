export interface ApiFile {
  id: string;
  name: string;
  ext: string;
  size: number;
  mime: string;
  kind: "pdf" | "image" | "doc" | "sheet" | "slides" | "html" | "other";
  pages?: number;
  width?: number;
  height?: number;
}

export interface ApiOutput {
  id: string;
  name: string;
  size: number;
  mime: string;
}

export interface ApiJob {
  id: string;
  toolId: string;
  status: "queued" | "running" | "done" | "error";
  progress: number;
  stage?: string;
  summary?: string;
  meta?: Record<string, unknown>;
  error?: { code: string; message: string };
  outputs: ApiOutput[];
}

export interface Capabilities {
  poppler: { available: boolean; version?: string; hint?: string };
  magick: { available: boolean; version?: string; hint?: string };
  chrome: { available: boolean; hint?: string };
  tesseract: { available: boolean; version?: string; hint?: string };
  sharp: { available: boolean; version?: string };
  platform: string;
  version?: string;
  limits?: {
    maxFileBytes: number;
    maxTotalBytes: number;
    retentionMs: number;
  };
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code = "error", status = 500) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = (payload as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(
      error?.message ?? `Erreur ${response.status}`,
      error?.code ?? "http_error",
      response.status,
    );
  }
  return payload as T;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch (error) {
    throw new ApiError(
      "Impossible de joindre le serveur local. Vérifiez que le service Dok-uments est démarré.",
      "network_error",
      0,
    );
  }
  return parseResponse<T>(response);
}

export function uploadFiles(
  files: File[],
  onProgress?: (ratio: number) => void,
  signal?: AbortSignal,
): Promise<ApiFile[]> {
  return new Promise((resolve, reject) => {
    if (files.length === 0) {
      resolve([]);
      return;
    }
    const form = new FormData();
    for (const file of files) form.append("files", file, file.name);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/upload");
    xhr.responseType = "text";
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) onProgress(event.loaded / event.total);
    };
    xhr.onerror = () => reject(new ApiError("Le téléversement a échoué.", "upload_failed", 0));
    xhr.onabort = () => reject(new DOMException("aborted", "AbortError"));
    xhr.onload = () => {
      try {
        const payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.(1);
          resolve((payload as { files: ApiFile[] }).files);
        } else {
          const error = payload?.error as { code?: string; message?: string } | undefined;
          reject(new ApiError(error?.message ?? "Le téléversement a échoué.", error?.code ?? "upload_failed", xhr.status));
        }
      } catch {
        reject(new ApiError("Réponse du serveur illisible.", "upload_failed", xhr.status));
      }
    };
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(form);
  });
}

export async function runTool(
  toolId: string,
  payload: { files: string[]; options?: Record<string, unknown>; extras?: Record<string, string> },
  signal?: AbortSignal,
): Promise<{ jobId: string }> {
  return request<{ jobId: string }>(`/api/tools/${encodeURIComponent(toolId)}`, {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });
}

export async function getJob(jobId: string, signal?: AbortSignal): Promise<ApiJob> {
  return request<ApiJob>(`/api/jobs/${encodeURIComponent(jobId)}`, { signal });
}

export async function deleteFile(fileId: string): Promise<void> {
  await request(`/api/files/${encodeURIComponent(fileId)}`, { method: "DELETE" }).catch(() => undefined);
}

export async function getPages(
  fileId: string,
): Promise<{ pages: Array<{ index: number; width: number; height: number; rotation: number }>; count: number }> {
  return request(`/api/files/${encodeURIComponent(fileId)}/pages`);
}

export async function getCapabilities(): Promise<Capabilities> {
  return request<Capabilities>("/api/capabilities");
}

export function thumbUrl(fileId: string, page = 1, width = 420): string {
  return `/api/files/${encodeURIComponent(fileId)}/thumb?page=${page}&width=${width}`;
}

export function downloadUrl(jobId: string, outputId: string): string {
  return `/api/jobs/${encodeURIComponent(jobId)}/files/${encodeURIComponent(outputId)}`;
}

export async function waitForJob(
  jobId: string,
  onUpdate: (job: ApiJob) => void,
  signal?: AbortSignal,
): Promise<ApiJob> {
  const started = Date.now();
  for (;;) {
    if (signal?.aborted) throw new DOMException("aborted", "AbortError");
    const job = await getJob(jobId, signal);
    onUpdate(job);
    if (job.status === "done" || job.status === "error") return job;
    if (Date.now() - started > 30 * 60 * 1000) {
      throw new ApiError("Le traitement prend trop de temps. Réessayez avec un fichier plus petit.", "timeout");
    }
    await new Promise((resolve) => setTimeout(resolve, 420));
  }
}
