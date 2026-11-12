import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { ClipboardPaste, UploadCloud } from "lucide-react";
import { useI18n } from "@/i18n";
import { useCapabilities } from "@/lib/capabilities";
import { cx, formatBytes } from "@/lib/utils";

const DEFAULT_MAX_BYTES = 250 * 1024 * 1024;

export function Dropzone({
  accept,
  multiple,
  acceptLabel,
  onFiles,
  disabled,
  compact = false,
}: {
  accept: string[];
  multiple: boolean;
  acceptLabel: string;
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const { t, locale } = useI18n();
  const { caps } = useCapabilities();
  const maxBytes = caps?.limits?.maxFileBytes ?? DEFAULT_MAX_BYTES;
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const depth = useRef(0);

  const handleFiles = useCallback(
    (fileList: FileList | File[] | null) => {
      if (!fileList) return;
      const byExtension = Array.from(fileList).filter((file) => {
        const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
        return accept.length === 0 || accept.includes(ext);
      });
      const oversized = byExtension.filter((file) => file.size > maxBytes);
      const incoming = byExtension.filter((file) => file.size <= maxBytes);
      setError(
        oversized.length > 0
          ? t("upload.tooBig", { size: formatBytes(maxBytes, locale) })
          : null,
      );
      if (incoming.length > 0) onFiles(multiple ? incoming : incoming.slice(0, 1));
    },
    [accept, multiple, onFiles, maxBytes, t, locale],
  );

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (disabled) return;
      const items = event.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of items) {
        if (item.kind === "file") {
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
      if (files.length > 0) {
        event.preventDefault();
        handleFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [disabled, handleFiles]);

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    depth.current = 0;
    setDragging(false);
    if (disabled) return;
    handleFiles(event.dataTransfer.files);
  };

  const formats = accept.slice(0, 12).join(" · ");

  if (compact) {
    return (
      <div>
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          multiple={multiple}
          accept={accept.map((ext) => `.${ext}`).join(",")}
          onChange={(event) => {
            handleFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="btn btn-secondary w-full border-dashed"
        >
          <UploadCloud className="h-4 w-4" /> {t("tool.addMore")}
        </button>
        {error ? <p className="mt-1 text-[0.72rem] font-medium text-brand">{error}</p> : null}
      </div>
    );
  }

  return (
    <div
      onDragEnter={(event) => {
        event.preventDefault();
        depth.current++;
        setDragging(true);
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      }}
      onDrop={onDrop}
      onClick={() => !disabled && inputRef.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") inputRef.current?.click();
      }}
      className={cx(
        "group relative flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[18px] border-2 border-dashed px-6 py-12 text-center transition-all",
        dragging
          ? "border-brand bg-brand-soft/60"
          : "border-line-strong bg-surface hover:border-brand/50 hover:bg-brand-soft/20",
        disabled && "pointer-events-none opacity-60",
      )}
    >
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        multiple={multiple}
        accept={accept.map((ext) => `.${ext}`).join(",")}
        onChange={(event) => {
          handleFiles(event.target.files);
          event.target.value = "";
        }}
      />
      <span
        className={cx(
          "inline-flex h-14 w-14 items-center justify-center rounded-2xl transition-transform duration-300",
          dragging ? "scale-105 bg-brand text-white" : "bg-brand-soft text-brand group-hover:scale-105",
        )}
      >
        <UploadCloud className="h-6 w-6" strokeWidth={1.7} />
      </span>
      <div>
        <p className="text-[1.02rem] font-semibold text-ink">{t("upload.title")}</p>
        <p className="mt-1 text-sm text-muted">{t("upload.subtitle")}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 text-[0.75rem] text-muted-light">
        <span className="rounded-full bg-canvas px-2.5 py-1">{acceptLabel}</span>
        <span className="rounded-full bg-canvas px-2.5 py-1">{t("upload.maxSize", { size: formatBytes(maxBytes, locale) })}</span>
      </div>
      {accept.some((ext) => ["png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff"].includes(ext)) ? (
        <p className="mt-1 inline-flex items-center gap-1.5 text-[0.72rem] text-muted-light">
          <ClipboardPaste className="h-3.5 w-3.5" /> {t("upload.pasteHint")}
        </p>
      ) : null}
      {error ? <p className="text-[0.72rem] font-medium text-brand">{error}</p> : null}
      <span className="absolute bottom-3 right-4 text-[0.68rem] uppercase tracking-[0.08em] text-muted-light/70">
        {formats}
      </span>
    </div>
  );
}
