import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Circle,
  ImagePlus,
  Minus,
  MousePointer2,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  Highlighter,
  Eraser,
} from "lucide-react";
import { toast } from "sonner";
import type { ToolDef } from "@shared/catalog";
import { useI18n } from "@/i18n";
import { deleteFile, getPages, thumbUrl, uploadFiles, type ApiFile } from "@/lib/api";
import { useJob } from "@/lib/useJob";
import { cx } from "@/lib/utils";
import { Dropzone } from "@/components/Dropzone";
import { ErrorCard, ProgressCard, ResultCard } from "@/components/JobViews";
import { Spinner } from "@/components/ui";

type OpType = "text" | "image" | "rect" | "highlight" | "whiteout" | "line" | "ellipse";

interface EditorOp {
  id: string;
  type: OpType;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  size?: number;
  color?: string;
  font?: "helvetica" | "times" | "courier";
  bold?: boolean;
  src?: string;
  x2?: number;
  y2?: number;
  thickness?: number;
}

interface HistoryState {
  ops: EditorOp[];
  past: EditorOp[][];
  future: EditorOp[][];
}

type HistoryAction =
  | { type: "add"; op: EditorOp }
  | { type: "update"; id: string; patch: Partial<EditorOp>; history?: boolean }
  | { type: "remove"; id: string }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "clear" }
  | { type: "reset" };

function reducer(state: HistoryState, action: HistoryAction): HistoryState {
  const snapshot = (next: EditorOp[]): HistoryState => ({
    ops: next,
    past: [...state.past.slice(-49), state.ops],
    future: [],
  });
  switch (action.type) {
    case "add":
      return snapshot([...state.ops, action.op]);
    case "update": {
      const next = state.ops.map((op) => (op.id === action.id ? { ...op, ...action.patch } : op));
      if (action.history === false) return { ...state, ops: next };
      return snapshot(next);
    }
    case "remove":
      return snapshot(state.ops.filter((op) => op.id !== action.id));
    case "undo": {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return { ops: previous, past: state.past.slice(0, -1), future: [state.ops, ...state.future].slice(0, 50) };
    }
    case "redo": {
      const next = state.future[0];
      if (!next) return state;
      return { ops: next, past: [...state.past, state.ops].slice(-50), future: state.future.slice(1) };
    }
    case "clear":
      return state.ops.length === 0 ? state : snapshot([]);
    case "reset":
      return { ops: [], past: [], future: [] };
    default:
      return state;
  }
}

const TOOLS: Array<{ id: "select" | OpType; icon: typeof MousePointer2; labelKey: string }> = [
  { id: "select", icon: MousePointer2, labelKey: "editor.select" },
  { id: "text", icon: Type, labelKey: "editor.text" },
  { id: "image", icon: ImagePlus, labelKey: "editor.image" },
  { id: "rect", icon: Square, labelKey: "editor.rectangle" },
  { id: "highlight", icon: Highlighter, labelKey: "editor.highlight" },
  { id: "whiteout", icon: Eraser, labelKey: "editor.whiteout" },
  { id: "line", icon: Minus, labelKey: "editor.line" },
  { id: "ellipse", icon: Circle, labelKey: "editor.ellipse" },
];

interface Point {
  x: number;
  y: number;
}

function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function EditorPage({ tool }: { tool: ToolDef }) {
  const { t, pick, locale } = useI18n();
  const redactMode = tool.id === "redact";
  const [file, setFile] = useState<ApiFile | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageSize, setPageSize] = useState({ width: 595, height: 842 });
  const [page, setPage] = useState(0);
  const [activeTool, setActiveTool] = useState<"select" | OpType>("select");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ start: Point; end: Point } | null>(null);
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [redactColor, setRedactColor] = useState("#101014");
  const [redactDpi, setRedactDpi] = useState(200);
  const [state, dispatch] = useReducer(reducer, { ops: [], past: [], future: [] });
  const overlayRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(720);
  const dragRef = useRef<{ id: string; start: Point; origin: EditorOp } | null>(null);
  const job = useJob();
  const imageInputRef = useRef<HTMLInputElement>(null);

  const ops = useMemo(() => state.ops.filter((op) => op.page === page), [state.ops, page]);
  const selected = state.ops.find((op) => op.id === selectedId) ?? null;
  const displayScale = containerWidth / pageSize.width;

  useEffect(() => {
    const element = overlayRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) setContainerWidth(width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [file, page]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /INPUT|TEXTAREA|SELECT/.test(target.tagName)) return;
      if ((event.key === "Delete" || event.key === "Backspace") && selectedId) {
        event.preventDefault();
        dispatch({ type: "remove", id: selectedId });
        setSelectedId(null);
      }
      if (event.key === "Escape") setSelectedId(null);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        dispatch({ type: event.shiftKey ? "redo" : "undo" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId]);

  const upload = async (incoming: File[]) => {
    const [first] = incoming;
    if (!first) return;
    setBusy(true);
    try {
      const [uploaded] = await uploadFiles([first]);
      if (!uploaded) return;
      const loaded = await getPages(uploaded.id);
      setFile(uploaded);
      setPageCount(loaded.count);
      const firstPage = loaded.pages[0];
      if (firstPage) setPageSize({ width: firstPage.width, height: firstPage.height });
      setPage(0);
      dispatch({ type: "reset" });
      setSelectedId(null);
      job.reset();
    } catch (issue) {
      toast.error(issue instanceof Error ? issue.message : t("error.upload"));
    } finally {
      setBusy(false);
    }
  };

  const changePage = async (next: number) => {
    if (!file) return;
    const clamped = Math.max(0, Math.min(pageCount - 1, next));
    setPage(clamped);
    setSelectedId(null);
    const loaded = await getPages(file.id).catch(() => null);
    const info = loaded?.pages[clamped];
    if (info) setPageSize({ width: info.width, height: info.height });
  };

  const pointFromEvent = (event: React.PointerEvent): Point => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    };
  };

  const onOverlayPointerDown = (event: React.PointerEvent) => {
    if (activeTool === "select") {
      setSelectedId(null);
      return;
    }
    const point = pointFromEvent(event);
    if (activeTool === "text") {
      const op: EditorOp = {
        id: uid(),
        type: "text",
        page,
        x: point.x,
        y: point.y,
        width: 0.34,
        height: 0.06,
        text: "Texte",
        size: 18,
        color: "#14121c",
        font: "helvetica",
      };
      dispatch({ type: "add", op });
      setSelectedId(op.id);
      setActiveTool("select");
      return;
    }
    if (activeTool === "image") {
      if (!pendingImage) {
        imageInputRef.current?.click();
        return;
      }
      const image = new Image();
      image.onload = () => {
        const width = 0.3;
        const height = (image.height / image.width) * width * (pageSize.width / pageSize.height);
        const op: EditorOp = {
          id: uid(),
          type: "image",
          page,
          x: point.x,
          y: point.y,
          width,
          height,
          src: pendingImage,
        };
        dispatch({ type: "add", op });
        setSelectedId(op.id);
        setPendingImage(null);
        setActiveTool("select");
      };
      image.src = pendingImage;
      return;
    }
    setDraft({ start: point, end: point });
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
  };

  const onOverlayPointerMove = (event: React.PointerEvent) => {
    if (dragRef.current) {
      const point = pointFromEvent(event);
      const { id, start, origin } = dragRef.current;
      const dx = point.x - start.x;
      const dy = point.y - start.y;
      if (origin.type === "line") {
        dispatch({
          type: "update",
          id,
          history: false,
          patch: {
            x: Math.max(0, Math.min(1, (origin.x ?? 0) + dx)),
            y: Math.max(0, Math.min(1, (origin.y ?? 0) + dy)),
            x2: Math.max(0, Math.min(1, (origin.x2 ?? 0) + dx)),
            y2: Math.max(0, Math.min(1, (origin.y2 ?? 0) + dy)),
          },
        });
      } else {
        dispatch({
          type: "update",
          id,
          history: false,
          patch: {
            x: Math.max(0, Math.min(1 - origin.width, origin.x + dx)),
            y: Math.max(0, Math.min(1 - origin.height, origin.y + dy)),
          },
        });
      }
      return;
    }
    if (draft) setDraft({ ...draft, end: pointFromEvent(event) });
  };

  const onOverlayPointerUp = () => {
    if (dragRef.current) {
      dragRef.current = null;
      return;
    }
    if (!draft) return;
    const { start, end } = draft;
    setDraft(null);
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const width = Math.abs(end.x - start.x);
    const height = Math.abs(end.y - start.y);
    if (width < 0.004 || height < 0.004) return;
    if (activeTool === "line") {
      const op: EditorOp = {
        id: uid(),
        type: "line",
        page,
        x: start.x,
        y: start.y,
        x2: end.x,
        y2: end.y,
        width: 0,
        height: 0,
        color: redactMode ? redactColor : "#e0342b",
        thickness: 2,
      };
      dispatch({ type: "add", op });
      setSelectedId(op.id);
    } else {
      const type = activeTool as OpType;
      const op: EditorOp = {
        id: uid(),
        type,
        page,
        x,
        y,
        width,
        height,
        color:
          type === "highlight"
            ? "#ffe066"
            : type === "whiteout"
              ? "#ffffff"
              : redactMode
                ? redactColor
                : "#14121c",
        font: "helvetica",
        size: 18,
      };
      dispatch({ type: "add", op });
      setSelectedId(op.id);
    }
    setActiveTool("select");
  };

  const beginDrag = (event: React.PointerEvent, op: EditorOp) => {
    if (activeTool !== "select") return;
    event.stopPropagation();
    setSelectedId(op.id);
    const start = pointFromEvent(event);
    dragRef.current = { id: op.id, start, origin: { ...op } };
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
  };

  const submit = async () => {
    if (!file || state.ops.length === 0) return;
    const options: Record<string, unknown> = redactMode
      ? { ops: state.ops, color: redactColor, dpi: redactDpi }
      : { ops: state.ops };
    await job.start(tool.id, { files: [file.id], options });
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
          dispatch({ type: "clear" });
          setSelectedId(null);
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
      <Dropzone accept={tool.accept} multiple={false} acceptLabel={pick(tool.acceptLabel)} onFiles={(files) => void upload(files)} />
    );
  }

  const visibleTools = redactMode ? TOOLS.filter((item) => item.id === "select" || item.id === "rect" || item.id === "whiteout") : TOOLS;

  return (
    <div className="space-y-4">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        className="hidden"
        onChange={(event) => {
          const fileSelected = event.target.files?.[0];
          event.target.value = "";
          if (!fileSelected) return;
          const reader = new FileReader();
          reader.onload = () => {
            setPendingImage(String(reader.result));
            setActiveTool("image");
          };
          reader.readAsDataURL(fileSelected);
        }}
      />

      <div className="surface flex flex-wrap items-center gap-2 px-3 py-2.5">
        {visibleTools.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTool(item.id as "select" | OpType);
                if (item.id === "image") imageInputRef.current?.click();
              }}
              className={cx(
                "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[0.78rem] font-medium transition-colors",
                activeTool === item.id ? "bg-ink text-white" : "text-muted hover:bg-canvas hover:text-ink",
              )}
              title={t(item.labelKey as never)}
            >
              <Icon className="h-4 w-4" />
              <span className="hidden sm:inline">{t(item.labelKey as never)}</span>
            </button>
          );
        })}
        <span className="mx-1 h-5 w-px bg-line" />
        <button
          type="button"
          onClick={() => dispatch({ type: "undo" })}
          disabled={state.past.length === 0}
          className="rounded-md p-2 text-muted hover:bg-canvas hover:text-ink disabled:opacity-30"
          title={t("common.undo")}
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => dispatch({ type: "redo" })}
          disabled={state.future.length === 0}
          className="rounded-md p-2 text-muted hover:bg-canvas hover:text-ink disabled:opacity-30"
          title={t("common.redo")}
        >
          <Redo2 className="h-4 w-4" />
        </button>
        <span className="ml-auto flex items-center gap-1 text-[0.75rem] text-muted">
          <button
            type="button"
            className="rounded-md p-1.5 hover:bg-canvas disabled:opacity-30"
            onClick={() => void changePage(page - 1)}
            disabled={page === 0}
            title={t("common.previous")}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="tabular-nums">
            {t("common.pageOf", { page: page + 1, total: pageCount })}
          </span>
          <button
            type="button"
            className="rounded-md p-1.5 hover:bg-canvas disabled:opacity-30"
            onClick={() => void changePage(page + 1)}
            disabled={page >= pageCount - 1}
            title={t("common.next")}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </span>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="surface p-3">
          <div
            ref={overlayRef}
            className={cx(
              "relative mx-auto w-full max-w-[760px] select-none overflow-hidden rounded-lg border border-line bg-white shadow-sm",
              activeTool === "select" ? "cursor-default" : "cursor-crosshair",
            )}
            style={{
              aspectRatio: `${pageSize.width} / ${pageSize.height}`,
              maxWidth: `min(100%, calc(68vh * ${(pageSize.width / pageSize.height).toFixed(4)}))`,
              touchAction: "none",
            }}
            onPointerDown={onOverlayPointerDown}
            onPointerMove={onOverlayPointerMove}
            onPointerUp={onOverlayPointerUp}
          >
            <img src={thumbUrl(file.id, page + 1, 1400)} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-contain" draggable={false} />

            {ops
              .filter((op) => op.type === "rect" || op.type === "highlight" || op.type === "whiteout" || op.type === "ellipse")
              .map((op) => (
                <div
                  key={op.id}
                  onPointerDown={(event) => beginDrag(event, op)}
                  className={cx(
                    "absolute cursor-move",
                    selectedId === op.id && "outline outline-2 outline-offset-1 outline-brand",
                  )}
                  style={{
                    left: `${op.x * 100}%`,
                    top: `${op.y * 100}%`,
                    width: `${op.width * 100}%`,
                    height: `${op.height * 100}%`,
                    background: op.type === "highlight" ? "rgba(255,224,102,.45)" : op.color,
                    opacity: op.type === "highlight" ? 1 : 0.9,
                    borderRadius: op.type === "ellipse" ? "50%" : 2,
                  }}
                />
              ))}

            {ops
              .filter((op) => op.type === "text")
              .map((op) => (
                <div
                  key={op.id}
                  onPointerDown={(event) => beginDrag(event, op)}
                  className={cx(
                    "absolute cursor-move whitespace-pre-wrap break-words",
                    selectedId === op.id && "outline outline-2 outline-dashed outline-brand/70",
                  )}
                  style={{
                    left: `${op.x * 100}%`,
                    top: `${op.y * 100}%`,
                    width: `${op.width * 100}%`,
                    color: op.color,
                    fontSize: `${(op.size ?? 18) * displayScale}px`,
                    fontWeight: op.bold ? 700 : 400,
                    lineHeight: 1.25,
                  }}
                >
                  {op.text}
                </div>
              ))}

            {ops
              .filter((op) => op.type === "image" && op.src)
              .map((op) => (
                <img
                  key={op.id}
                  src={op.src}
                  alt=""
                  onPointerDown={(event) => beginDrag(event, op)}
                  className={cx("absolute cursor-move", selectedId === op.id && "outline outline-2 outline-brand")}
                  style={{
                    left: `${op.x * 100}%`,
                    top: `${op.y * 100}%`,
                    width: `${op.width * 100}%`,
                    height: `${op.height * 100}%`,
                    objectFit: "contain",
                  }}
                  draggable={false}
                />
              ))}

            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1000 1000" preserveAspectRatio="none">
              {ops
                .filter((op) => op.type === "line")
                .map((op) => (
                  <line
                    key={op.id}
                    x1={op.x * 1000}
                    y1={op.y * 1000}
                    x2={(op.x2 ?? 0) * 1000}
                    y2={(op.y2 ?? 0) * 1000}
                    stroke={selectedId === op.id ? "#e0342b" : op.color}
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              {draft && activeTool === "line" ? (
                <line
                  x1={draft.start.x * 1000}
                  y1={draft.start.y * 1000}
                  x2={draft.end.x * 1000}
                  y2={draft.end.y * 1000}
                  stroke="#e0342b"
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
              {draft && activeTool !== "line" ? (
                <rect
                  x={Math.min(draft.start.x, draft.end.x) * 1000}
                  y={Math.min(draft.start.y, draft.end.y) * 1000}
                  width={Math.abs(draft.end.x - draft.start.x) * 1000}
                  height={Math.abs(draft.end.y - draft.start.y) * 1000}
                  fill="rgba(224,52,43,.12)"
                  stroke="#e0342b"
                  strokeDasharray="4 3"
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
            </svg>
          </div>
          <p className="mt-3 text-center text-[0.75rem] text-muted">
            {activeTool === "select"
              ? t("editor.hintSelect")
              : activeTool === "text"
                ? t("editor.hintText")
                : activeTool === "image"
                  ? t("editor.hintImage")
                  : t("editor.hintRect")}
          </p>
        </div>

        <aside className="space-y-3">
          <div className="surface p-4">
            <h3 className="text-[0.85rem] font-semibold uppercase tracking-[0.08em] text-muted-light">
              {t("editor.layers")}
            </h3>
            {state.ops.length === 0 ? (
              <p className="mt-2 text-[0.8rem] text-muted">{t("editor.empty")}</p>
            ) : (
              <ul className="mt-2 max-h-56 space-y-1 overflow-auto">
                {state.ops.map((op) => (
                  <li key={op.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(op.id);
                        void changePage(op.page);
                      }}
                      className={cx(
                        "flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[0.78rem]",
                        selectedId === op.id ? "bg-brand-soft text-brand-dark" : "text-muted hover:bg-canvas",
                      )}
                    >
                      <span className="truncate">
                        {op.type === "text" ? op.text : op.type} · p.{op.page + 1}
                      </span>
                      <Trash2
                        className="h-3.5 w-3.5 shrink-0 opacity-60 hover:opacity-100"
                        onClick={(event) => {
                          event.stopPropagation();
                          dispatch({ type: "remove", id: op.id });
                          if (selectedId === op.id) setSelectedId(null);
                        }}
                      />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {selected ? (
            <div className="surface space-y-3 p-4">
              <h3 className="text-[0.85rem] font-semibold uppercase tracking-[0.08em] text-muted-light">
                {selected.type === "text" ? t("editor.textSettings") : selected.type}
              </h3>
              {selected.type === "text" ? (
                <>
                  <textarea
                    className="input min-h-[70px]"
                    value={selected.text ?? ""}
                    onChange={(event) => dispatch({ type: "update", id: selected.id, patch: { text: event.target.value } })}
                  />
                  <div className="flex items-center gap-2">
                    <span className="text-[0.75rem] text-muted">{t("editor.fontSize")}</span>
                    <input
                      type="number"
                      min={6}
                      max={120}
                      className="input w-20 py-1 text-[0.8rem]"
                      value={selected.size ?? 18}
                      onChange={(event) =>
                        dispatch({ type: "update", id: selected.id, patch: { size: Number(event.target.value) || 12 } })
                      }
                    />
                    <input
                      type="color"
                      className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent"
                      value={selected.color ?? "#14121c"}
                      onChange={(event) => dispatch({ type: "update", id: selected.id, patch: { color: event.target.value } })}
                    />
                    <button
                      type="button"
                      onClick={() => dispatch({ type: "update", id: selected.id, patch: { bold: !selected.bold } })}
                      className={cx(
                        "rounded-md border px-2 py-1 text-xs font-bold",
                        selected.bold ? "border-brand bg-brand-soft text-brand" : "border-line text-muted",
                      )}
                    >
                      B
                    </button>
                  </div>
                </>
              ) : selected.type === "image" ? (
                <label className="block text-[0.75rem] text-muted">
                  {t("sign.width")}
                  <input
                    type="range"
                    min={5}
                    max={90}
                    value={Math.round(selected.width * 100)}
                    onChange={(event) =>
                      dispatch({
                        type: "update",
                        id: selected.id,
                        history: false,
                        patch: { width: Number(event.target.value) / 100 },
                      })
                    }
                    className="mt-1 w-full accent-brand"
                  />
                </label>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent"
                    value={selected.color ?? "#14121c"}
                    onChange={(event) => dispatch({ type: "update", id: selected.id, patch: { color: event.target.value } })}
                  />
                  <button
                    type="button"
                    className="btn btn-danger-soft h-8 px-2 text-xs"
                    onClick={() => {
                      dispatch({ type: "remove", id: selected.id });
                      setSelectedId(null);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {t("common.delete")}
                  </button>
                </div>
              )}
              <button
                type="button"
                className="btn btn-ghost h-8 w-full justify-start px-2 text-xs"
                onClick={() => {
                  dispatch({ type: "remove", id: selected.id });
                  setSelectedId(null);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t("editor.delete")}
              </button>
            </div>
          ) : null}

          {redactMode ? (
            <div className="surface space-y-3 p-4">
              <h3 className="text-[0.85rem] font-semibold uppercase tracking-[0.08em] text-muted-light">
                {t("tool.options")}
              </h3>
              <label className="block text-[0.78rem] text-muted">
                {t("editor.color")}
                <select
                  className="input mt-1 py-1 text-[0.8rem]"
                  value={redactColor}
                  onChange={(event) => setRedactColor(event.target.value)}
                >
                  <option value="#101014">{locale === "fr" ? "Noir" : "Black"}</option>
                  <option value="#ffffff">{locale === "fr" ? "Blanc" : "White"}</option>
                </select>
              </label>
              <label className="block text-[0.78rem] text-muted">
                {locale === "fr" ? "Résolution" : "Resolution"} · {redactDpi} dpi
                <input
                  type="range"
                  min={100}
                  max={400}
                  step={10}
                  value={redactDpi}
                  onChange={(event) => setRedactDpi(Number(event.target.value))}
                  className="mt-1 w-full accent-brand"
                />
              </label>
            </div>
          ) : null}
        </aside>
      </div>

      <div className="sticky bottom-4 z-20">
        <div className="surface flex flex-wrap items-center gap-3 bg-surface/95 px-4 py-3 shadow-[var(--shadow-lift)] backdrop-blur">
          <span className="text-[0.8rem] text-muted">
            {state.ops.length} {locale === "fr" ? "élément(s)" : "element(s)"}
          </span>
          <button
            type="button"
            className="btn btn-ghost ml-auto"
            onClick={() => {
              dispatch({ type: "clear" });
              setSelectedId(null);
            }}
            disabled={state.ops.length === 0}
          >
            {t("common.reset")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void submit()}
            disabled={state.ops.length === 0}
          >
            {pick(tool.title)}
          </button>
        </div>
      </div>
    </div>
  );
}
