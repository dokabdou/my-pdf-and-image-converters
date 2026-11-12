import { useParams } from "react-router-dom";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { TOOL_BY_ID } from "@shared/catalog";
import { useI18n } from "@/i18n";
import { useCapabilities, capabilityAvailable } from "@/lib/capabilities";
import { BackLink } from "@/components/ui";
import { ToolIcon } from "@/components/ToolIcon";
import { ToolRunner } from "@/components/ToolRunner";
import { PageBoard } from "@/pages/PageBoard";
import { EditorPage } from "@/pages/Editor";
import { SignaturePage } from "@/pages/Signature";
import { ComparePage } from "@/pages/Compare";
import { NotFoundPage } from "@/pages/NotFound";
import { cx } from "@/lib/utils";

const ACCENTS: Record<string, string> = {
  pdf: "bg-brand-soft text-brand",
  image: "bg-violet-soft text-violet",
  office: "bg-[#edf2ff] text-[#2f62e0]",
  security: "bg-mint-soft text-mint",
};

const DEPENDENCY_LABEL: Record<string, string> = {
  poppler: "Poppler",
  magick: "ImageMagick",
  chrome: "Microsoft Edge / Chrome",
  tesseract: "Tesseract OCR",
  sharp: "sharp",
};

export function ToolPage() {
  const { toolId = "" } = useParams();
  const tool = TOOL_BY_ID[toolId];
  const { t, pick } = useI18n();
  const { caps } = useCapabilities();

  if (!tool) return <NotFoundPage />;

  const available = capabilityAvailable(caps, tool.requires);
  const dependency = tool.requires ? DEPENDENCY_LABEL[tool.requires] ?? tool.requires : "";

  return (
    <div>
      <section className="relative overflow-hidden border-b border-line/70">
        <div
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background:
              "radial-gradient(900px 320px at 20% -20%, rgba(224,52,43,0.09), transparent 60%), radial-gradient(700px 300px at 90% 0%, rgba(124,92,255,0.09), transparent 60%), linear-gradient(180deg,#faf8fb,#f7f5f8)",
          }}
        />
        <div className="mx-auto max-w-6xl px-4 pb-8 pt-6 sm:px-6">
          <BackLink label={t("tool.back")} />
          <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-5">
            <span
              className={cx(
                "inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl shadow-sm",
                ACCENTS[tool.accent] ?? ACCENTS.pdf,
              )}
            >
              <ToolIcon name={tool.icon} className="h-6 w-6" strokeWidth={1.7} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[1.7rem] font-bold leading-tight tracking-tight sm:text-[2rem]">
                  {pick(tool.title)}
                </h1>
                {tool.badge === "new" ? <span className="chip chip-new">{t("tool.newBadge")}</span> : null}
                {tool.badge === "beta" ? <span className="chip chip-beta">{t("tool.betaBadge")}</span> : null}
              </div>
              <p className="mt-2 max-w-3xl text-pretty text-[0.95rem] leading-relaxed text-muted">
                {pick(tool.description)}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-muted-light">
                <span>{pick(tool.acceptLabel)}</span>
                {tool.maxFiles ? <span>· {t("tool.maxFiles", { count: tool.maxFiles })}</span> : null}
                {tool.requires ? <span>· {t("tool.requires", { dependency })}</span> : null}
              </div>
            </div>
          </div>

          {!available ? (
            <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber/30 bg-amber-soft px-4 py-3 text-[0.82rem] text-[#8a6106]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">{t("tool.unavailable")}</p>
                <p className="mt-0.5">
                  {t("tool.unavailableHint", { hint: `${dependency}. ${caps?.tesseract.hint ?? ""}`.trim() })}
                </p>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        {!available ? (
          <div className="surface flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-canvas text-muted">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <p className="max-w-md text-sm leading-relaxed text-muted">
              {t("tool.unavailableHint", { hint: dependency })}
            </p>
            <a href="/#tools" className="btn btn-secondary mt-1">
              {t("tool.back")} <ArrowRight className="h-4 w-4" />
            </a>
          </div>
        ) : tool.ui === "page-board" ? (
          <PageBoard tool={tool} />
        ) : tool.ui === "editor" ? (
          <EditorPage tool={tool} />
        ) : tool.ui === "signature" ? (
          <SignaturePage tool={tool} />
        ) : tool.ui === "compare" ? (
          <ComparePage tool={tool} />
        ) : (
          <ToolRunner key={tool.id} tool={tool} />
        )}
      </section>
    </div>
  );
}
