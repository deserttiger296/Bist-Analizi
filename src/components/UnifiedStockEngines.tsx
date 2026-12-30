"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Panel, MetricCard, StatusBadge } from "@/components/ui/Workspace";
import { ViopCalculator } from "@/components/ViopCalculator";
import { formatTR } from "@/lib/format";

type EngineTab = "longshort" | "impulse" | "mtf" | "council" | "viop";
type Timeframe = "15m" | "1h" | "4h" | "1d";

const VALID_TF: Timeframe[] = ["15m", "1h", "4h", "1d"];
const TF_LABELS: Record<Timeframe, string> = {
  "15m": "15 dk",
  "1h": "1 saat",
  "4h": "4 saat",
  "1d": "Günlük",
};
const TF_RULE_GUIDE: Record<Timeframe, { tone: string; text: string }> = {
  "4h": {
    tone: "text-emerald-300 border-emerald-500/30 bg-emerald-950/20",
    text: "Ana yön katmanı (vade ≥15 gün) · Giriş tetiği için 1 saatlik GVT/GKD kırılımını bekle (BIST100 backtest PF 1,29).",
  },
  "1d": {
    tone: "text-emerald-300 border-emerald-500/30 bg-emerald-950/20",
    text: "Ana yön katmanı (vade ≥15 gün) · Giriş tetiği için 1 saatlik GVT/GKD kırılımını bekle.",
  },
  "1h": {
    tone: "text-cyan-200 border-cyan-500/30 bg-cyan-950/20",
    text: "Kısa vade / VİOP katmanı · Giriş tetiği için 15 dakikalık GVT/GKD kırılımını bekle.",
  },
  "15m": {
    tone: "text-amber-200 border-amber-500/35 bg-amber-950/25",
    text: "⚠️ İnce ayar / Tuzak katmanı · Saatlik (1S) uyumsuzluk onayı olmadan tek başına 15dk sinyalle işlem açma!",
  },
};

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
  const [activeTab, setActiveTab] = useState<EngineTab>("longshort");
  const [interval, setIntervalVal] = useState<Timeframe>("4h");

  const [lsData, setLsData] = useState<any | null>(null);
  const [nuData, setNuData] = useState<any | null>(null);
  const [lsLoading, setLsLoading] = useState(false);
  const [lsErr, setLsErr] = useState<string | null>(null);

  const [impulseData, setImpulseData] = useState<any | null>(null);
  const [impulseLoading, setImpulseLoading] = useState(false);
  const [impulseErr, setImpulseErr] = useState<string | null>(null);

  const [mtfData, setMtfData] = useState<any | null>(null);
  const [mtfLoading, setMtfLoading] = useState(false);
  const [mtfErr, setMtfErr] = useState<string | null>(null);

  const [councilData, setCouncilData] = useState<any | null>(null);
  const [councilLoading, setCouncilLoading] = useState(false);
  const [councilErr, setCouncilErr] = useState<string | null>(null);

  const loadLongShort = useCallback(async (tf: Timeframe) => {
    setLsLoading(true);
    setLsErr(null);
    try {
      const qsLs = new URLSearchParams({ mode: "longshort", symbols: cleanSym, interval: tf, viop_only: "false" }).toString();
      const qsNu = new URLSearchParams({ mode: "nu70lab", symbols: cleanSym, interval: tf, viop_only: "false" }).toString();
      const [rLs, rNu] = await Promise.all([
        fetch(`/api/lab?${qsLs}`, { cache: "no-store" }),
        fetch(`/api/lab?${qsNu}`, { cache: "no-store" }),
      ]);
      const jLs = await rLs.json();
      const jNu = await rNu.json();
      if (!rLs.ok || jLs.status !== "success") throw new Error(jLs.detail || "Long/Short verisi alınamadı");
      setLsData(jLs);
      setNuData(rNu.ok && jNu.status === "success" ? jNu : null);
    } catch (e: any) {
      setLsErr(e?.message || "Long/Short motoruna ulaşılamadı");
    } finally {
      setLsLoading(false);
    }
  }, [cleanSym]);

  const loadImpulse = useCallback(async (tf: Timeframe) => {
    setImpulseLoading(true);
    setImpulseErr(null);
    try {
      const qs = new URLSearchParams({
        mode: "scan",
        symbols: cleanSym,
        interval: tf,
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
  }, [cleanSym]);

  const loadMtf = useCallback(async () => {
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
  }, [cleanSym]);

  const loadCouncil = useCallback(async (tf: Timeframe) => {
    setCouncilLoading(true);
    setCouncilErr(null);
    try {
      const qs = new URLSearchParams({
        mode: "council",
        symbols: cleanSym,
        interval: tf,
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
  }, [cleanSym]);

  // Honor ?interval= from cross-engine links without useSearchParams (SSR-safe)
  useEffect(() => {
    let initialTf: Timeframe = "4h";
    if (typeof window !== "undefined") {
      const qTf = (new URLSearchParams(window.location.search).get("interval") || "").toLowerCase() as Timeframe;
      if (VALID_TF.includes(qTf)) {
        initialTf = qTf;
        setIntervalVal(qTf);
      }
    }
    loadLongShort(initialTf);
  }, [loadLongShort]);

  const handleIntervalChange = (nextTf: Timeframe) => {
    if (nextTf === interval) return;
    setIntervalVal(nextTf);
    setLsData(null);
    setNuData(null);
    setImpulseData(null);
    setCouncilData(null);
    if (activeTab === "longshort") loadLongShort(nextTf);
    if (activeTab === "impulse") loadImpulse(nextTf);
    if (activeTab === "council") loadCouncil(nextTf);
  };

  const handleSelectTab = (tab: EngineTab) => {
    setActiveTab(tab);
    if (tab === "longshort" && !lsData && !lsLoading) loadLongShort(interval);
    if (tab === "impulse" && !impulseData && !impulseLoading) loadImpulse(interval);
    if (tab === "mtf" && !mtfData && !mtfLoading) loadMtf();
    if (tab === "council" && !councilData && !councilLoading) loadCouncil(interval);
  };

  const safeEntry = lastPrice != null && Number.isFinite(lastPrice) && lastPrice > 0 ? lastPrice : 100;
  const safeStop =
    stopLoss != null && Number.isFinite(stopLoss) && stopLoss > 0 && stopLoss !== safeEntry
      ? stopLoss
      : Number((safeEntry * (direction === "SHORT" ? 1.04 : 0.96)).toFixed(2));

  const longCandidate = lsData?.long_candidates?.[0] || lsData?.long_active?.[0] || null;
  const shortCandidate = lsData?.short_candidates?.[0] || lsData?.short_active?.[0] || null;
  const nuStrict = nuData?.strict_signals?.[0] || null;
  const nuEarly = nuData?.early_candidates?.[0] || null;
  const nuInvalid = nuData?.invalidated_signals?.[0] || null;

  const impulseItem = impulseData?.items?.[0] || null;
  const imp = impulseItem?.impulse || null;
  const impTargets = imp?.fib_fiyat_hedefleri || {};
  const ruleGuide = TF_RULE_GUIDE[interval];

  return (
    <Panel
      id="unified-360-cockpit"
      title={`360° Birleşik Motor Kararı — ${cleanSym}`}
      description="Tüm 5 motoru tek ortak zaman dilimiyle karşılaştırın; alt periyot teyit kuralı otomatik hatırlatılır."
      actions={
        <div className="flex flex-wrap gap-2">
          <Link href="/lab#longshort" className="rsi-button text-xs">⚖️ Long/Short</Link>
          <Link href={`/impulse-lab?symbol=${encodeURIComponent(cleanSym)}&interval=${interval}`} className="rsi-button text-xs">⚡ İtki</Link>
          <a href={`/mtf-lab.html?symbol=${encodeURIComponent(cleanSym)}`} className="rsi-button text-xs">🔀 MTF</a>
          <Link href={`/agentic-ai?symbol=${encodeURIComponent(cleanSym)}&interval=${interval}`} className="rsi-button text-xs">🤖 Konsey</Link>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Shared 4-Timeframe Selector + Rule Guide */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="workspace-tabs" role="group" aria-label="Ortak zaman dilimi">
            {VALID_TF.map((tf) => (
              <button
                key={tf}
                type="button"
                aria-pressed={interval === tf}
                className="workspace-tab"
                onClick={() => handleIntervalChange(tf)}
              >
                {TF_LABELS[tf]}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-neutral-400">
            Aktif periyot: <strong className="text-white">{TF_LABELS[interval]}</strong>
          </span>
        </div>

        <div className={`rounded-xl border px-3.5 py-2 text-xs leading-relaxed ${ruleGuide.tone}`}>
          <strong>Periyot Kuralı ({TF_LABELS[interval]}):</strong> {ruleGuide.text}
        </div>

        {/* 5-Engine Tabs */}
        <div className="workspace-tabs" role="tablist" aria-label="360 derece motor sekmeleri">
          <button type="button" role="tab" aria-selected={activeTab === "longshort"} className="workspace-tab" onClick={() => handleSelectTab("longshort")}>
            ⚖️ Long/Short &amp; NU70
          </button>
          <button type="button" role="tab" aria-selected={activeTab === "impulse"} className="workspace-tab" onClick={() => handleSelectTab("impulse")}>
            ⚡ İtki Hedefleri
          </button>
          <button type="button" role="tab" aria-selected={activeTab === "mtf"} className="workspace-tab" onClick={() => handleSelectTab("mtf")}>
            🔀 MTF (4 Periyot)
          </button>
          <button type="button" role="tab" aria-selected={activeTab === "council"} className="workspace-tab" onClick={() => handleSelectTab("council")}>
            🤖 AI Konseyi
          </button>
          <button type="button" role="tab" aria-selected={activeTab === "viop"} className="workspace-tab" onClick={() => handleSelectTab("viop")}>
            🧮 VİOP Planı
          </button>
        </div>

        {activeTab === "longshort" && (
          <div className="space-y-3">
            {lsLoading && <div className="workspace-notice">{TF_LABELS[interval]} Long/Short Matrisi ve NU70 &amp; Asılan Adam kontrol ediliyor…</div>}
            {lsErr && <div role="alert" className="workspace-notice workspace-notice-error">{lsErr}</div>}
            {lsData && !lsLoading && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={lsData.long_active_count > 0 ? "positive" : lsData.short_active_count > 0 ? "negative" : "neutral"}>
                    {lsData.market_bias || "NÖTR"}
                  </StatusBadge>
                  {nuStrict && <StatusBadge tone="negative">🔴 Katı NU70 ({nuStrict.candle_label || "Zirve"})</StatusBadge>}
                  {!nuStrict && nuEarly && <StatusBadge tone="warning">🟡 Erken NU70 Adayı</StatusBadge>}
                  {!nuStrict && nuInvalid && <StatusBadge tone="neutral">⚪ NU70 İptal Edildi</StatusBadge>}
                </div>

                {!longCandidate && !shortCandidate && !nuStrict && !nuEarly && (
                  <div className="workspace-notice">
                    {cleanSym} için <strong>{TF_LABELS[interval]}</strong> periyotta aktif Long/Short veya katı NU70 tetiği yok. Başka bir zaman dilimi seçebilir veya MTF sekmesinden 4 periyodu birden görebilirsiniz.
                  </div>
                )}

                <div className="workspace-grid">
                  {longCandidate && (
                    <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/15 p-3.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-emerald-300">🟢 LONG Kurulum ({longCandidate.triggered ? "Teyitli" : "Bekliyor"})</strong>
                        <StatusBadge tone={longCandidate.triggered ? "positive" : "warning"}>{longCandidate.is_viop ? "VİOP" : "SPOT"}</StatusBadge>
                      </div>
                      <p className="text-neutral-200 m-0">
                        Giriş / GVT: <strong>{formatTR(Number(longCandidate.entry_level ?? longCandidate.gvt_price ?? longCandidate.last_close))} ₺</strong> · Stop: <strong>{formatTR(Number(longCandidate.stop_loss))} ₺</strong> · 2R Hedef: <strong>{formatTR(Number(longCandidate.target_tp1))} ₺</strong>
                      </p>
                    </div>
                  )}
                  {shortCandidate && (
                    <div className="rounded-xl border border-rose-500/35 bg-rose-950/15 p-3.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-rose-300">🔴 SHORT Kurulum ({shortCandidate.triggered ? "Teyitli" : "Bekliyor"})</strong>
                        <StatusBadge tone={shortCandidate.triggered ? "negative" : "warning"}>{shortCandidate.is_viop ? "VİOP" : "SPOT"}</StatusBadge>
                      </div>
                      <p className="text-neutral-200 m-0">
                        Giriş / GKD: <strong>{formatTR(Number(shortCandidate.entry_level ?? shortCandidate.gkd_price ?? shortCandidate.last_close))} ₺</strong> · Stop: <strong>{formatTR(Number(shortCandidate.stop_loss))} ₺</strong> · 2R Hedef: <strong>{formatTR(Number(shortCandidate.target_tp1))} ₺</strong>
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === "impulse" && (
          <div className="space-y-3">
            <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-100">
              <strong>Not (WFO Kanıtı):</strong> İtki 1-2-3 filtresiz girişlerde negatif EV üretmiştir; yalnızca GVT/GKD teyitli işlemlerde <strong>hedef (%161,8 / %361,8) ve P0 stop</strong> ölçümü için kullanın.
            </div>
            {impulseLoading && <div className="workspace-notice">{TF_LABELS[interval]} itki 1-2-3 yapısı taranıyor…</div>}
            {impulseErr && <div role="alert" className="workspace-notice workspace-notice-error">{impulseErr}</div>}
            {impulseData && !impulseItem && !impulseLoading && (
              <div className="workspace-notice">
                {cleanSym} için {TF_LABELS[interval]} periyotta aktif PU30/NU70 1-2-3 itki adayı bulunamadı.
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
            {councilLoading && <div className="workspace-notice">{TF_LABELS[interval]} AI Konseyi ajanları değerlendiriliyor…</div>}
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
              signalLabel: `360° Hisse Analizi (${TF_LABELS[interval]})`,
            }}
          />
        )}
      </div>
    </Panel>
  );
}
