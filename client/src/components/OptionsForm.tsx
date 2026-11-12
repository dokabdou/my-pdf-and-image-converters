import { useRef, useState } from "react";
import { Check, Eye, EyeOff, ImageUp, Loader2, Upload, X } from "lucide-react";
import type { OptionDef, OptionValues, ToolDef } from "@shared/catalog";
import { useI18n } from "@/i18n";
import { uploadFiles, thumbUrl } from "@/lib/api";
import { cx } from "@/lib/utils";
import { Field, Switch } from "./ui";

export interface ExtraFile {
  id: string;
  name: string;
}

function visible(option: OptionDef, values: OptionValues): boolean {
  if (!option.visibleIf) return true;
  return option.visibleIf.in.map(String).includes(String(values[option.visibleIf.id] ?? ""));
}

function placeholderOf(value: string | { fr: string; en: string } | undefined, pick: (text: { fr: string; en: string }) => string): string {
  if (!value) return "";
  return typeof value === "string" ? value : pick(value);
}

export function OptionsForm({
  tool,
  values,
  setValue,
  extras,
  setExtra,
}: {
  tool: ToolDef;
  values: OptionValues;
  setValue: (id: string, value: string | number | boolean) => void;
  extras: Record<string, ExtraFile>;
  setExtra: (id: string, value: ExtraFile | null) => void;
}) {
  const { t, pick, locale } = useI18n();
  const options = (tool.options ?? []).filter((option) => visible(option, values));
  if (options.length === 0) {
    return <p className="text-sm text-muted">{t("tool.options")} : {t("common.none").toLowerCase()}</p>;
  }

  return (
    <div className="space-y-5">
      {options.map((option) => {
        const value = values[option.id];
        const label = pick(option.label);
        const hint = option.hint ? pick(option.hint) : undefined;
        const id = `${tool.id}-${option.id}`;

        switch (option.kind) {
          case "select":
            return (
              <Field key={option.id} label={label} hint={hint} htmlFor={id}>
                <div className="relative">
                  <select
                    id={id}
                    className="input appearance-none pr-8"
                    value={String(value)}
                    onChange={(event) => setValue(option.id, event.target.value)}
                  >
                    {option.choices.map((choice) => (
                      <option key={choice.value} value={choice.value}>
                        {pick(choice.label)}
                      </option>
                    ))}
                  </select>
                  <svg
                    className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    aria-hidden
                  >
                    <path d="M5.5 7.5L10 12l4.5-4.5H5.5Z" />
                  </svg>
                </div>
              </Field>
            );

          case "cards":
            return (
              <Field key={option.id} label={label} hint={hint}>
                <div className={cx("grid gap-2", option.columns === 2 ? "grid-cols-2" : "grid-cols-1")}>
                  {option.choices.map((choice) => {
                    const active = String(value) === choice.value;
                    return (
                      <button
                        key={choice.value}
                        type="button"
                        onClick={() => setValue(option.id, choice.value)}
                        className={cx(
                          "relative rounded-xl border px-3 py-2.5 text-left transition-all",
                          active
                            ? "border-brand bg-brand-soft/60 shadow-[0_0_0_1px_rgba(224,52,43,.25)]"
                            : "border-line bg-surface hover:border-line-strong",
                        )}
                        aria-pressed={active}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className={cx("text-[0.83rem] font-semibold", active ? "text-brand-dark" : "text-ink")}>
                            {pick(choice.label)}
                          </span>
                          {active ? <Check className="h-3.5 w-3.5 shrink-0 text-brand" /> : null}
                        </span>
                        {choice.desc ? (
                          <span className="mt-0.5 block text-[0.72rem] leading-snug text-muted">{pick(choice.desc)}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </Field>
            );

          case "toggle":
            return (
              <div key={option.id} className="flex items-start justify-between gap-4">
                <div>
                  <p className="field-label">{label}</p>
                  {hint ? <p className="mt-0.5 text-[0.75rem] leading-snug text-muted">{hint}</p> : null}
                </div>
                <Switch checked={Boolean(value)} onChange={(next) => setValue(option.id, next)} label={label} />
              </div>
            );

          case "range":
            return (
              <Field
                key={option.id}
                label={label}
                hint={hint}
                htmlFor={id}
                action={
                  <span className="rounded-md bg-canvas px-1.5 py-0.5 text-[0.72rem] font-semibold tabular-nums text-ink-soft">
                    {value}
                    {option.unit ? ` ${option.unit}` : ""}
                  </span>
                }
              >
                <input
                  id={id}
                  type="range"
                  min={option.min}
                  max={option.max}
                  step={option.step ?? 1}
                  value={Number(value)}
                  onChange={(event) => setValue(option.id, Number(event.target.value))}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-line-strong accent-brand"
                  style={{ accentColor: "#e0342b" }}
                />
              </Field>
            );

          case "number":
            return (
              <Field key={option.id} label={label} hint={hint} htmlFor={id}>
                <div className="relative">
                  <input
                    id={id}
                    type="number"
                    className="input pr-10 tabular-nums"
                    min={option.min}
                    max={option.max}
                    step={option.step ?? 1}
                    value={Number(value)}
                    onChange={(event) => setValue(option.id, event.target.value === "" ? 0 : Number(event.target.value))}
                  />
                  {option.unit ? (
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[0.75rem] text-muted">
                      {option.unit}
                    </span>
                  ) : null}
                </div>
              </Field>
            );

          case "text":
            return (
              <Field key={option.id} label={label} hint={hint} htmlFor={id}>
                {option.multiline ? (
                  <textarea
                    id={id}
                    className="input min-h-[92px] font-mono text-[0.8rem]"
                    value={String(value ?? "")}
                    placeholder={placeholderOf(option.placeholder, pick)}
                    maxLength={option.maxLength}
                    onChange={(event) => setValue(option.id, event.target.value)}
                  />
                ) : (
                  <input
                    id={id}
                    type="text"
                    className="input"
                    value={String(value ?? "")}
                    placeholder={placeholderOf(option.placeholder, pick)}
                    maxLength={option.maxLength}
                    onChange={(event) => setValue(option.id, event.target.value)}
                  />
                )}
              </Field>
            );

          case "password":
            return <PasswordField key={option.id} option={option} value={String(value ?? "")} setValue={setValue} hint={hint} placeholder={placeholderOf(option.placeholder, pick)} />;

          case "color":
            return (
              <Field key={option.id} label={label} hint={hint} htmlFor={id}>
                <div className="flex items-center gap-2">
                  <span className="relative inline-flex h-9 w-10 shrink-0 overflow-hidden rounded-lg border border-line-strong">
                    <input
                      id={id}
                      type="color"
                      value={String(value)}
                      onChange={(event) => setValue(option.id, event.target.value)}
                      className="h-full w-full cursor-pointer border-0 bg-transparent p-0"
                    />
                  </span>
                  <input
                    type="text"
                    className="input font-mono text-[0.8rem] uppercase"
                    value={String(value)}
                    onChange={(event) => setValue(option.id, event.target.value)}
                    maxLength={7}
                  />
                </div>
              </Field>
            );

          case "pages":
            return (
              <Field
                key={option.id}
                label={label}
                hint={hint ?? (locale === "fr" ? "Exemple : 1-3, 5, 8-10. Vide = toutes les pages." : "Example: 1-3, 5, 8-10. Empty = all pages.")}
                htmlFor={id}
              >
                <input
                  id={id}
                  type="text"
                  className="input font-mono text-[0.84rem]"
                  value={String(value ?? "")}
                  placeholder={placeholderOf(option.placeholder, pick)}
                  onChange={(event) => setValue(option.id, event.target.value)}
                />
              </Field>
            );

          case "file": {
            const extra = extras[option.id];
            return (
              <Field key={option.id} label={label} hint={hint}>
                <ExtraUploader option={option} extra={extra} setExtra={setExtra} />
              </Field>
            );
          }

          default:
            return null;
        }
      })}
    </div>
  );
}

function PasswordField({
  option,
  value,
  setValue,
  hint,
  placeholder,
}: {
  option: Extract<OptionDef, { kind: "password" }>;
  value: string;
  setValue: (id: string, value: string) => void;
  hint?: string;
  placeholder: string;
}) {
  const { pick } = useI18n();
  const [shown, setShown] = useState(false);
  return (
    <Field label={pick(option.label)} hint={hint} htmlFor={`${option.id}-password`}>
      <div className="relative">
        <input
          id={`${option.id}-password`}
          type={shown ? "text" : "password"}
          className="input pr-10"
          value={value}
          placeholder={placeholder}
          autoComplete="new-password"
          onChange={(event) => setValue(option.id, event.target.value)}
        />
        <button
          type="button"
          onClick={() => setShown((current) => !current)}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted hover:bg-canvas hover:text-ink"
          aria-label={shown ? "Hide" : "Show"}
        >
          {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </Field>
  );
}

function ExtraUploader({
  option,
  extra,
  setExtra,
}: {
  option: Extract<OptionDef, { kind: "file" }>;
  extra?: ExtraFile;
  setExtra: (id: string, value: ExtraFile | null) => void;
}) {
  const { t, pick } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const [uploaded] = await uploadFiles([file]);
      if (uploaded) setExtra(option.id, { id: uploaded.id, name: uploaded.name });
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : t("error.upload"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept={option.accept}
        onChange={(event) => {
          void handlePick(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      {extra ? (
        <div className="flex items-center gap-3 rounded-xl border border-line bg-canvas/60 p-2">
          <img src={thumbUrl(extra.id, 1, 120)} alt="" className="h-12 w-12 rounded-lg border border-line object-contain" />
          <span className="min-w-0 flex-1 truncate text-[0.82rem] font-medium text-ink">{extra.name}</span>
          <button
            type="button"
            onClick={() => setExtra(option.id, null)}
            className="rounded-md p-1.5 text-muted hover:bg-brand-soft hover:text-brand"
            aria-label={t("upload.remove")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-canvas/40 px-3 py-3 text-[0.82rem] font-medium text-muted transition-colors hover:border-brand/40 hover:text-brand disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageUp className="h-4 w-4" />}
          {busy ? t("common.loading") : pick(option.label)}
          {!busy ? <Upload className="ml-1 h-3 w-3 opacity-40" /> : null}
        </button>
      )}
      {error ? <p className="mt-1 text-[0.72rem] text-brand">{error}</p> : null}
    </div>
  );
}
