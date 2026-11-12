import { useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, FileStack, Trash2 } from "lucide-react";
import type { OptionValues, ToolDef } from "@shared/catalog";
import { defaultOptions } from "@shared/catalog";
import { useI18n } from "@/i18n";
import { deleteFile, uploadFiles, type ApiFile } from "@/lib/api";
import { useJob } from "@/lib/useJob";
import { formatBytes, formatNumber } from "@/lib/utils";
import { Dropzone } from "./Dropzone";
import { FileList } from "./FileList";
import { OptionsForm, type ExtraFile } from "./OptionsForm";
import { ErrorCard, ProgressCard, ResultCard } from "./JobViews";
import { CropPreview } from "./CropPreview";
import { Spinner } from "./ui";

export function ToolRunner({ tool }: { tool: ToolDef }) {
  const { t, pick, locale } = useI18n();
  const [files, setFiles] = useState<ApiFile[]>([]);
  const [uploading, setUploading] = useState<{ busy: boolean; ratio: number }>({ busy: false, ratio: 0 });
  const [options, setOptions] = useState<OptionValues>(() => defaultOptions(tool));
  const [extras, setExtras] = useState<Record<string, ExtraFile>>({});
  const job = useJob();
  const lastPayload = useRef<{
    files: string[];
    options: Record<string, unknown>;
    extras: Record<string, string>;
  } | null>(null);

  const setValue = (id: string, value: string | number | boolean) => {
    setOptions((current) => ({ ...current, [id]: value }));
  };

  const setExtra = (id: string, value: ExtraFile | null) => {
    setExtras((current) => {
      const next = { ...current };
      if (value) next[id] = value;
      else delete next[id];
      return next;
    });
  };

  const addFiles = async (incoming: File[]) => {
    if (incoming.length === 0) return;
    setUploading({ busy: true, ratio: 0 });
    try {
      const uploaded = await uploadFiles(incoming, (ratio) => setUploading({ busy: true, ratio }));
      setFiles((current) => {
        const base = tool.multiple ? current : [];
        if (!tool.multiple) current.forEach((file) => void deleteFile(file.id));
        const merged = [...base, ...uploaded];
        return tool.maxFiles ? merged.slice(0, tool.maxFiles) : merged;
      });
      job.reset();
    } catch (issue) {
      toast.error(issue instanceof Error ? issue.message : t("error.upload"));
    } finally {
      setUploading({ busy: false, ratio: 0 });
    }
  };

  const removeFile = (id: string) => {
    setFiles((current) => current.filter((file) => file.id !== id));
    void deleteFile(id);
  };

  const clearFiles = () => {
    files.forEach((file) => void deleteFile(file.id));
    setFiles([]);
  };

  const buildPayload = () => ({
    files: files.map((file) => file.id),
    options: { ...options } as Record<string, unknown>,
    extras: Object.fromEntries(Object.entries(extras).map(([key, value]) => [key, value.id])),
  });

  const canRun = (() => {
    if (uploading.busy || job.phase === "running") return false;
    if (files.length < tool.minFiles) return false;
    if (tool.id === "html-to-pdf" && files.length === 0) {
      if (options.source === "url") return String(options.url ?? "").trim().length > 0;
      return String(options.html ?? "").trim().length > 0;
    }
    return true;
  })();

  const submit = async () => {
    if (!canRun) return;
    const payload = buildPayload();
    lastPayload.current = payload;
    await job.start(tool.id, payload);
  };

  const retry = async () => {
    if (lastPayload.current) await job.start(tool.id, lastPayload.current);
  };

  if (job.phase === "running") {
    return (
      <ProgressCard
        job={job.job}
        title={t("tool.running")}
        subtitle={`${pick(tool.title)} — ${files.length > 1 ? `${formatNumber(files.length, locale)} ${t("common.files")}` : files[0]?.name ?? ""}`}
      />
    );
  }

  if (job.phase === "done" && job.job) {
    return (
      <ResultCard
        job={job.job}
        onReset={() => job.reset()}
        onNewFile={() => {
          clearFiles();
          setExtras({});
          setOptions(defaultOptions(tool));
          job.reset();
        }}
      />
    );
  }

  if (job.phase === "error") {
    return (
      <ErrorCard
        message={job.error ?? t("error.generic")}
        onRetry={() => void retry()}
        onReset={() => job.reset()}
      />
    );
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_368px]">
      <div className="space-y-4">
        {files.length === 0 ? (
          <Dropzone
            accept={tool.accept}
            multiple={tool.multiple}
            acceptLabel={pick(tool.acceptLabel)}
            onFiles={(incoming) => void addFiles(incoming)}
            disabled={uploading.busy}
          />
        ) : (
          <div className="surface p-3 sm:p-4">
            <div className="mb-2 flex items-center justify-between px-1">
              <div className="flex items-center gap-2 text-[0.8rem] font-medium text-muted">
                <FileStack className="h-4 w-4" />
                {formatNumber(files.length, locale)} {files.length > 1 ? t("common.files") : t("common.file")}
                <span className="text-muted-light">
                  · {formatBytes(files.reduce((total, file) => total + file.size, 0), locale)}
                </span>
              </div>
              <button
                type="button"
                onClick={clearFiles}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.72rem] font-medium text-muted transition-colors hover:bg-brand-soft hover:text-brand"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("upload.clear")}
              </button>
            </div>
            <FileList
              files={files}
              onRemove={removeFile}
              onReorder={setFiles}
              reorderable={tool.multiple && (tool.id === "merge" || tool.id === "image-to-pdf")}
            />
            {uploading.busy ? (
              <div className="mt-3 overflow-hidden rounded-full bg-canvas">
                <div
                  className="h-1.5 rounded-full bg-brand transition-all"
                  style={{ width: `${Math.max(4, uploading.ratio * 100)}%` }}
                />
              </div>
            ) : (
              <div className="mt-3">
                <Dropzone
                  accept={tool.accept}
                  multiple={tool.multiple}
                  acceptLabel={pick(tool.acceptLabel)}
                  onFiles={(incoming) => void addFiles(incoming)}
                  compact
                />
              </div>
            )}
          </div>
        )}

        {tool.id === "crop" && files[0] ? <CropPreview file={files[0]} options={options} /> : null}
      </div>

      <aside className="lg:sticky lg:top-24">
        <div className="surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[1.02rem] font-semibold tracking-tight">{t("tool.options")}</h2>
            {tool.options && tool.options.length > 0 ? (
              <button
                type="button"
                onClick={() => setOptions(defaultOptions(tool))}
                className="text-[0.72rem] font-medium text-muted transition-colors hover:text-ink"
              >
                {t("common.reset")}
              </button>
            ) : null}
          </div>
          <OptionsForm tool={tool} values={options} setValue={setValue} extras={extras} setExtra={setExtra} />
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canRun}
            className="btn btn-primary mt-6 w-full py-3 text-[0.95rem]"
          >
            {uploading.busy ? <Spinner className="h-4 w-4" /> : null}
            {uploading.busy ? t("common.loading") : pick(tool.title)}
            {!uploading.busy ? <ArrowRight className="h-4 w-4" /> : null}
          </button>
          {files.length < tool.minFiles ? (
            <p className="mt-2 text-center text-[0.72rem] text-muted">
              {tool.minFiles > 1
                ? locale === "fr"
                  ? `Ajoutez ${tool.minFiles} fichiers pour continuer.`
                  : `Add ${tool.minFiles} files to continue.`
                : t("upload.title")}
            </p>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
