import { useMemo, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Copy, GripVertical, RotateCcw, RotateCw, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import type { ToolDef } from "@shared/catalog";
import { useI18n } from "@/i18n";
import { deleteFile, getPages, thumbUrl, uploadFiles, type ApiFile } from "@/lib/api";
import { useJob } from "@/lib/useJob";
import { cx, formatNumber } from "@/lib/utils";
import { Dropzone } from "@/components/Dropzone";
import { ErrorCard, ProgressCard, ResultCard } from "@/components/JobViews";
import { Spinner } from "@/components/ui";

interface BoardPage {
  key: string;
  index: number;
  rotate: number;
  width: number;
  height: number;
}

function SortablePage({
  page,
  fileId,
  position,
  onRotate,
  onDuplicate,
  onDelete,
  total,
}: {
  page: BoardPage;
  fileId: string;
  position: number;
  onRotate: (key: string, delta: number) => void;
  onDuplicate: (key: string) => void;
  onDelete: (key: string) => void;
  total: number;
}) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: page.key });
  const rotation = ((page.rotate % 360) + 360) % 360;
  const fitScale = rotation === 90 || rotation === 270 ? Math.min(page.width / page.height, page.height / page.width) : 1;

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cx(
        "group relative rounded-xl border border-line bg-surface p-2 transition-shadow",
        isDragging ? "z-20 border-brand/40 shadow-xl" : "hover:shadow-[var(--shadow-card)]",
      )}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        className="absolute left-2.5 top-2.5 z-10 cursor-grab touch-none rounded-md bg-ink/55 p-1 text-white/90 opacity-0 backdrop-blur transition-opacity hover:bg-ink/75 group-hover:opacity-100 active:cursor-grabbing"
        aria-label={t("board.dragHint")}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      <div className="relative aspect-[3/4] overflow-hidden rounded-lg bg-canvas">
        <img
          src={thumbUrl(fileId, page.index + 1, 320)}
          alt=""
          loading="lazy"
          draggable={false}
          className="h-full w-full object-contain transition-transform duration-200"
          style={{ transform: `rotate(${rotation}deg) scale(${fitScale})` }}
        />
        <span className="absolute bottom-1.5 left-1.5 rounded bg-ink/70 px-1.5 py-0.5 text-[0.62rem] font-semibold text-white tabular-nums">
          {position + 1}
        </span>
        {page.rotate !== 0 ? (
          <span className="absolute bottom-1.5 right-1.5 rounded bg-brand/90 px-1.5 py-0.5 text-[0.6rem] font-semibold text-white">
            {rotation}°
          </span>
        ) : null}
      </div>
      <div className="mt-2 flex items-center justify-between gap-1">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-ink"
            onClick={() => onRotate(page.key, -90)}
            title={t("board.rotateLeft")}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-ink"
            onClick={() => onRotate(page.key, 90)}
            title={t("board.rotateRight")}
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className="rounded-md p-1.5 text-muted hover:bg-canvas hover:text-ink"
            onClick={() => onDuplicate(page.key)}
            title={t("board.duplicate")}
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
        </div>
        <span className="text-[0.65rem] text-muted-light tabular-nums">
          p.{page.index + 1}
        </span>
        <button
          type="button"
          className="rounded-md p-1.5 text-muted transition-colors hover:bg-brand-soft hover:text-brand disabled:opacity-30"
          onClick={() => onDelete(page.key)}
          disabled={total <= 1}
          title={t("board.remove")}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function PageBoard({ tool }: { tool: ToolDef }) {
  const { t, pick, locale } = useI18n();
  const [file, setFile] = useState<ApiFile | null>(null);
  const [pages, setPages] = useState<BoardPage[]>([]);
  const [loading, setLoading] = useState(false);
  const job = useJob();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleUpload = async (incoming: File[]) => {
    const [first] = incoming;
    if (!first) return;
    setLoading(true);
    try {
      const [uploaded] = await uploadFiles([first]);
      if (!uploaded) return;
      const { pages: loaded } = await getPages(uploaded.id);
      setFile(uploaded);
      setPages(
        loaded.map((page, index) => ({
          key: `${page.index}-${index}-${Math.random().toString(36).slice(2, 6)}`,
          index: page.index,
          rotate: 0,
          width: page.width,
          height: page.height,
        })),
      );
      job.reset();
    } catch (issue) {
      toast.error(issue instanceof Error ? issue.message : t("error.upload"));
    } finally {
      setLoading(false);
    }
  };

  const rotate = (key: string, delta: number) =>
    setPages((current) =>
      current.map((page) => (page.key === key ? { ...page, rotate: (page.rotate + delta + 360) % 360 } : page)),
    );

  const duplicate = (key: string) =>
    setPages((current) => {
      const index = current.findIndex((page) => page.key === key);
      if (index < 0) return current;
      const copy = { ...current[index], key: `${current[index].key}-copy-${Math.random().toString(36).slice(2, 6)}` };
      const next = [...current];
      next.splice(index + 1, 0, copy);
      return next;
    });

  const remove = (key: string) => setPages((current) => current.filter((page) => page.key !== key));

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = pages.findIndex((page) => page.key === active.id);
    const newIndex = pages.findIndex((page) => page.key === over.id);
    if (oldIndex >= 0 && newIndex >= 0) setPages(arrayMove(pages, oldIndex, newIndex));
  };

  const summary = useMemo(() => {
    if (!file) return "";
    return `${formatNumber(pages.length, locale)} ${pages.length > 1 ? t("common.files") : t("common.file")}`;
  }, [file, pages.length, locale, t]);

  if (job.phase === "running") {
    return <ProgressCard job={job.job} title={t("tool.running")} subtitle={pick(tool.title)} />;
  }
  if (job.phase === "done" && job.job) {
    return (
      <ResultCard
        job={job.job}
        onReset={() => {
          job.reset();
          if (file) void deleteFile(file.id);
          setFile(null);
          setPages([]);
        }}
      />
    );
  }
  if (job.phase === "error") {
    return <ErrorCard message={job.error ?? t("error.generic")} onRetry={() => void run()} onReset={() => job.reset()} />;
  }

  async function run() {
    if (!file || pages.length === 0) return;
    await job.start(tool.id, {
      files: [file.id],
      options: { pages: pages.map((page) => ({ index: page.index, rotate: page.rotate })) },
    });
  }

  if (!file) {
    return (
      <div className="space-y-4">
        {loading ? (
          <div className="surface flex items-center justify-center gap-3 px-6 py-24 text-sm text-muted">
            <Spinner className="h-4 w-4" /> {t("common.loading")}
          </div>
        ) : (
          <Dropzone accept={tool.accept} multiple={false} acceptLabel={pick(tool.acceptLabel)} onFiles={(files) => void handleUpload(files)} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="surface flex flex-wrap items-center gap-3 px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[1.02rem] font-semibold tracking-tight">{t("board.title")}</h2>
          <p className="mt-0.5 text-[0.78rem] text-muted">
            {summary} · {t("board.subtitle")}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            className="btn btn-ghost h-9 px-2.5 text-[0.78rem]"
            onClick={() => setPages((current) => current.map((page) => ({ ...page, rotate: 0 })))}
          >
            <RotateCcw className="h-3.5 w-3.5" /> {t("board.reset")}
          </button>
          <button
            type="button"
            className="btn btn-ghost h-9 px-2.5 text-[0.78rem]"
            onClick={() => setPages((current) => current.map((page) => ({ ...page, rotate: (page.rotate + 90) % 360 })))}
          >
            <RotateCw className="h-3.5 w-3.5" /> {t("board.rotateAll")}
          </button>
        </div>
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={pages.map((page) => page.key)} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {pages.map((page, index) => (
              <SortablePage
                key={page.key}
                page={page}
                fileId={file.id}
                position={index}
                total={pages.length}
                onRotate={rotate}
                onDuplicate={duplicate}
                onDelete={remove}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <div className="sticky bottom-4 z-20">
        <div className="surface flex flex-wrap items-center gap-3 bg-surface/95 px-4 py-3 shadow-[var(--shadow-lift)] backdrop-blur">
          <span className="inline-flex items-center gap-2 text-[0.8rem] text-muted">
            <Wand2 className="h-4 w-4 text-brand" />
            {t("common.selected", { count: pages.length })}
          </span>
          <button
            type="button"
            className="btn btn-ghost ml-auto"
            onClick={() => {
              void deleteFile(file.id);
              setFile(null);
              setPages([]);
            }}
          >
            {t("common.reset")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void run()}
            disabled={pages.length === 0}
          >
            {pick(tool.title)}
          </button>
        </div>
      </div>
    </div>
  );
}
