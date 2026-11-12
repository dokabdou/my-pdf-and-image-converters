import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowRight, Check, Lock, Search, Sparkles, X, Zap } from "lucide-react";
import { CATEGORY_META, TOOLS, type ToolCategory } from "@shared/catalog";
import { useI18n } from "@/i18n";
import { CategoryPills } from "@/components/Layout";
import { ToolCard } from "@/components/ToolCard";
import { useCapabilities } from "@/lib/capabilities";
import { formatNumber } from "@/lib/utils";

const FORMAT_COUNT = new Set(TOOLS.flatMap((tool) => tool.accept)).size;

export function HomePage() {
  const { t, pick } = useI18n();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const { caps } = useCapabilities();

  const categoryParam = params.get("category");
  const category: ToolCategory | "all" =
    categoryParam && categoryParam in CATEGORY_META ? (categoryParam as ToolCategory) : "all";
  const showAll = params.get("view") === "all";

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && /INPUT|TEXTAREA|SELECT/.test(target.tagName);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const setCategory = (next: ToolCategory | "all") => {
    const updated = new URLSearchParams(params);
    if (next === "all") updated.delete("category");
    else updated.set("category", next);
    updated.delete("view");
    setParams(updated, { replace: true });
  };

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return TOOLS.filter((tool) => {
      const inCategory = category === "all" || tool.category === category;
      if (!inCategory) return false;
      if (!needle) return true;
      const haystack = [
        tool.id,
        tool.title.fr,
        tool.title.en,
        tool.blurb.fr,
        tool.blurb.en,
        tool.accept.join(" "),
        ...(tool.keywords ?? []),
      ]
        .join(" ")
        .toLowerCase();
      return needle.split(/\s+/).every((word) => haystack.includes(word));
    });
  }, [category, query]);

  const counts = useMemo(() => {
    const result: Record<string, number> = { all: TOOLS.length };
    for (const tool of TOOLS) {
      result[tool.category] = (result[tool.category] ?? 0) + 1;
    }
    return result;
  }, []);

  const featured = useMemo(() => TOOLS.filter((tool) => tool.featured), []);
  const isFiltering = query.trim().length > 0 || category !== "all";
  const showSections = !isFiltering && !showAll;

  return (
    <div>
      <Hero query={query} setQuery={setQuery} inputRef={inputRef} />

      {caps && !caps.poppler.available ? (
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mt-6 rounded-xl border border-amber/30 bg-amber-soft px-4 py-3 text-sm text-[#8a6106]">
            <strong>Poppler</strong> est introuvable : les fonctions PDF (rendu, conversion, aperçus) sont désactivées.
            Installez-le avec <code className="rounded bg-white/70 px-1">winget install oschwartz10612.Poppler</code> puis
            relancez le serveur.
          </div>
        </div>
      ) : null}

      <section id="tools" className="mx-auto max-w-7xl scroll-mt-24 px-4 pt-12 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[0.72rem] font-semibold uppercase tracking-[0.14em] text-muted-light">
              {t("home.categories")}
            </p>
            <h2 className="mt-2 text-[1.7rem] font-bold leading-tight text-ink">
              {isFiltering ? t("home.allTools") : t("home.allTools")}
            </h2>
          </div>
          <div className="flex items-center gap-3">
            {isFiltering ? (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCategory("all");
                }}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-muted transition-colors hover:text-ink"
              >
                <X className="h-3.5 w-3.5" /> {t("common.reset")}
              </button>
            ) : null}
            <span className="text-sm text-muted">
              {t("home.toolCount", { count: formatNumber(filtered.length) })}
            </span>
          </div>
        </div>

        <div className="mt-5">
          <CategoryPills value={category} onChange={setCategory} counts={counts} />
        </div>

        {showSections ? (
          <>
            <div className="mt-10 flex items-center gap-3">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-soft text-brand">
                <Zap className="h-4 w-4" />
              </span>
              <h3 className="text-[1.15rem] font-semibold tracking-tight">{t("home.popular")}</h3>
              <span className="h-px flex-1 bg-line" />
            </div>
            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {featured.map((tool) => (
                <ToolCard key={tool.id} tool={tool} caps={caps} />
              ))}
            </div>

            <div className="mt-12 flex items-center gap-3">
              <h3 className="text-[1.15rem] font-semibold tracking-tight">{t("home.allTools")}</h3>
              <span className="h-px flex-1 bg-line" />
            </div>
            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filtered.filter((tool) => !tool.featured).map((tool) => (
                <ToolCard key={tool.id} tool={tool} caps={caps} />
              ))}
            </div>
          </>
        ) : filtered.length === 0 ? (
          <div className="surface mt-8 flex flex-col items-center gap-2 px-6 py-16 text-center">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-canvas text-muted">
              <Search className="h-5 w-5" />
            </span>
            <h3 className="mt-2 text-lg font-semibold">{t("home.noResults", { query })}</h3>
            <p className="max-w-md text-sm text-muted">{t("home.noResultsHint")}</p>
            <button type="button" className="btn btn-secondary mt-3" onClick={() => { setQuery(""); setCategory("all"); }}>
              {t("home.browseAll")}
            </button>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.map((tool) => (
              <ToolCard key={tool.id} tool={tool} caps={caps} />
            ))}
          </div>
        )}
      </section>

      <section className="mx-auto max-w-7xl px-4 pt-16 sm:px-6">
        <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
          <div className="surface p-6 sm:p-8">
            <p className="text-[0.72rem] font-semibold uppercase tracking-[0.14em] text-muted-light">
              {t("home.howTitle")}
            </p>
            <div className="mt-6 grid gap-6 sm:grid-cols-3">
              {[
                [t("home.how1"), t("home.how1Text"), "01"],
                [t("home.how2"), t("home.how2Text"), "02"],
                [t("home.how3"), t("home.how3Text"), "03"],
              ].map(([title, text, number]) => (
                <div key={number} className="relative">
                  <span className="font-display text-3xl font-extrabold text-line-strong">{number}</span>
                  <h4 className="mt-2 text-[0.95rem] font-semibold">{title}</h4>
                  <p className="mt-1.5 text-[0.83rem] leading-relaxed text-muted">{text}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="relative overflow-hidden rounded-[18px] bg-ink p-7 text-white">
            <div className="absolute -right-10 -top-14 h-44 w-44 rounded-full bg-brand/25 blur-3xl" />
            <div className="absolute -bottom-16 -left-10 h-44 w-44 rounded-full bg-violet/20 blur-3xl" />
            <div className="relative">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white">
                <Lock className="h-[18px] w-[18px]" />
              </span>
              <h3 className="mt-4 text-[1.15rem] font-semibold leading-snug">{t("home.privacyTitle")}</h3>
              <p className="mt-2 text-[0.85rem] leading-relaxed text-white/65">{t("home.privacyText")}</p>
              <ul className="mt-5 space-y-2 text-[0.82rem] text-white/80">
                {[
                  "Poppler",
                  "ImageMagick",
                  "Chromium headless",
                  "sharp",
                ].map((engine) => (
                  <li key={engine} className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-mint" />
                    {engine}
                    <span className="ml-auto text-[0.7rem] uppercase tracking-wider text-white/35">
                      {t("common.local")}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function Hero({
  query,
  setQuery,
  inputRef,
}: {
  query: string;
  setQuery: (value: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const { t } = useI18n();

  return (
    <section className="relative overflow-hidden border-b border-line/70">
      <div
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(1200px 480px at 50% -10%, rgba(224,52,43,0.10), transparent 62%), radial-gradient(900px 420px at 82% 8%, rgba(124,92,255,0.12), transparent 60%), linear-gradient(180deg,#faf8fb 0%,#f7f5f8 100%)",
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 -z-10 opacity-[0.35]"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(20,18,28,.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(20,18,28,.045) 1px, transparent 1px)",
          backgroundSize: "56px 56px",
          maskImage: "radial-gradient(ellipse at 50% 0%, #000 20%, transparent 72%)",
        }}
      />
      <div className="mx-auto max-w-5xl px-4 pb-14 pt-16 text-center sm:px-6 sm:pb-16 sm:pt-20">
        <span className="animate-rise inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-3.5 py-1.5 text-xs font-medium text-muted shadow-sm backdrop-blur">
          <Sparkles className="h-3.5 w-3.5 text-brand" />
          {t("hero.eyebrow")}
        </span>
        <h1 className="animate-rise mt-6 text-balance font-display text-[2.35rem] font-extrabold leading-[1.06] tracking-[-0.03em] text-ink sm:text-[3rem] lg:text-[3.5rem]">
          {t("hero.title")}{" "}
          <span className="relative whitespace-nowrap text-brand">
            {t("hero.titleAccent")}
            <svg
              className="absolute -bottom-2 left-0 h-3 w-full text-brand/25"
              viewBox="0 0 200 12"
              preserveAspectRatio="none"
              aria-hidden
            >
              <path d="M2 9c40-6 96-8 196-3" stroke="currentColor" strokeWidth="4" fill="none" strokeLinecap="round" />
            </svg>
          </span>
        </h1>
        <p className="animate-rise mx-auto mt-6 max-w-2xl text-pretty text-[1.02rem] leading-relaxed text-muted sm:text-[1.08rem]">
          {t("hero.subtitle")}
        </p>

        <div className="animate-rise mx-auto mt-8 max-w-xl">
          <div className="group relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-muted-light" />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("hero.search")}
              className="h-13 w-full rounded-2xl border border-line-strong bg-surface/95 py-3.5 pl-11 pr-12 text-[0.95rem] text-ink shadow-[0_10px_30px_-24px_rgba(20,18,28,.5)] outline-none transition-all placeholder:text-muted-light focus:border-brand focus:shadow-[0_0_0_4px_rgba(224,52,43,.10)] sm:pr-24"
              aria-label={t("hero.search")}
            />
            <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="rounded-md p-1.5 text-muted-light hover:bg-canvas hover:text-ink"
                  aria-label={t("common.reset")}
                >
                  <X className="h-4 w-4" />
                </button>
              ) : (
                <kbd className="hidden rounded-md border border-line bg-canvas px-1.5 py-0.5 text-[0.7rem] font-semibold text-muted-light sm:block">
                  /
                </kbd>
              )}
            </div>
          </div>
        </div>

        <div className="animate-rise mt-9 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-sm text-muted">
          <span className="inline-flex items-baseline gap-1.5">
            <strong className="font-display text-xl font-bold text-ink">{TOOLS.length}</strong>
            {t("hero.statFiles")}
          </span>
          <span className="hidden h-4 w-px bg-line-strong sm:block" />
          <span className="inline-flex items-baseline gap-1.5">
            <strong className="font-display text-xl font-bold text-ink">{FORMAT_COUNT}</strong>
            {t("hero.statFormats")}
          </span>
          <span className="hidden h-4 w-px bg-line-strong sm:block" />
          <span className="inline-flex items-center gap-1.5">
            <Check className="h-4 w-4 text-mint" />
            {t("hero.statLocal")}
          </span>
        </div>
      </div>
    </section>
  );
}

export function BrowseAllLink() {
  const { t } = useI18n();
  return (
    <a href="#tools" className="btn btn-secondary">
      {t("home.browseAll")} <ArrowRight className="h-4 w-4" />
    </a>
  );
}
