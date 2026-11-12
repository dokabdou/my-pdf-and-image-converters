import { Crop } from "lucide-react";
import type { OptionValues } from "@shared/catalog";
import type { ApiFile } from "@/lib/api";
import { thumbUrl } from "@/lib/api";
import { useI18n } from "@/i18n";

export function CropPreview({ file, options }: { file: ApiFile; options: OptionValues }) {
  const { t } = useI18n();
  const width = file.width ?? 595;
  const height = file.height ?? 842;
  const toPt = (value: unknown) => ((Number(value) || 0) * 72) / 25.4;

  const inset = {
    left: Math.min(45, (toPt(options.left) / width) * 100),
    right: Math.min(45, (toPt(options.right) / width) * 100),
    top: Math.min(45, (toPt(options.top) / height) * 100),
    bottom: Math.min(45, (toPt(options.bottom) / height) * 100),
  };

  return (
    <div className="surface p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="inline-flex items-center gap-2 text-[0.95rem] font-semibold">
          <Crop className="h-4 w-4 text-brand" />
          {t("crop.title")}
        </h2>
        <span className="text-[0.7rem] text-muted-light">{t("crop.preview")}</span>
      </div>
      <div className="relative mx-auto max-w-[420px] overflow-hidden rounded-lg border border-line bg-canvas">
        <img src={thumbUrl(file.id, 1, 900)} alt="" className="block w-full" />
        <div
          className="pointer-events-none absolute rounded-sm border-2 border-dashed border-brand bg-brand/10"
          style={{
            left: `${inset.left}%`,
            right: `${inset.right}%`,
            top: `${inset.top}%`,
            bottom: `${inset.bottom}%`,
            boxShadow: "0 0 0 9999px rgba(247,245,248,.55)",
          }}
        />
      </div>
      {options.autoTrim ? (
        <p className="mt-2 text-center text-[0.72rem] text-muted-light">{t("crop.auto")}</p>
      ) : null}
    </div>
  );
}
