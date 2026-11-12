import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Check, ChevronDown, Menu, ShieldCheck, X } from "lucide-react";
import { CATEGORY_META, TOOLS, type ToolCategory } from "@shared/catalog";
import { useI18n } from "@/i18n";
import { getCapabilities } from "@/lib/api";
import { LogoLink } from "./Logo";
import { cx } from "@/lib/utils";

const NAV: Array<{ key: string; category?: ToolCategory; to: string }> = [
  { key: "nav.tools", to: "/#tools" },
  { key: "nav.organize", category: "organize", to: "/?category=organize#tools" },
  { key: "nav.convert", category: "convert", to: "/?category=convert#tools" },
  { key: "nav.images", category: "image", to: "/?category=image#tools" },
  { key: "nav.security", category: "security", to: "/?category=security#tools" },
];

function LanguageSwitch() {
  const { locale, setLocale } = useI18n();
  return (
    <div className="flex items-center rounded-full border border-line bg-surface p-0.5 text-xs font-semibold">
      {(["fr", "en"] as const).map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setLocale(code)}
          className={cx(
            "rounded-full px-2.5 py-1 uppercase tracking-wide transition-colors",
            locale === code ? "bg-ink text-white" : "text-muted hover:text-ink",
          )}
          aria-pressed={locale === code}
        >
          {code}
        </button>
      ))}
    </div>
  );
}

function LocalBadge() {
  const { t } = useI18n();
  return (
    <span
      className="hidden items-center gap-1.5 rounded-full border border-mint/25 bg-mint-soft px-2.5 py-1 text-[0.7rem] font-semibold text-mint sm:inline-flex"
      title={t("nav.localHint")}
    >
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-mint opacity-60" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-mint" />
      </span>
      {t("nav.local")}
    </span>
  );
}

export function Header() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.search]);

  const currentCategory = new URLSearchParams(location.search).get("category");

  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-canvas/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-5 px-4 sm:px-6">
        <LogoLink />
        <nav className="hidden items-center gap-1 lg:flex">
          {NAV.map((item) => {
            const active = item.category
              ? location.pathname === "/" && currentCategory === item.category
              : location.pathname === "/" && location.hash === "#tools" && !currentCategory;
            return (
              <Link
                key={item.key}
                to={item.to}
                className={cx(
                  "rounded-lg px-3 py-2 text-[0.875rem] font-medium transition-colors",
                  active ? "bg-ink/[0.055] text-ink" : "text-muted hover:bg-ink/[0.04] hover:text-ink",
                )}
              >
                {t(item.key as never)}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2.5">
          <LocalBadge />
          <LanguageSwitch />
          <button
            type="button"
            className="btn btn-ghost h-9 w-9 p-0 lg:hidden"
            onClick={() => setOpen((value) => !value)}
            aria-label="Menu"
            aria-expanded={open}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>
      {open ? (
        <div className="animate-fade border-t border-line bg-surface px-4 pb-4 pt-2 lg:hidden">
          {NAV.map((item) => (
            <Link
              key={item.key}
              to={item.to}
              className="block rounded-lg px-3 py-2.5 text-sm font-medium text-ink-soft hover:bg-canvas"
            >
              {t(item.key as never)}
            </Link>
          ))}
        </div>
      ) : null}
    </header>
  );
}

export function Footer() {
  const { t, pick } = useI18n();
  const [showCaps, setShowCaps] = useState(false);

  return (
    <footer className="mt-24 border-t border-line bg-surface/70">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <LogoLink />
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted">{t("footer.tagline")}</p>
          <button
            type="button"
            onClick={() => setShowCaps((value) => !value)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium text-muted transition-colors hover:text-ink"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {t("caps.title")}
            <ChevronDown className={cx("h-3.5 w-3.5 transition-transform", showCaps && "rotate-180")} />
          </button>
          {showCaps ? <CapabilityList /> : null}
        </div>
        {(
          [
            ["organize", "footer.organize"],
            ["convert", "footer.convert"],
            ["image", "footer.images"],
          ] as const
        ).map(([category, label]) => (
          <div key={category}>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-light">{t(label)}</p>
            <ul className="mt-3 space-y-2">
              {TOOLS.filter((tool) => tool.category === category)
                .slice(0, 6)
                .map((tool) => (
                  <li key={tool.id}>
                    <Link to={`/tool/${tool.id}`} className="text-sm text-muted transition-colors hover:text-brand">
                      {pick(tool.title)}
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-2 px-4 py-5 text-xs text-muted-light sm:flex-row sm:items-center sm:px-6">
          <span>{t("footer.note", { version: "1.0" })}</span>
          <span className="inline-flex items-center gap-1.5">
            <Check className="h-3.5 w-3.5 text-mint" /> Poppler · ImageMagick · Chromium · Pillow
          </span>
        </div>
      </div>
    </footer>
  );
}

function CapabilityList() {
  const { t } = useI18n();
  const [caps, setCaps] = useState<Array<{ key: string; label: string; ok: boolean }> | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    getCapabilities()
      .then((value) =>
        setCaps([
          { key: "poppler", label: t("caps.poppler"), ok: value.poppler.available },
          { key: "sharp", label: t("caps.sharp"), ok: value.sharp.available },
          { key: "magick", label: t("caps.magick"), ok: value.magick.available },
          { key: "chrome", label: t("caps.chrome"), ok: value.chrome.available },
          { key: "tesseract", label: t("caps.tesseract"), ok: value.tesseract.available },
        ]),
      )
      .catch(() => setCaps([]));
  }, [t]);

  return (
    <div className="mt-3 space-y-1.5 rounded-xl border border-line bg-canvas/60 p-3">
      {caps === null ? (
        <p className="text-xs text-muted">{t("common.loading")}</p>
      ) : caps.length === 0 ? (
        <p className="text-xs text-muted">{t("error.network")}</p>
      ) : (
        caps.map((capability) => (
          <div key={capability.key} className="flex items-center justify-between gap-3 text-xs">
            <span className="text-muted">{capability.label}</span>
            <span className={cx("font-semibold", capability.ok ? "text-mint" : "text-brand")}>
              {capability.ok ? t("caps.ok") : t("caps.missing")}
            </span>
          </div>
        ))
      )}
    </div>
  );
}

export function CategoryPills({
  value,
  onChange,
  counts,
}: {
  value: ToolCategory | "all";
  onChange: (category: ToolCategory | "all") => void;
  counts?: Record<string, number>;
}) {
  const { t, pick } = useI18n();
  const categories: Array<ToolCategory | "all"> = ["all", "organize", "optimize", "convert", "edit", "security", "image"];
  return (
    <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 py-1">
      {categories.map((category) => {
        const label = category === "all" ? t("common.all") : pick(CATEGORY_META[category].label);
        return (
          <button
            key={category}
            type="button"
            className="pill shrink-0"
            data-active={value === category}
            onClick={() => onChange(category)}
          >
            {label}
            {counts?.[category] ? (
              <span className={cx("text-[0.7rem] font-semibold", value === category ? "text-white/60" : "text-muted-light")}>
                {counts[category]}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
