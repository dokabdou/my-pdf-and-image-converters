import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, X } from "lucide-react";
import type { ApiFile } from "@/lib/api";
import { thumbUrl } from "@/lib/api";
import { useI18n } from "@/i18n";
import { cx, formatBytes } from "@/lib/utils";
import { ToolIcon } from "./ToolIcon";

function FileThumb({ file }: { file: ApiFile }) {
  const isPdf = file.kind === "pdf";
  if (file.kind === "pdf" || file.kind === "image") {
    return (
      <div
        className={cx(
          "relative overflow-hidden rounded-md border border-line bg-canvas",
          isPdf ? "h-[58px] w-[44px]" : "h-[52px] w-[52px]",
        )}
      >
        <img
          src={thumbUrl(file.id, 1, isPdf ? 120 : 140)}
          alt=""
          loading="lazy"
          className={cx("h-full w-full", isPdf ? "object-cover object-top" : "object-cover")}
        />
        <span className="absolute bottom-0 left-0 right-0 bg-ink/70 py-[1px] text-center text-[0.5rem] font-bold uppercase tracking-wider text-white">
          {file.ext}
        </span>
      </div>
    );
  }
  return (
    <div className="flex h-[52px] w-[52px] flex-col items-center justify-center gap-0.5 rounded-md border border-line bg-canvas text-muted">
      <ToolIcon name={file.kind === "sheet" ? "file-spreadsheet" : file.kind === "slides" ? "presentation" : "file-text"} className="h-5 w-5" />
      <span className="text-[0.5rem] font-bold uppercase tracking-wider">{file.ext}</span>
    </div>
  );
}

function Row({
  file,
  onRemove,
  reorderable,
  index,
}: {
  file: ApiFile;
  onRemove: (id: string) => void;
  reorderable: boolean;
  index: number;
}) {
  const { t, locale } = useI18n();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: file.id,
    disabled: !reorderable,
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cx(
        "group flex items-center gap-3 rounded-xl border border-line bg-surface px-2.5 py-2",
        isDragging && "z-10 border-brand/40 shadow-lg",
      )}
    >
      {reorderable ? (
        <button
          type="button"
          className="cursor-grab touch-none rounded-md p-1 text-muted-light/70 transition-colors hover:bg-canvas hover:text-ink active:cursor-grabbing"
          aria-label={t("upload.reorder")}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" />
        </button>
      ) : (
        <span className="w-6 text-center text-[0.7rem] font-semibold text-muted-light">{index + 1}</span>
      )}
      <FileThumb file={file} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[0.86rem] font-medium text-ink" title={file.name}>
          {file.name}
        </p>
        <p className="mt-0.5 flex items-center gap-2 text-[0.72rem] text-muted">
          <span>{formatBytes(file.size, locale)}</span>
          {file.pages ? (
            <>
              <span className="h-2.5 w-px bg-line-strong" />
              <span>
                {file.pages === 1
                  ? t("tool.pagesCount", { count: file.pages })
                  : t("tool.pagesCountPlural", { count: file.pages })}
              </span>
            </>
          ) : null}
          {file.width && file.kind === "image" ? (
            <>
              <span className="h-2.5 w-px bg-line-strong" />
              <span>
                {file.width} × {file.height} px
              </span>
            </>
          ) : null}
        </p>
      </div>
      <button
        type="button"
        onClick={() => onRemove(file.id)}
        className="rounded-md p-1.5 text-muted-light opacity-0 transition-all hover:bg-brand-soft hover:text-brand group-hover:opacity-100 focus-visible:opacity-100"
        aria-label={t("upload.remove")}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

export function FileList({
  files,
  onRemove,
  onReorder,
  reorderable = false,
}: {
  files: ApiFile[];
  onRemove: (id: string) => void;
  onReorder?: (files: ApiFile[]) => void;
  reorderable?: boolean;
}) {
  const { t } = useI18n();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id || !onReorder) return;
    const oldIndex = files.findIndex((file) => file.id === active.id);
    const newIndex = files.findIndex((file) => file.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(arrayMove(files, oldIndex, newIndex));
  };

  return (
    <div className="space-y-2">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
        modifiers={[restrictToVerticalAxis]}
      >
        <SortableContext items={files.map((file) => file.id)} strategy={verticalListSortingStrategy}>
          {files.map((file, index) => (
            <Row key={file.id} file={file} onRemove={onRemove} reorderable={reorderable} index={index} />
          ))}
        </SortableContext>
      </DndContext>
      {reorderable && files.length > 1 ? (
        <p className="pl-1 text-[0.72rem] text-muted-light">{t("tool.dragReorder")}</p>
      ) : null}
    </div>
  );
}
