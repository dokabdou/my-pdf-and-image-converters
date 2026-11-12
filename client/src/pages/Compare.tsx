import { useRef, useState } from "react";
import { ArrowLeftRight, FileText, ScanSearch, X } from "lucide-react";
import { toast } from "sonner";
import type { OptionValues, ToolDef } from "@shared/catalog";
import { defaultOptions } from "@shared/catalog";
import { useI18n } from "@/i18n";
import { deleteFile, thumbUrl, uploadFiles, type ApiFile } from "@/lib/api";
import { useJob } from "@/lib/useJob";
import { formatBytes } from "@/lib/utils";
import { OptionsForm } from "@/components/OptionsForm";
import { ErrorCard, ProgressCard, ResultCard } from "@/components/JobViews";
import { Spinner } from "@/components/ui";

function Slot({
  label,
  file,
  onFile,
  onClear,
}: {
  label: string;
  file: ApiFile | null;
  onFile: (incoming: File[]) => void;
  onClear: () => void;
}) {
  const { t, locale } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="surface flex flex-col p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[0.72rem] font-semibold uppercase tracking-[0.1em] text-muted-light">{label}</span>
        {file ? (
          <button type="button" onClick={onClear} className="rounded-md p-1 text-muted hover:bg-brand-soft hover:text-brand" aria-label={t("upload.remove")}>
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
      {file ? (
        <>
          <div className="relative overflow-hidden rounded-lg border border-line bg-canvas" style={{ aspectRatio: "3 / 4" }}>
            <img src={thumbUrl(file.id, 1, 500)} alt="" className="h-full w-full object-contain object-top" />
          </div>
          <p className="mt-2 truncate text-[0.82rem] font-medium text-ink" title={file.name}>
            {file.name}
          </p>
          <p className="text-[0.72rem] text-muted">
            {formatBytes(file.size, locale)}
            {file.pages ? ` · ${file.pages} ${t("common.page").toLowerCase()}${file.pages > 1 ? "s" : ""}` : ""}
          </p>
        </>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex min-h-[220px] flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-canvas/40 px-4 text-center text-muted transition-colors hover:border-brand/40 hover:text-brand"
        >
          <FileText className="h-6 w-6" />
          <span className="text-[0.8rem] font-medium">{t("compare.dropHint")}</span>
          <span className="text-[0.7rem] text-muted-light">{t("compare.choose")}</span>
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(event) => {
          const files = event.target.files ? Array.from(event.target.files) : [];
          event.target.value = "";
          if (files.length) onFile(files);
        }}
      />
    </div>
  );
}

export function ComparePage({ tool }: { tool: ToolDef }) {
  const { t, pick } = useI18n();
  const [left, setLeft] = useState<ApiFile | null>(null);
  const [right, setRight] = useState<ApiFile | null>(null);
  const [options, setOptions] = useState<OptionValues>(() => defaultOptions(tool));
  const [busy, setBusy] = useState(false);
  const job = useJob();

  const upload = async (target: "left" | "right", incoming: File[]) => {
    setBusy(true);
    try {
      const [uploaded] = await uploadFiles(incoming.slice(0, 1));
      if (!uploaded) return;
      if (target === "left") {
        if (left) void deleteFile(left.id);
        setLeft(uploaded);
      } else {
        if (right) void deleteFile(right.id);
        setRight(uploaded);
      }
      job.reset();
    } catch (issue) {
      toast.error(issue instanceof Error ? issue.message : t("error.upload"));
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!left || !right) return;
    await job.start(tool.id, {
      files: [left.id, right.id],
      options: { ...options },
    });
  };

  if (job.phase === "running") {
    return <ProgressCard job={job.job} title={t("tool.running")} subtitle={pick(tool.title)} />;
  }
  if (job.phase === "done" && job.job) {
    const changed = Number(job.job.meta?.changedPages ?? 0);
    const total = Number(job.job.meta?.pages ?? 0);
    return (
      <div className="space-y-4">
        <div className="surface flex items-center justify-between gap-3 px-4 py-3">
          <span className="inline-flex items-center gap-2 text-[0.85rem] font-medium text-ink">
            <ScanSearch className="h-4 w-4 text-brand" />
            {changed === 0 ? t("compare.noDiff") : t("compare.differences", { count: changed, total })}
          </span>
          <span className="text-[0.72rem] text-muted">{t("compare.legend")}</span>
        </div>
        <ResultCard
          job={job.job}
          onReset={() => {
            job.reset();
            setLeft(null);
            setRight(null);
          }}
        />
      </div>
    );
  }
  if (job.phase === "error") {
    return <ErrorCard message={job.error ?? t("error.generic")} onRetry={() => void submit()} onReset={() => job.reset()} />;
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Slot
            label={t("compare.fileA")}
            file={left}
            onFile={(files) => void upload("left", files)}
            onClear={() => {
              if (left) void deleteFile(left.id);
              setLeft(null);
            }}
          />
          <Slot
            label={t("compare.fileB")}
            file={right}
            onFile={(files) => void upload("right", files)}
            onClear={() => {
              if (right) void deleteFile(right.id);
              setRight(null);
            }}
          />
        </div>
        <p className="flex items-center justify-center gap-2 text-center text-[0.75rem] text-muted">
          {busy ? <Spinner className="h-3.5 w-3.5" /> : <ArrowLeftRight className="h-3.5 w-3.5" />}
          {t("compare.subtitle")}
        </p>
      </div>

      <aside className="lg:sticky lg:top-24">
        <div className="surface p-5">
          <h2 className="text-[1.02rem] font-semibold tracking-tight">{t("tool.options")}</h2>
          <div className="mt-4">
            <OptionsForm tool={tool} values={options} setValue={(id, value) => setOptions((current) => ({ ...current, [id]: value }))} extras={{}} setExtra={() => undefined} />
          </div>
          <button
            type="button"
            className="btn btn-primary mt-6 w-full py-3"
            disabled={!left || !right || busy}
            onClick={() => void submit()}
          >
            {busy ? <Spinner className="h-4 w-4" /> : <ScanSearch className="h-4 w-4" />}
            {t("compare.run")}
          </button>
        </div>
      </aside>
    </div>
  );
}
