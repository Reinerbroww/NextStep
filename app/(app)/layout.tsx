"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Button from "@/components/Button";
import LanguageToggle from "@/components/LanguageToggle";
import HistoryButton from "@/components/HistoryButton";
import { useTranslation } from "@/lib/i18n";

type NavLinkProps = {
  href: string;
  label: string;
  active?: boolean;
};

function NavLink({ href, label, active }: NavLinkProps) {
  return (
    <Link
      href={href}
      className={`text-sm transition-colors hover:text-primary ${
        active ? "font-semibold text-primary" : "text-secondary"
      }`}
    >
      {label}
    </Link>
  );
}

function MobileTab({ href, label, active }: NavLinkProps) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex h-11 flex-1 items-center justify-center border-b-2 text-sm transition-colors ${
        active
          ? "border-primary font-semibold text-primary"
          : "border-transparent text-secondary hover:text-primary"
      }`}
    >
      {label}
    </Link>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const pathname = usePathname() ?? "";
  const links = [
    { href: "/start", label: t.nav.start, active: pathname.startsWith("/start") },
    {
      href: "/plan",
      label: t.nav.plan,
      active: pathname.startsWith("/plan") || pathname.startsWith("/next"),
    },
    { href: "/progress", label: t.nav.progress, active: pathname.startsWith("/progress") },
  ];

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b border-border">
        <nav className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="flex h-12 items-center transition-opacity hover:opacity-80">
            <Image
              src="/logo.png"
              alt="NextStep"
              width={48}
              height={48}
              className="h-10 w-auto sm:h-12"
              priority
            />
          </Link>
          <div className="hidden items-center gap-8 sm:flex">
            {links.map((l) => (
              <NavLink key={l.href} {...l} />
            ))}
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            <HistoryButton />
            <LanguageToggle />
            <span className="hidden sm:block">
              <Button href="/start" variant="primary" size="sm">
                {t.nav.startHere}
              </Button>
            </span>
          </div>
        </nav>
        {/* On phones the page links live in a tab row under the header. */}
        <nav
          aria-label="Sections"
          className="flex border-t border-border px-2 sm:hidden"
        >
          {links.map((l) => (
            <MobileTab key={l.href} {...l} />
          ))}
        </nav>
      </header>

      <main className="mx-auto w-full min-w-0 max-w-[1200px] flex-1 px-4 sm:px-6">
        {children}
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex w-full max-w-[1200px] flex-col items-center justify-between gap-4 px-4 py-6 text-sm text-secondary sm:flex-row sm:px-6">
          <span>© NextStep</span>
          <nav className="flex items-center gap-6">
            <a href="/terms" className="transition-colors hover:text-primary">
              {t.nav.terms}
            </a>
            <a href="/privacy" className="transition-colors hover:text-primary">
              {t.nav.privacy}
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
