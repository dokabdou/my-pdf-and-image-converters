import { Link } from "react-router-dom";
import { FileQuestion } from "lucide-react";
import { useI18n } from "@/i18n";

export function NotFoundPage() {
  const { t } = useI18n();
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center px-4 py-24 text-center">
      <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-surface text-muted shadow-sm">
        <FileQuestion className="h-6 w-6" />
      </span>
      <h1 className="mt-5 text-2xl font-bold tracking-tight">{t("notfound.title")}</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">{t("notfound.text")}</p>
      <Link to="/" className="btn btn-primary mt-6">
        {t("notfound.home")}
      </Link>
    </div>
  );
}
