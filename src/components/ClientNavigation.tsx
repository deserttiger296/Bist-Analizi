"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import navigation from "@/lib/system-navigation.json";
import { AuthButton } from "@/components/AuthButton";

function Icon({ name }: { name: string }) {
  return <svg className="rsi-icon" aria-hidden="true"><use href={`/static/rsi-icons.svg#${name}`} /></svg>;
}

export function ClientNavigation({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [jumpTicker, setJumpTicker] = useState("");
  const [engine, setEngine] = useState<"checking" | "online" | "offline">("checking");

  const handleQuickJump = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = jumpTicker.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (cleaned.length >= 2) {
      setJumpTicker("");
      setMenuOpen(false);
      router.push(`/analysis/${encodeURIComponent(cleaned)}`);
    }
  };

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    fetch("/api/health", { cache: "no-store", signal: controller.signal })
      .then(async response => { if (!response.ok) throw new Error("Engine unavailable"); return response.json(); })
      .then(health => { if (mounted) setEngine(health?.status === "ok" ? "online" : "offline"); })
      .catch(() => { if (mounted) setEngine("offline"); })
      .finally(() => clearTimeout(timeout));
    return () => { mounted = false; clearTimeout(timeout); controller.abort(); };
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && menuOpen) {
        setMenuOpen(false);
        document.getElementById("rsi-menu-toggle")?.focus();
      }
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [menuOpen]);

  if (pathname === "/login" || pathname === "/privacy") {
    return <>{children}</>;
  }

  return <div className="rsi-app rsi-react" data-menu-open={menuOpen}>
    <aside className="rsi-sidebar" id="rsi-sidebar" aria-label="Tüm araçlar">
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a className="rsi-brand" href="/index.html">
        <Image src="/static/rsi-mark.svg" width={34} height={34} alt="" unoptimized />
        <div><strong>RSI Analizi</strong><span>TEKNİK ANALİZ PLATFORMU</span></div>
      </a>
      <nav aria-label="Tüm sistemler"><ul className="nav-links">
        {navigation.map(group => <li key={group.label}>
          <div className="rsi-nav-group">{group.label}</div>
          <ul className="nav-links">{group.items.map(item => {
            const isStaticHtml = item.href.includes(".html");
            const active = pathname === item.href;
            return <li key={item.href}>
              {isStaticHtml ? (
                <a href={item.href} onClick={() => setMenuOpen(false)} aria-current={active ? "page" : undefined}>
                  <Icon name={item.icon} /><span>{item.label}</span>{"badge" in item && <small className="rsi-nav-badge">{item.badge}</small>}
                </a>
              ) : (
                <Link href={item.href} onClick={() => setMenuOpen(false)} aria-current={active ? "page" : undefined}>
                  <Icon name={item.icon} /><span>{item.label}</span>{"badge" in item && <small className="rsi-nav-badge">{item.badge}</small>}
                </Link>
              )}
            </li>;
          })}</ul>
        </li>)}
      </ul></nav>
      <div className="rsi-sidebar-footer">
        <div className={`rsi-engine-status ${engine}`} role="status"><span className="dot" />{ { checking: "Motor kontrol ediliyor…", online: "Sinyal motoru çevrimiçi", offline: "Sinyal motoruna erişilemiyor" }[engine]}</div>
        <strong>Araştırın. Karşılaştırın. Doğrulayın.</strong><p>Tüm araçlar ve test modülleri bu menüdedir.</p>
        <div className="mt-2 pt-2 border-t border-white/10">
          <Link href="/privacy" className="text-[11px] text-emerald-400 hover:text-emerald-300 underline underline-offset-4">
            Privacy Policy / Gizlilik Politikası
          </Link>
        </div>
      </div>
    </aside>
    <button type="button" className="rsi-menu-overlay" aria-label="Menüyü kapat" onClick={() => setMenuOpen(false)} />
    <div className="rsi-main">
      <header className="rsi-topbar">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="rsi-top-brand" href="/index.html">
          <Image src="/static/rsi-mark.svg" width={30} height={30} alt="" unoptimized />
          <span>RSI Analizi</span>
        </a>
        <nav className="rsi-top-nav" aria-label="Hızlı menü">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="rsi-top-link" href="/index.html#rsipu30">RSI Radarı</a>
          <Link className={`rsi-top-link${pathname === "/lab" ? " is-active" : ""}`} href="/lab#longshort">Long / Short</Link>
          <a className="rsi-top-link" href="/mtf-lab.html">MTF Lab</a>
          <Link className={`rsi-top-link${pathname === "/impulse-lab" ? " is-active" : ""}`} href="/impulse-lab">İtki Hedefleri</Link>
          <Link className={`rsi-top-link${pathname === "/viop-rehber" ? " is-active" : ""}`} href="/viop-rehber">VİOP Rehberi</Link>
        </nav>
        <div className="rsi-header-actions">
          <form className="rsi-quick-jump" onSubmit={handleQuickJump} role="search" aria-label="Hisseye git">
            <input
              type="search"
              value={jumpTicker}
              onChange={(e) => setJumpTicker(e.target.value)}
              placeholder="Hisse (THYAO)…"
              aria-label="Hisse sembolüne git"
              maxLength={12}
            />
          </form>
          <span className={`rsi-live-pill ${engine}`} role="status">
            <span className="dot" />
            {engine === "online" ? "Canlı" : engine === "offline" ? "Çevrimdışı" : "Bağlanıyor"}
          </span>
          <button className="rsi-menu-button" id="rsi-menu-toggle" type="button" aria-label="Menüyü aç" aria-controls="rsi-sidebar" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
            <Icon name="menu" /><span>Tüm Araçlar</span>
          </button>
          <AuthButton />
        </div>
      </header>
      <main className="rsi-page-scroll">
        <div className="rsi-content">{children}</div>
        <footer className="max-w-[1380px] mx-auto px-7 py-5 mt-8 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-neutral-400">
          <span>© 2026 BIST Analizi · Teknik Analiz ve Sinyal Platformu</span>
          <Link href="/privacy" className="text-emerald-400 hover:text-emerald-300 underline underline-offset-4 font-medium">
            Privacy Policy / Gizlilik Politikası
          </Link>
        </footer>
      </main>
    </div>
  </div>;
}
