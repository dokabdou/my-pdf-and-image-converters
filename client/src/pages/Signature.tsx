import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Eraser, ImageUp, PenLine, Type as TypeIcon, Upload, X } from "lucide-react";
import { toast } from "sonner";
import type { ToolDef } from "@shared/catalog";
import { useI18n } from "@/i18n";
import { deleteFile, getPages, thumbUrl, uploadFiles, type ApiFile } from "@/lib/api";
import { useJob } from "@/lib/useJob";
import { cx } from "@/lib/utils";
import { Dropzone } from "@/components/Dropzone";
import { ErrorCard, ProgressCard, ResultCard } from "@/components/JobViews";
import { Spinner } from "@/components/ui";

type SignatureTab = "draw" | "type" | "upload";

const SIGNATURE_FONTS: Array<{ label: string; value: string }> = [
  { label: "Script", value: "'Segoe Script', 'Brush Script MT', cursive" },
  { label: "Manuscrite", value: "'Comic Sans MS', 'Ink Free', cursive" },
  { label: "Élégante", value: "Georgia, 'Times New Roman', serif" },
  { label: "Simple", value: "'Segoe UI', Arial, sans-serif" },
];

function trimTransparent(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) {
        resolve(dataUrl);
        return;
      }
      context.drawImage(image, 0, 0);
      const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
      let minX = width;
      let minY = height;
      let maxX = 0;
      let maxY = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (data[(y * width + x) * 4 + 3] > 12) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX <= minX || maxY <= minY) {
        resolve(dataUrl);
        return;
      }
      const padding = 8;
      minX = Math.max(0, minX - padding);
      minY = Math.max(0, minY - padding);
      maxX = Math.min(width - 1, maxX + padding);
      maxY = Math.min(height - 1, maxY + padding);
      const cropped = document.createElement("canvas");
      cropped.width = maxX - minX + 1;
      cropped.height = maxY - minY + 1;
      cropped.getContext("2d")?.drawImage(canvas, minX, minY, cropped.width, cropped.height, 0, 0, cropped.width, cropped.height);
      resolve(cropped.toDataURL("image/png"));
    };
    image.onerror = () => resolve(dataUrl);
    image.src = dataUrl;
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [metadata, base64] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(metadata ?? "")?.[1] ?? "image/png";
  const binary = atob(base64 ?? "");
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: mime });
}

export function SignaturePage({ tool }: { tool: ToolDef }) {
  const { t, pick, locale } = useI18n();
  const [file, setFile] = useState<ApiFile | null>(null);
  const [pageCount, setPageCount] = useState(1);
  const [page, setPage] = useState(0);
  const [tab, setTab] = useState<SignatureTab>("draw");
  const [signature, setSignature] = useState<string | null>(null);
  const [signatureAspect, setSignatureAspect] = useState(3);
  const [typedText, setTypedText] = useState("");
  const [font, setFont] = useState(SIGNATURE_FONTS[0].value);
  const [inkColor, setInkColor] = useState("#14121c");
  const [box, setBox] = useState({ x: 0.62, y: 0.76, width: 0.26 });
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origin: typeof box } | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const job = useJob();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = inkColor;
    context.lineWidth = 4.8;
    context.lineCap = "round";
    context.lineJoin = "round";
  }, [inkColor, tab]);

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
  };

  const canvasPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const startDraw = (event: React.PointerEvent<HTMLCanvasElement>) => {
    drawing.current = true;
    lastPoint.current = canvasPoint(event);
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
  };

  const moveDraw = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const point = canvasPoint(event);
    if (!canvas || !context || !lastPoint.current) return;
    context.beginPath();
    context.moveTo(lastPoint.current.x, lastPoint.current.y);
    context.lineTo(point.x, point.y);
    context.stroke();
    lastPoint.current = point;
  };

  const endDraw = () => {
    drawing.current = false;
    lastPoint.current = null;
  };

  const useDrawn = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const trimmed = await trimTransparent(canvas.toDataURL("image/png"));
    applySignature(trimmed);
  };

  const useTyped = async () => {
    const text = typedText.trim();
    if (!text) return;
    const canvas = document.createElement("canvas");
    canvas.width = 1400;
    canvas.height = 420;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = inkColor;
    context.textAlign = "center";
    context.textBaseline = "middle";
    let size = 150;
    context.font = `${size}px ${font}`;
    while (context.measureText(text).width > canvas.width - 80 && size > 40) {
      size -= 6;
      context.font = `${size}px ${font}`;
    }
    context.fillText(text, canvas.width / 2, canvas.height / 2 + 10);
    const trimmed = await trimTransparent(canvas.toDataURL("image/png"));
    applySignature(trimmed);
  };

  const useUploaded = (chosen: File) => {
    const reader = new FileReader();
    reader.onload = () => applySignature(String(reader.result));
    reader.readAsDataURL(chosen);
  };

  const applySignature = (dataUrl: string) => {
    const image = new Image();
    image.onload = () => setSignatureAspect(image.naturalWidth / Math.max(1, image.naturalHeight));
    image.src = dataUrl;
    setSignature(dataUrl);
  };

  const uploadPdf = async (incoming: File[]) => {
    const [first] = incoming;
    if (!first) return;
    setBusy(true);
    try {
      const [uploaded] = await uploadFiles([first]);
      if (!uploaded) return;
      const loaded = await getPages(uploaded.id);
      setFile(uploaded);
      setPageCount(loaded.count);
      setPage(0);
      job.reset();
    } catch (issue) {
      toast.error(issue instanceof Error ? issue.message : t("error.upload"));
    } finally {
      setBusy(false);
    }
  };

  const onSignaturePointerDown = (event: React.PointerEvent) => {
    event.stopPropagation();
    dragRef.current = { startX: event.clientX, startY: event.clientY, origin: box };
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
  };

  const onSignaturePointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || !previewRef.current) return;
    const rect = previewRef.current.getBoundingClientRect();
    const dx = (event.clientX - drag.startX) / rect.width;
    const dy = (event.clientY - drag.startY) / rect.height;
    setBox({
      ...drag.origin,
      x: Math.max(0, Math.min(1 - drag.origin.width, drag.origin.x + dx)),
      y: Math.max(0, Math.min(1 - 0.03, drag.origin.y + dy)),
    });
  };

  const submit = async () => {
    if (!file || !signature) return;
    setBusy(true);
    try {
      // Convert locally instead of fetching the data: URL: the strict CSP only
      // allows connect-src 'self'.
      const blob = dataUrlToBlob(signature);
      const [uploaded] = await uploadFiles([new File([blob], "signature.png", { type: "image/png" })]);
      if (!uploaded) return;
      await job.start(tool.id, {
        files: [file.id],
        options: { page: page + 1, x: box.x, y: box.y, width: box.width },
        extras: { signature: uploaded.id },
      });
    } catch (issue) {
      toast.error(issue instanceof Error ? issue.message : t("error.upload"));
    } finally {
      setBusy(false);
    }
  };

  if (job.phase === "running") {
    return <ProgressCard job={job.job} title={t("tool.running")} subtitle={pick(tool.title)} />;
  }
  if (job.phase === "done" && job.job) {
    return (
      <ResultCard
        job={job.job}
        onReset={() => {
          job.reset();
          setSignature(null);
        }}
      />
    );
  }
  if (job.phase === "error") {
    return <ErrorCard message={job.error ?? t("error.generic")} onRetry={() => void submit()} onReset={() => job.reset()} />;
  }

  if (!file) {
    return busy ? (
      <div className="surface flex items-center justify-center gap-3 px-6 py-24 text-sm text-muted">
        <Spinner className="h-4 w-4" /> {t("common.loading")}
      </div>
    ) : (
      <Dropzone accept={tool.accept} multiple={false} acceptLabel={pick(tool.acceptLabel)} onFiles={(files) => void uploadPdf(files)} />
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="surface p-3">
        <div className="mb-2 flex items-center justify-between px-1">
          <span className="text-[0.78rem] text-muted">{t("sign.position")}</span>
          <div className="flex items-center gap-1 text-[0.75rem] text-muted">
            <button
              type="button"
              className="rounded-md p-1 hover:bg-canvas disabled:opacity-30"
              disabled={page === 0}
              onClick={() => setPage((current) => Math.max(0, current - 1))}
              aria-label={t("common.previous")}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="tabular-nums">{t("common.pageOf", { page: page + 1, total: pageCount })}</span>
            <button
              type="button"
              className="rounded-md p-1 hover:bg-canvas disabled:opacity-30"
              disabled={page >= pageCount - 1}
              onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))}
              aria-label={t("common.next")}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div ref={previewRef} className="relative mx-auto max-h-[70vh] w-full max-w-[560px] overflow-hidden rounded-lg border border-line bg-white">
          <img src={thumbUrl(file.id, page + 1, 1200)} alt="" className="block h-auto w-full" draggable={false} />
          {signature ? (
            <div
              onPointerDown={onSignaturePointerDown}
              onPointerMove={onSignaturePointerMove}
              onPointerUp={() => (dragRef.current = null)}
              className="absolute cursor-move touch-none rounded border border-brand/60 bg-brand/5 p-0.5"
              style={{
                left: `${box.x * 100}%`,
                top: `${box.y * 100}%`,
                width: `${box.width * 100}%`,
                height: `calc(${box.width * 100}% / ${signatureAspect})`,
              }}
            >
              <img src={signature} alt="signature" className="h-full w-full object-contain" draggable={false} />
            </div>
          ) : null}
        </div>
        <p className="mt-2 text-center text-[0.72rem] text-muted">{t("sign.hint")}</p>
      </div>

      <aside className="space-y-3">
        <div className="surface p-4">
          <div className="flex rounded-lg bg-canvas p-1">
            {(
              [
                ["draw", PenLine, t("sign.draw")],
                ["type", TypeIcon, t("sign.type")],
                ["upload", Upload, t("sign.upload")],
              ] as const
            ).map(([value, Icon, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setTab(value)}
                className={cx(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[0.78rem] font-medium transition-colors",
                  tab === value ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {tab === "draw" ? (
            <div className="mt-3">
              <canvas
                ref={canvasRef}
                width={640}
                height={220}
                className="w-full touch-none rounded-lg border border-dashed border-line-strong bg-white"
                onPointerDown={startDraw}
                onPointerMove={moveDraw}
                onPointerUp={endDraw}
                onPointerLeave={endDraw}
              />
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="color"
                  value={inkColor}
                  onChange={(event) => setInkColor(event.target.value)}
                  className="h-8 w-9 cursor-pointer rounded border border-line bg-transparent"
                  aria-label={t("editor.color")}
                />
                <button type="button" className="btn btn-ghost h-8 px-2 text-xs" onClick={clearCanvas}>
                  <Eraser className="h-3.5 w-3.5" /> {t("sign.clear")}
                </button>
                <button type="button" className="btn btn-secondary ml-auto h-8 px-3 text-xs" onClick={() => void useDrawn()}>
                  <Check className="h-3.5 w-3.5" /> {t("sign.confirm")}
                </button>
              </div>
            </div>
          ) : tab === "type" ? (
            <div className="mt-3 space-y-2">
              <input
                className="input"
                value={typedText}
                placeholder={t("sign.placeholder")}
                onChange={(event) => setTypedText(event.target.value)}
              />
              <select className="input" value={font} onChange={(event) => setFont(event.target.value)}>
                {SIGNATURE_FONTS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
              <div
                className="flex h-24 items-center justify-center rounded-lg border border-dashed border-line-strong bg-white px-3 text-center text-[1.6rem] text-ink"
                style={{ fontFamily: font }}
              >
                {typedText.trim() || t("sign.placeholder")}
              </div>
              <button
                type="button"
                className="btn btn-secondary w-full text-xs"
                onClick={() => void useTyped()}
                disabled={!typedText.trim()}
              >
                <Check className="h-3.5 w-3.5" /> {t("sign.confirm")}
              </button>
            </div>
          ) : (
            <div className="mt-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(event) => {
                  const chosen = event.target.files?.[0];
                  event.target.value = "";
                  if (chosen) useUploaded(chosen);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-line-strong bg-canvas/40 px-3 py-8 text-xs text-muted hover:border-brand/40 hover:text-brand"
              >
                <ImageUp className="h-5 w-5" />
                {t("sign.uploadHint")}
              </button>
            </div>
          )}

          {signature ? (
            <div className="mt-4 rounded-lg border border-line bg-canvas/50 p-3">
              <div className="flex items-center justify-between">
                <span className="text-[0.72rem] font-semibold uppercase tracking-wide text-muted-light">
                  {t("sign.change")}
                </span>
                <button
                  type="button"
                  onClick={() => setSignature(null)}
                  className="rounded-md p-1 text-muted hover:bg-brand-soft hover:text-brand"
                  aria-label={t("upload.remove")}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <img src={signature} alt="signature" className="mt-2 max-h-20 w-full object-contain" />
            </div>
          ) : null}
        </div>

        <div className="surface space-y-3 p-4">
          <label className="block text-[0.78rem] text-muted">
            {t("sign.width")} · {Math.round(box.width * 100)}%
            <input
              type="range"
              min={8}
              max={60}
              value={Math.round(box.width * 100)}
              onChange={(event) => setBox((current) => ({ ...current, width: Number(event.target.value) / 100 }))}
              className="mt-1 w-full accent-brand"
            />
          </label>
          <p className="text-[0.72rem] leading-relaxed text-muted-light">
            {locale === "fr"
              ? "Cliquez sur Appliquer : la signature est incrustée dans le PDF, sans modification du contenu."
              : "Click Apply: the signature is stamped into the PDF without altering its content."}
          </p>
          <button
            type="button"
            className="btn btn-primary w-full"
            onClick={() => void submit()}
            disabled={!signature || busy}
          >
            {busy ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />}
            {pick(tool.title)}
          </button>
          <button
            type="button"
            className="btn btn-ghost w-full text-xs"
            onClick={() => {
              void deleteFile(file.id);
              setFile(null);
              setSignature(null);
            }}
          >
            {t("upload.clear")}
          </button>
        </div>
      </aside>
    </div>
  );
}
