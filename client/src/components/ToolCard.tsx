import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import type { ToolDef } from "@shared/catalog";
import { useI18n } from "@/i18n";
import { ToolIcon } from "./ToolIcon";
import { capabilityAvailable } from "@/lib/capabilities";
import { cx } from "@/lib/utils";

const ACCENTS: Record<string, { tile: string; icon: string; ring: string }> = {
  pdf: { tile: "bg-brand-soft", icon: "text-brand", ring: "group-hover:border-brand/30" },
  image: { tile: "bg-violet-soft", icon: "text-violet", ring: "group-hover:border-violet/30" },
  office: { tile: "bg-[#edf2ff]", icon: "text-[#2f62e0]", ring: "group-hover:border-[#2f62e0]/30" },
  security: { tile: "bg-mint-soft", icon: "text-mint", ring: "group-hover:border-mint/30" },
};

export function ToolCard({
  tool,
  caps,
  compact = false,
}: {
  tool: ToolDef;
  caps: import("@/lib/api").Capabilities | null;
  compact?: boolean;
}) {
  const { t, pick } = useI18n();
  const available = capabilityAvailable(caps, tool.requires);
  const accent = ACCENTS[tool.accent] ?? ACCENTS.pdf;

  const card = (
    <div
      className={cx(
        "group surface card-hover relative flex h-full flex-col gap-3 p-5",
        !available && "opacity-60",
        accent.ring,
      )}
    >
      <div className="flex items-start justify-between">
        <span className={cx("inline-flex h-11 w-11 items-center justify-center rounded-xl", accent.tile)}>
          <ToolIcon name={tool.icon} className={cx("h-[22px] w-[22px]", accent.icon)} />
        </span>
        <div className="flex items-center gap-1.5">
          {tool.badge === "new" ? <span className="chip chip-new">{t("tool.newBadge")}</span> : null}
          {tool.badge === "beta" ? <span className="chip chip-beta">{t("tool.betaBadge")}</span> : null}
          {!available ? (
            <span className="chip bg-ink/[0.06] text-muted" title={tool.requires}>
              {t("caps.missing")}
            </span>
          ) : null}
          <ArrowUpRight className="h-4 w-4 -translate-y-0.5 text-muted-light opacity-0 transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100" />
        </div>
      </div>
      <div>
        <h3 className="text-[1.02rem] font-semibold leading-tight text-ink">{pick(tool.title)}</h3>
        {!compact ? (
          <p className="mt-1.5 line-clamp-3 text-[0.855rem] leading-relaxed text-muted">{pick(tool.blurb)}</p>
        ) : null}
      </div>
      <span className="mt-auto pt-1 text-[0.7rem] font-medium uppercase tracking-[0.09em] text-muted-light">
        {pick(tool.acceptLabel).split("—")[0].trim()}
      </span>
    </div>
  );

  if (!available) {
    return (
      <div className="cursor-not-allowed" title={tool.requires === "tesseract" ? "Tesseract OCR absent" : undefined}>
        {card}
      </div>
    );
  }

  return (
    <Link to={`/tool/${tool.id}`} className="block h-full rounded-[18px] focus-visible:outline-offset-4">
      {card}
    </Link>
  );
}
