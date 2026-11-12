import { AlertTriangle, Check, Download, FileOutput, RotateCcw, Sparkles } from "lucide-react";
import type { ApiJob } from "@/lib/api";
import { downloadUrl } from "@/lib/api";
import { useI18n } from "@/i18n";
import { formatBytes, formatNumber } from "@/lib/utils";
import type { MessageKey } from "@/i18n";

function stageLabelKey(stage?: string): MessageKey {
  return `stage.${stage ?? "done"}` as MessageKey;
}

export function ProgressCard({
  job,
  title,
  subtitle,
}: {
  job: ApiJob | null;
  title: string;
  subtitle?: string;
}) {
  const { t, locale } = useI18n();
  const progress = Math.max(0.02, Math.min(1, job?.progress ?? 0.02));
  const radius = 34;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="surface animate-fade flex flex-col items-center px-6 py-14 text-center">
      <div className="relative h-[92px] w-[92px]">
        <svg viewBox="0 0 84 84" className="h-full w-full -rotate-90">
          <circle cx="42" cy="42" r={radius} fill="none" stroke="#eeeaf4" strokeWidth="6" />
          <circle
            cx="42"
            cy="42"
            r={radius}
            fill="none"
            stroke="url(#progress-gradient)"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
            style={{ transition: "stroke-dashoffset 420ms cubic-bezier(.22,1,.36,1)" }}
          />
          <defs>
            <linearGradient id="progress-gradient" x1="0" y1="0" x2="1" y2="1">
              <stop stopColor="#ef5148" />
              <stop offset="1" stopColor="#e0342b" />
            </linearGradient>
          </defs>
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-display text-lg font-bold tabular-nums text-ink">
          {Math.round(progress * 100)}%
        </span>
      </div>
      <h2 className="mt-6 text-[1.25rem] font-semibold tracking-tight">{title}</h2>
      {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
      <div className="mt-6 w-full max-w-sm overflow-hidden rounded-full bg-canvas">
        <div
          className="h-1.5 rounded-full bg-gradient-to-r from-[#ef5148] to-[#e0342b] transition-all duration-500"
          style={{ width: `${progress * 100}%` }}
        />
      </div>
      <div className="mt-4 flex items-center gap-2 text-[0.82rem] text-muted">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-brand" />
        </span>
        {t(stageLabelKey(job?.stage))}
      </div>
      <p className="mt-1 text-[0.72rem] text-muted-light">
        {locale === "fr" ? "Le traitement se fait sur votre machine." : "Processing happens on your machine."}
      </p>
    </div>
  );
}

export function ResultCard({ job, onReset, onNewFile }: { job: ApiJob; onReset: () => void; onNewFile?: () => void }) {
  const { t, locale } = useI18n();
  return (
    <div className="surface animate-rise overflow-hidden">
      <div className="relative border-b border-line bg-gradient-to-br from-mint-soft/80 via-white to-white px-6 py-8">
        <div className="flex flex-col items-center text-center">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-mint text-white shadow-[0_10px_24px_-12px_rgba(31,157,117,.9)]">
            <Check className="h-6 w-6" strokeWidth={2.6} />
          </span>
          <h2 className="mt-4 text-[1.35rem] font-bold tracking-tight">{t("tool.resultTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{job.summary ?? t("tool.resultSubtitle")}</p>
        </div>
      </div>

      <div className="space-y-2 px-4 py-4 sm:px-6">
        {job.outputs.map((output) => (
          <div
            key={output.id}
            className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-3"
          >
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-brand-soft text-brand">
              <FileOutput className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[0.9rem] font-semibold text-ink">{output.name}</p>
              <p className="text-[0.75rem] text-muted">{formatBytes(output.size, locale)}</p>
            </div>
            <a className="btn btn-primary" href={downloadUrl(job.id, output.id)} download>
              <Download className="h-4 w-4" />
              {t("tool.download")}
            </a>
          </div>
        ))}
      </div>

      {job.meta && Array.isArray(job.meta.diffs) && job.meta.diffs.length > 0 ? (
        <div className="border-t border-line px-4 py-4 sm:px-6">
          <p className="text-[0.72rem] font-semibold uppercase tracking-[0.1em] text-muted-light">
            {t("tool.summary")}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {(job.meta.diffs as Array<{ page: number; ratio: number }>).map((diff) => (
              <div
                key={diff.page}
                className="flex items-center justify-between rounded-lg border border-line px-2.5 py-1.5 text-[0.72rem]"
              >
                <span className="text-muted">
                  {t("common.page")} {diff.page}
                </span>
                <span className={diff.ratio > 0.0005 ? "font-semibold text-brand" : "text-mint"}>
                  {diff.ratio > 0.0005 ? `${(diff.ratio * 100).toFixed(1)} %` : "="}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-canvas/40 px-4 py-4 sm:px-6">
        <button type="button" className="btn btn-ghost" onClick={onReset}>
          <RotateCcw className="h-4 w-4" />
          {t("tool.startOver")}
        </button>
        <span className="inline-flex items-center gap-1.5 text-[0.72rem] text-muted-light">
          <Sparkles className="h-3.5 w-3.5" />
          {t("tool.expires")}
        </span>
        {onNewFile ? (
          <button type="button" className="btn btn-secondary" onClick={onNewFile}>
            {t("tool.addMore")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function ErrorCard({ message, onRetry, onReset }: { message: string; onRetry: () => void; onReset: () => void }) {
  const { t } = useI18n();
  return (
    <div className="surface animate-fade flex flex-col items-center px-6 py-12 text-center">
      <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-brand">
        <AlertTriangle className="h-6 w-6" />
      </span>
      <h2 className="mt-4 text-[1.2rem] font-semibold">{t("error.generic")}</h2>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">{message}</p>
      <div className="mt-6 flex gap-2">
        <button type="button" className="btn btn-secondary" onClick={onReset}>
          {t("common.cancel")}
        </button>
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          {t("common.retry")}
        </button>
      </div>
    </div>
  );
}

export function OutputsSummary({ job }: { job: ApiJob }) {
  const { locale } = useI18n();
  const total = job.outputs.reduce((sum, output) => sum + output.size, 0);
  return (
    <span className="text-xs text-muted-light">
      {formatNumber(job.outputs.length, locale)} {job.outputs.length > 1 ? "fichiers" : "fichier"} ·{" "}
      {formatBytes(total, locale)}
    </span>
  );
}
