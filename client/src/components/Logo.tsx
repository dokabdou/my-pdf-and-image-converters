import { Link } from "react-router-dom";
import { cx } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center", className)}>
      <svg viewBox="0 0 40 40" className="h-8 w-8" aria-hidden>
        <rect width="40" height="40" rx="10" fill="url(#dok-uments-mark)" />
        <path d="M12.5 9.5h10.2l6.8 6.8v14.2a1.8 1.8 0 0 1-1.8 1.8H12.5a1.8 1.8 0 0 1-1.8-1.8V11.3a1.8 1.8 0 0 1 1.8-1.8Z" fill="#fff" />
        <path d="M22.7 9.5l6.8 6.8h-5.3a1.5 1.5 0 0 1-1.5-1.5v-5.3Z" fill="#f7c4c0" />
        <rect x="14.6" y="21" width="10.8" height="1.9" rx="0.95" fill="#e0342b" />
        <rect x="14.6" y="25.2" width="7.2" height="1.9" rx="0.95" fill="#e0342b" opacity="0.55" />
        <defs>
          <linearGradient id="dok-uments-mark" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
            <stop stopColor="#ef5148" />
            <stop offset="1" stopColor="#c22a22" />
          </linearGradient>
        </defs>
      </svg>
      <span className="ml-2 whitespace-nowrap font-display text-[1.25rem] font-extrabold tracking-[-0.03em] text-ink">Dok-uments</span>
    </span>
  );
}

export function LogoLink() {
  return (
    <Link to="/" className="flex items-center rounded-xl" aria-label="Dok-uments — accueil">
      <Logo />
    </Link>
  );
}
