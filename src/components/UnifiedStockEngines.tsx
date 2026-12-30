"use client";

import { useState } from "react";
import Link from "next/link";
import { Panel, MetricCard, StatusBadge } from "@/components/ui/Workspace";
import { ViopCalculator } from "@/components/ViopCalculator";
import { formatTR } from "@/lib/format";

type EngineTab = "impulse" | "mtf" | "council" | "viop";

export interface UnifiedStockEnginesProps {
  symbol: string;
  lastPrice?: number | null;
  stopLoss?: number | null;
  direction?: "LONG" | "SHORT";
}

export function UnifiedStockEngines({
  symbol,
  lastPrice = null,
  stopLoss = null,
  direction = "LONG",
}: UnifiedStockEnginesProps) {
  const cleanSym = symbol.replace(/\.IS$/i, "").toUpperCase();
  const [activeTab, setActiveTab] = useState<EngineTab>("impulse");

  const [impulseData, setImpulseData] = useState<any | null>(null);
  const [impulseLoading, setImpulseLoading] = useState(false);
  const [impulseErr, setImpulseErr] = useState<string | null>(null);

  const [mtfData, setMtfData] = useState<any | null>(null);
  const [mtfLoading, setMtfLoading] = useState(false);
  const [mtfErr, setMtfErr] = useState<string | null>(null);

  const [councilData, setCouncilData] = useState<any | null>(null);
  const [councilLoading, setCouncilLoading] = useState(false);
  const [councilErr, setCouncilErr] = useState<string | null>(null);

  const loadImpulse = async () => {
    setImpulseLoading(true);
    setImpulseErr(null);
    try {
      const qs = new URLSearchParams({
        mode: "scan",
        symbols: cleanSym,
        interval: "1h",
        direction: "all",
        scale: "linear",
      }).toString();
      const res = await fetch(`/api/impulse-lab?${qs}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || json.status !== "success") throw new Error(json.detail || "İtki verisi alınamadı");
      setImpulseData(json);
    } catch (e: any) {
      setImpulseErr(e?.message || "İtki motoruna ulaşılamadı");
    } finally {
      setImpulseLoading(false);
    }
  };

  const loadMtf = async () => {
    setMtfLoading(true);
    setMtfErr(null);
    try {
      const res = await fetch(`/api/mtf-lab/${encodeURIComponent(cleanSym)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.data || json.status === "error") throw new Error(json.detail || "MTF verisi alınamadı");
      setMtfData(json.data);
    } catch (e: any) {
      setMtfErr(e?.message || "MTF motoruna ulaşılamadı");
    } finally {
      setMtfLoading(false);
    }
  };

  const loadCouncil = async () => {
    setCouncilLoading(true);
    setCouncilErr(null);
    try {
      const qs = new URLSearchParams({
        mode: "council",
        symbols: cleanSym,
        interval: "1h",
        suite: "deterministic",
      }).toString();
      const res = await fetch(`/api/lab?${qs}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || json.status !== "success") throw new Error(json.detail || "Konsey verisi alınamadı");
      setCouncilData((json.items || [])[0] || null);
    } catch (e: any) {
      setCouncilErr(e?.message || "AI Konseyi motoruna ulaşılamadı");
    } finally {
      setCouncilLoading(false);
    }
  };

  const handleSelectTab = (tab: EngineTab) => {
    setActiveTab(tab);
    if (tab === "impulse" && !impulseData && !impulseLoading) loadImpulse();
    if (tab === "mtf" && !mtfData && !mtfLoading) loadMtf();
    if (tab === "council" && !councilData && !councilLoading) loadCouncil();
  };

  const safeEntry = lastPrice != null && Number.isFinite(lastPrice) && lastPrice > 0 ? lastPrice : 100;
  const safeStop =
    stopLoss != null && Number.isFinite(stopLoss) && stopLoss > 0 && stopLoss !== safeEntry
      ? stopLoss
      : Number((safeEntry * (direction === "SHORT" ? 1.04 : 0.96)).toFixed(2));

  const impulseItem = impulseData?.items?.[0] || null;
  const imp = impulseItem?.impulse || null;
  const impTargets = imp?.fib_fiyat_hedefleri || {};

  return (
    <Panel
      id="unified-360-cockpit"
      title={`360° Birleşik Motor Kararı — ${cleanSym}`}
      description="İtki 1-2-3, Çoklu Zaman Dilimi (MTF), AI Konseyi ve VİOP Planlayıcıyı tek ekranda karşılaştırın."
      actions={
        <div className="flex flex-wrap gap-2">
          <Link href={`/impulse-lab?symbol=${encodeURIComponent(cleanSym)}`} className="rsi-button text-xs">
            ⚡ İtki Lab
          </Link>
          <a href={`/mtf-lab.html?symbol=${encodeURIComponent(cleanSym)}`} className="rsi-button text-xs">
            🔀 MTF Lab
          </a>
          <Link href={`/agentic-ai?symbol=${encodeURIComponent(cleanSym)}`} className="rsi-button text-xs">
            🤖 AI Konseyi
          </Link>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="workspace-tabs" role="tablist" aria-label="360 derece motor sekmeleri">
          <button type="button" role="tab" aria-selected={activeTab === "impulse"} className="workspace-tab" onClick={() => handleSelectTab("impulse")}>
            ⚡ İtki 1-2-3 (1 saat)
          </button>
          <button type="button" role="tab" aria-selected={activeTab === "mtf"} className="workspace-tab" onClick={() => handleSelectTab("mtf")}>
            🔀 MTF Çoklu Periyot
          </button>
          <button type="button" role="tab" aria-selected={activeTab === "council"} className="workspace-tab" onClick={() => handleSelectTab("council")}>
            🤖 AI Konseyi
          </button>
          <button type="button" role="tab" aria-selected={activeTab === "viop"} className="workspace-tab" onClick={() => handleSelectTab("viop")}>
            🧮 VİOP Planı
          </button>
        </div>

        {activeTab === "impulse" && (
          <div className="space-y-3">
            {!impulseData && !impulseLoading && !impulseErr && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#171b24] p-4">
                <p className="text-xs text-neutral-300 m-0">
                  {cleanSym} için 1 saatlik çift yönlü 1-2-3 itki dalgası, P0 iptal stopu ve %161.8 / %361.8 hedeflerini anlık sorgulayın.
                </p>
                <button type="button" onClick={loadImpulse} className="rsi-button rsi-button-primary">
                  ⚡ İtki Analizini Getir
                </button>
              </div>
            )}
            {impulseLoading && <div className="workspace-notice">İtki 1-2-3 yapısı taranıyor…</div>}
            {impulseErr && <div role="alert" className="workspace-notice workspace-notice-error">{impulseErr}</div>}
            {impulseData && !impulseItem && (
              <div className="workspace-notice">
                {cleanSym} için 1 saatlik periyotta aktif PU30/NU70 1-2-3 itki adayı bulunamadı.
              </div>
            )}
            {impulseItem && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={impulseItem.direction === "BULL" ? "positive" : "negative"}>
                    {impulseItem.direction === "BULL" ? "🟢 Yükseliş İtkisi (PU30)" : "🔴 Düşüş İtkisi (NU70)"}
                  </StatusBadge>
                  <StatusBadge tone={imp?.durum === "1_2_yapisi_hazir" ? "positive" : "warning"}>
                    {imp?.durum === "1_2_yapisi_hazir" ? "Hazır 1-2 Yapısı" : String(imp?.durum || "İzleme")}
                  </StatusBadge>
                </div>
                <div className="workspace-metrics">
                  <MetricCard label="Son Kapanış" value={impulseItem.last_close != null ? `${formatTR(Number(impulseItem.last_close))} ₺` : "—"} />
                  <MetricCard label="P0 İptal Stopu" value={imp?.p0_price != null ? `${formatTR(Number(imp.p0_price))} ₺` : "—"} tone="negative" />
                  <MetricCard label="Hedef %161.8" value={impTargets["1.618"]?.target_from_w2 != null ? `${formatTR(Number(impTargets["1.618"].target_from_w2))} ₺` : "—"} tone="positive" />
                  <MetricCard label="Hedef %361.8" value={impTargets["3.618"]?.target_from_w2 != null ? `${formatTR(Number(impTargets["3.618"].target_from_w2))} ₺` : "—"} tone="positive" />
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === "mtf" && (
          <div className="space-y-3">
            {mtfLoading && <div className="workspace-notice">1S / 4S / 1G çoklu zaman dilimi uyumu hesaplanıyor…</div>}
            {mtfErr && <div role="alert" className="workspace-notice workspace-notice-error">{mtfErr}</div>}
            {mtfData?.decision && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={mtfData.decision.state === "FULL_CONFIRMATION" ? "positive" : "warning"}>
                    {mtfData.decision.label}
                  </StatusBadge>
                </div>
                <div className="workspace-notice">{mtfData.decision.action}</div>
                <div className="workspace-metrics">
                  <MetricCard label="1S PU" value={mtfData.decision.layer_flags?.["1S_PU"] == null ? "—" : mtfData.decision.layer_flags["1S_PU"] ? "VAR" : "YOK"} />
                  <MetricCard label="4S PU" value={mtfData.decision.layer_flags?.["4S_PU"] == null ? "—" : mtfData.decision.layer_flags["4S_PU"] ? "VAR" : "YOK"} />
                  <MetricCard label="Günlük Yapı" value={mtfData.decision.daily_structure?.status || "—"} />
                  <MetricCard label="Ana Direnç" value={mtfData.decision.resistance != null ? `${formatTR(Number(mtfData.decision.resistance))} ₺` : "—"} />
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === "council" && (
          <div className="space-y-3">
            {councilLoading && <div className="workspace-notice">AI Konseyi ajanları değerlendiriliyor…</div>}
            {councilErr && <div role="alert" className="workspace-notice workspace-notice-error">{councilErr}</div>}
            {councilData && (
              <div className="space-y-3">
                <div className="workspace-metrics">
                  <MetricCard label="Konsey Kararı" value={councilData.verdict || "—"} tone="warning" />
                  <MetricCard label="Güven Puanı" value={councilData.confidence != null ? `%${councilData.confidence}` : "—"} />
                  <MetricCard label="İtki Kalitesi" value={councilData.impulse_score != null ? `${councilData.impulse_score}/100` : "—"} detail={councilData.impulse_grade} />
                </div>
                <div className="workspace-grid">
                  {(councilData.agents || []).map((ag: any, idx: number) => (
                    <div key={idx} className="rounded-xl border border-white/10 bg-[#171b24] p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-xs font-bold text-white">{ag.role}</strong>
                        <StatusBadge>{ag.badge}</StatusBadge>
                      </div>
                      <p className="text-xs text-neutral-300 leading-relaxed m-0">{ag.summary}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === "viop" && (
          <ViopCalculator
            compact
            initialPreset={{
              symbol: cleanSym,
              direction,
              entryPrice: safeEntry,
              stopPrice: safeStop,
              triggered: true,
              signalLabel: "360° Hisse Analizi",
            }}
          />
        )}
      </div>
    </Panel>
  );
}
