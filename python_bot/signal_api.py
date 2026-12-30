"""RSI PU30/NU70 and MOSTRSI scan endpoints, shared by the full engine
(main_api.py) and the lightweight Vercel function (api/index.py). Depends only
on numpy/pandas/yfinance -- no ML packages."""
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, HTTPException, Response

from python_bot.engine.signals.rsi_pu30 import scan_universe_rsi_pu30, get_symbol_chart_data
from python_bot.engine.signals.most_rsi import scan_universe_most_rsi, get_most_rsi_chart_data
from python_bot.engine.universe import BIST100_SYMBOLS

router = APIRouter()

# I/O-bound (yfinance); more workers keep a 100-symbol scan inside serverless time limits.
SCAN_MAX_WORKERS = int(os.environ.get("SCAN_MAX_WORKERS", "12"))

# CDN cache (Vercel honours s-maxage on function responses): one 100-symbol scan serves
# every visitor for 10 minutes instead of each visitor starting a new scan. Payloads carry
# their own calculated_at, so a cached result is never presented as freshly computed.
SCAN_CACHE = "public, s-maxage=600, stale-while-revalidate=1800"
DETAIL_CACHE = "public, s-maxage=300, stale-while-revalidate=900"
LAB_CACHE = "public, s-maxage=180, stale-while-revalidate=600"

_LAB_CACHE_TTL_SEC = 120.0
_LAB_CACHE_MAX_ENTRIES = 64
_LAB_TTL_LOCK = threading.Lock()
_LAB_TTL_CACHE: dict = {}

_INFLIGHT_SCANS_LOCK = threading.Lock()
_INFLIGHT_SCANS: dict = {}


def _lab_cache_get(key: tuple):
    now = time.monotonic()
    with _LAB_TTL_LOCK:
        item = _LAB_TTL_CACHE.get(key)
        if item is None:
            return None
        expires_at, value = item
        if expires_at <= now:
            _LAB_TTL_CACHE.pop(key, None)
            return None
        return value


def _lab_cache_set(key: tuple, value) -> None:
    now = time.monotonic()
    with _LAB_TTL_LOCK:
        # Prune expired entries first
        expired = [k for k, (exp, _) in _LAB_TTL_CACHE.items() if exp <= now]
        for k in expired:
            _LAB_TTL_CACHE.pop(k, None)
        while len(_LAB_TTL_CACHE) >= _LAB_CACHE_MAX_ENTRIES:
            oldest_key = min(_LAB_TTL_CACHE.items(), key=lambda kv: kv[1][0])[0]
            _LAB_TTL_CACHE.pop(oldest_key, None)
        _LAB_TTL_CACHE[key] = (now + _LAB_CACHE_TTL_SEC, value)


def _clear_lab_cache() -> None:
    with _LAB_TTL_LOCK:
        _LAB_TTL_CACHE.clear()


def _run_coalesced(key: tuple, fn):
    """Single-flight deduplication: concurrent callers for the same scan key
    share one in-flight scan execution instead of multiplying Yahoo Finance load."""
    with _INFLIGHT_SCANS_LOCK:
        entry = _INFLIGHT_SCANS.get(key)
        if entry is None:
            entry = {"event": threading.Event(), "result": None, "error": None}
            _INFLIGHT_SCANS[key] = entry
            is_leader = True
        else:
            is_leader = False

    if not is_leader:
        entry["event"].wait()
        if entry["error"] is not None:
            raise entry["error"]
        return entry["result"]

    try:
        res = fn()
        entry["result"] = res
        return res
    except Exception as exc:
        entry["error"] = exc
        raise
    finally:
        with _INFLIGHT_SCANS_LOCK:
            _INFLIGHT_SCANS.pop(key, None)
        entry["event"].set()


def _cache(response: Response, value: str, status: str) -> None:
    if status in ("success", "partial"):
        response.headers["Cache-Control"] = value


@router.get("/api/scan/rsi-pu30")
def scan_rsi_pu30(response: Response, interval: str = "4h", signal_type: str = "all"):
    """
    RSI PU30 (Dip/Alış) ve NU70 (Tepe/Satış) uyumsuzluk tarayıcısı.
    Semih Murat Ersoy formülü.
    interval: "1d", "4h", "1h" veya "15m".
    signal_type: "all", "pu30", "nu70".
    """
    interval = (interval or "4h").lower()
    signal_type = (signal_type or "all").lower()
    if interval not in ("1d", "4h", "1h", "15m"):
        raise HTTPException(status_code=400, detail=f"Unsupported interval: {interval}")
    if signal_type not in ("all", "pu30", "nu70"):
        raise HTTPException(status_code=400, detail=f"Unsupported signal_type: {signal_type}")
    try:
        result = _run_coalesced(
            ("rsi_pu30", interval, signal_type, tuple(BIST100_SYMBOLS)),
            lambda: scan_universe_rsi_pu30(
                BIST100_SYMBOLS, max_workers=SCAN_MAX_WORKERS, interval=interval, signal_type=signal_type
            ),
        )
        if len(BIST100_SYMBOLS) > 1 and result.get("signals"):
            try:
                from python_bot.engine.journal.daily_history import log_pu30_signals
                log_pu30_signals(result["signals"], interval=interval)
            except Exception:
                pass
        # Top-level status mirrors the scan's own success/partial/error, so a
        # scan where every symbol failed is never reported as "success".
        _cache(response, SCAN_CACHE, result["status"])
        return {"status": result["status"], "data": result}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/api/scan/rsi-pu30/{symbol}")
def get_rsi_pu30_symbol_detail(response: Response, symbol: str, interval: str = "4h"):
    """Full price+RSI series and PU30 / NU70 divergence pairs. interval: '1d', '4h', '1h', or '15m'.

    Response includes:
      data_status       — FRESH | STALE | INSUFFICIENT_HISTORY | ERROR
      data_updated_at   — ISO timestamp of last successful fetch
      history_limit_note — human-readable provider limit description
    """
    if interval not in ("1d", "4h", "1h", "15m"):
        raise HTTPException(status_code=400, detail=f"Unsupported interval: {interval}")
    try:
        result = get_symbol_chart_data(symbol.upper(), interval=interval, enrich=True)
        if result is None:
            raise HTTPException(status_code=404, detail=f"No data for {symbol}")
        # Ensure data quality fields are always present at top level
        response_data = dict(result)
        response_data.setdefault("data_status", "UNKNOWN")
        response_data.setdefault("data_updated_at", None)
        response_data.setdefault("history_limit_note", "")
        _cache(response, DETAIL_CACHE, "success")
        return {"status": "success", "data": response_data}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/api/scan/most-rsi")
def scan_most_rsi(response: Response, interval: str = "1h"):
    """
    MOSTRSI (14, close, VAR 5, 9) Bull/Bear scanner.
    Kıvanç Özbilgiç / Anıl Özekşi TradingView formülü.
    interval: "1h" (varsayılan - TradingView 1s) veya "1d".
    """
    if interval not in ("1d", "1h"):
        raise HTTPException(status_code=400, detail=f"Unsupported interval: {interval}")
    try:
        result = _run_coalesced(
            ("most_rsi", interval, tuple(BIST100_SYMBOLS)),
            lambda: scan_universe_most_rsi(BIST100_SYMBOLS, interval=interval, max_workers=SCAN_MAX_WORKERS),
        )
        _cache(response, SCAN_CACHE, result["status"])
        return {"status": result["status"], "data": result}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/api/scan/most-rsi/{symbol}")
def get_most_rsi_detail(response: Response, symbol: str, interval: str = "1h"):
    """
    Tek bir sembol için tam mum ve MOSTRSI (ExMOV, MOST stop seviyeleri) serisi.
    interval: "1h" veya "1d".
    """
    if interval not in ("1d", "1h"):
        raise HTTPException(status_code=400, detail=f"Unsupported interval: {interval}")
    try:
        result = get_most_rsi_chart_data(symbol.upper(), interval=interval)
        if result is None:
            raise HTTPException(status_code=404, detail=f"No data for {symbol}")
        _cache(response, DETAIL_CACHE, "success")
        return {"status": "success", "data": result}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/api/lab")
def api_lab(
    response: Response,
    mode: str = "impulse",
    symbols: str = "VAKBN,ISCTR,GARAN,AKBNK,YKBNK,THYAO,ASELS,TUPRS",
    interval: str = "1h",
    suite: str = "pu30",
    viop_only: str = "false",
):
    result = run_lab_suite(
        mode=mode,
        symbols=symbols,
        interval=interval,
        suite=suite,
        viop_only=viop_only,
        use_cache=True,
    )
    cacheable = mode in ("catalog", "impulse", "longshort", "nu70lab") or (
        mode == "council" and suite != "llm"
    )
    if cacheable and isinstance(result, dict):
        _cache(response, LAB_CACHE, result.get("status", ""))
    return result


def run_lab_suite(
    mode: str = "impulse",
    symbols: str = "VAKBN,ISCTR,GARAN,AKBNK,YKBNK,THYAO,ASELS,TUPRS",
    interval: str = "1h",
    suite: str = "pu30",
    viop_only: str = "false",
    use_cache: bool = False,
):
    """
    Birleşik Araştırma ve Test Laboratuvarı (Lab) API'si:
      - mode="longshort": Semih Hoca kurallarıyla Long / Short VİOP & Spot karar matrisi
      - mode="impulse": PU30 sonrası 1-2 İtki Dalgası anatomisi + Fib Zaman projeksiyonu testbed'i
      - mode="pytest":  Birim ve regresyon test paketini (pytest) çalıştırır ve sonuçları döner
      - mode="journal": Canlı PU30/NU70 sinyal günlüğü (pu30_signal_log.csv) kayıtlarını döner
    """
    cacheable = use_cache and (
        mode in ("impulse", "longshort", "nu70lab")
        or (mode == "council" and suite != "llm")
    )
    if cacheable:
        norm_syms = ",".join(s.strip().upper() for s in (symbols or "").split(",") if s.strip())
        cache_key = ("lab", mode, norm_syms, (interval or "").lower(), (suite or "").lower(), (viop_only or "").lower())
        cached = _lab_cache_get(cache_key)
        if cached is not None:
            return cached

        def _compute_and_store():
            hit = _lab_cache_get(cache_key)
            if hit is not None:
                return hit
            res = run_lab_suite(
                mode=mode,
                symbols=symbols,
                interval=interval,
                suite=suite,
                viop_only=viop_only,
                use_cache=False,
            )
            if isinstance(res, dict) and res.get("status") in ("success", "partial"):
                _lab_cache_set(cache_key, res)
            return res

        return _run_coalesced(cache_key, _compute_and_store)
    import dataclasses
    from pathlib import Path
    import numpy as np
    from python_bot.engine.data.provider import DataStatus, get_default_provider
    from python_bot.engine.signals.rsi_pu30 import (
        MIN_BARS_REQUIRED,
        DEFAULT_PU30_CONFIG,
        SCAN_LIFETIME_BARS,
        SCAN_MIN_GAP_BARS,
        apply_hourly_trust_level,
        detect_rsi_pu30,
        wilder_rsi,
    )
    from python_bot.scripts.testbed_impulse_fib_time import analyze_impulse_and_fib_time

    if mode in ("catalog", "pytest"):
        from python_bot.lab_runner import SUITES, run_test_suite, suite_catalog
        if mode == "catalog":
            return {"status": "success", "suites": suite_catalog()}
        if suite not in SUITES:
            raise HTTPException(status_code=400, detail=f"Bilinmeyen test paketi: {suite}")
        return run_test_suite(suite)

    if mode == "impulse":
        from python_bot.engine.signals.long_short_matrix import detect_oversold_pre_pu30

        if interval not in ("15m", "1h", "4h", "1d"):
            raise HTTPException(status_code=400, detail="Zaman dilimi 15m, 1h, 4h veya 1d olmalı.")
        sym_list = [s.strip().upper() for s in symbols.split(",") if s.strip()]
        provider = get_default_provider()
        if len(sym_list) > 1 and hasattr(provider, "prefetch_ohlcv_batch"):
            try:
                provider.prefetch_ohlcv_batch(sym_list, interval=interval)
            except Exception:
                pass
            if interval in ("1h", "4h", "1d"):
                sub_prefetch = "15m" if interval == "1h" else "1h"
                try:
                    provider.prefetch_ohlcv_batch(sym_list, interval=sub_prefetch)
                except Exception:
                    pass

        cfg = dataclasses.replace(
            DEFAULT_PU30_CONFIG,
            signal_lifetime_bars=SCAN_LIFETIME_BARS.get(interval, 36),
            min_gap_bars=SCAN_MIN_GAP_BARS.get(interval, 8),
        )

        def _process_impulse_symbol(sym: str):
            res = provider.fetch_ohlcv(sym, interval=interval, include_forming_bar=False)
            if res.status != DataStatus.FRESH or res.df is None or len(res.df) < MIN_BARS_REQUIRED:
                status = res.status.value if res.status != DataStatus.FRESH else "INSUFFICIENT_HISTORY"
                return {"symbol": sym, "interval": interval, "has_signal": False, "status": status, "error_message": res.error_message, "bar_count": len(res.df) if res.df is not None else 0}
            sig = detect_rsi_pu30(res.df, cfg, ignore_lifetime=True, interval=interval)
            pre_pu30 = detect_oversold_pre_pu30(res.df, sig, cfg=cfg)
            if not sig:
                return {
                    "symbol": sym,
                    "interval": interval,
                    "has_signal": False,
                    "last_close": round(float(res.df["close"].iloc[-1]), 2),
                    "pre_pu30": pre_pu30,
                }
            if interval in ("1h", "4h", "1d"):
                sub_interval = "15m" if interval == "1h" else "1h"
                sub = provider.fetch_ohlcv(sym, interval=sub_interval, include_forming_bar=False)
                h1_df = sub.df if sub.status == DataStatus.FRESH and sub.df is not None and len(sub.df) >= MIN_BARS_REQUIRED else None
                apply_hourly_trust_level(sig, res.df, h1_df, interval)
            elif interval == "15m":
                apply_hourly_trust_level(sig, res.df, res.df, interval)
            lab_report = analyze_impulse_and_fib_time(res.df, sig)
            return {
                "symbol": sym,
                "interval": interval,
                "has_signal": True,
                "last_close": round(float(res.df["close"].iloc[-1]), 2),
                "bars_since_confirm": sig["bars_since_confirm"],
                "in_live_window": bool(sig["bars_since_confirm"] <= cfg.signal_lifetime_bars),
                "dip1": sig["dip1"],
                "dip2": sig["dip2"],
                "saatlik_seviye": sig.get("saatlik_seviye"),
                "impulse_analysis": lab_report,
                "pre_pu30": pre_pu30,
            }

        if len(sym_list) <= 1:
            items = [_process_impulse_symbol(sym) for sym in sym_list]
        else:
            with ThreadPoolExecutor(max_workers=min(SCAN_MAX_WORKERS, len(sym_list))) as pool:
                items = list(pool.map(_process_impulse_symbol, sym_list))
        return {"status": "success", "mode": "impulse", "interval": interval, "items": items}

    if mode == "journal":
        from python_bot.engine.journal.daily_history import log_pu30_signals, read_signal_journal_rows

        rows = read_signal_journal_rows()
        if suite == "scan" or not rows:
            for itv in ("1d", "4h", "1h"):
                try:
                    res = scan_universe_rsi_pu30(
                        BIST100_SYMBOLS,
                        max_workers=SCAN_MAX_WORKERS,
                        interval=itv,
                        signal_type="all",
                    )
                    if res.get("signals"):
                        log_pu30_signals(res["signals"], interval=itv)
                except Exception:
                    pass
            rows = read_signal_journal_rows()
        rows = rows[-200:][::-1]
        return {"status": "success", "mode": "journal", "count": len(rows), "rows": rows}

    if mode == "longshort":
        from python_bot.engine.signals.long_short_matrix import build_long_short_matrix
        sym_list = [s.strip().upper() for s in symbols.split(",") if s.strip()] if symbols and symbols != "ALL" else None
        itv_list = (interval,) if interval in ("15m", "1h", "4h", "1d") else ("1h", "4h")
        viop_flag = viop_only.lower() in ("true", "1", "yes")
        return build_long_short_matrix(symbols=sym_list, intervals=itv_list, viop_only=viop_flag)

    if mode == "nu70lab":
        from python_bot.engine.signals.long_short_matrix import build_nu70_peak_lab
        sym_list = [s.strip().upper() for s in symbols.split(",") if s.strip()] if symbols and symbols != "ALL" else None
        itv = interval if interval in ("15m", "1h", "4h", "1d") else "1h"
        viop_flag = viop_only.lower() in ("true", "1", "yes")
        return build_nu70_peak_lab(symbols=sym_list, interval=itv, viop_only=viop_flag)

    if mode == "council":
        from python_bot.engine.brain.agentic_council import run_agentic_council
        sym_list = [s.strip().upper() for s in symbols.split(",") if s.strip()]
        provider = get_default_provider()
        if len(sym_list) > 1 and hasattr(provider, "prefetch_ohlcv_batch"):
            try:
                provider.prefetch_ohlcv_batch(sym_list, interval=interval)
            except Exception:
                pass
        if len(sym_list) <= 1:
            results = [run_agentic_council(sym, interval=interval, use_llm=(suite == "llm")) for sym in sym_list]
        else:
            with ThreadPoolExecutor(max_workers=min(6, len(sym_list))) as pool:
                results = list(
                    pool.map(
                        lambda s: run_agentic_council(s, interval=interval, use_llm=(suite == "llm")),
                        sym_list,
                    )
                )
        return {"status": "success", "mode": "council", "interval": interval, "items": results}

    raise HTTPException(status_code=400, detail=f"Unsupported mode: {mode}")


