import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { cx } from "@/lib/utils";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("animate-spin", className)} />;
}

export function BackLink({ label }: { label: string }) {
  return (
    <Link
      to="/"
      className="inline-flex items-center gap-1.5 rounded-lg py-1 text-[0.82rem] font-medium text-muted transition-colors hover:text-ink"
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      {label}
    </Link>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors duration-200",
        checked ? "bg-brand" : "bg-line-strong",
        disabled && "opacity-50",
      )}
    >
      <span
        className={cx(
          "inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-sm transition-transform duration-200",
          checked ? "translate-x-[18px]" : "translate-x-[2px]",
        )}
      />
    </button>
  );
}

export function Field({
  label,
  hint,
  children,
  htmlFor,
  action,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
  action?: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="field-label">
          {label}
        </label>
        {action}
      </div>
      {children}
      {hint ? <p className="text-[0.75rem] leading-snug text-muted">{hint}</p> : null}
    </div>
  );
}

export function SectionCard({
  title,
  description,
  children,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("surface p-5 sm:p-6", className)}>
      {title ? <h2 className="text-[1.05rem] font-semibold tracking-tight text-ink">{title}</h2> : null}
      {description ? <p className="mt-1 text-sm leading-relaxed text-muted">{description}</p> : null}
      <div className={cx(title ? "mt-4" : "")}>{children}</div>
    </div>
  );
}

export function EmptyHint({ icon, title, text }: { icon: ReactNode; title: string; text?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-canvas/40 px-6 py-10 text-center">
      <span className="text-muted-light">{icon}</span>
      <p className="text-sm font-semibold text-ink">{title}</p>
      {text ? <p className="max-w-sm text-xs leading-relaxed text-muted">{text}</p> : null}
    </div>
  );
}
