document.addEventListener('DOMContentLoaded', () => {
    // Gerçek sağlık durumu -- sabit "Online" yazısı yerine /api/health yanıtı.
    function setStatus(id, color, text) {
        const el = document.getElementById(id);
        if (!el) return;
        el.innerHTML = `<span class="dot ${color}"></span> `;
        el.appendChild(document.createTextNode(text));
    }
    function renderWeights(rf) {
        const box = document.getElementById('weights-chart');
        if (!box) return;
        box.innerHTML = '';
        if (!rf || !rf.present || !rf.feature_importances) {
            const p = document.createElement('p');
            p.className = 'disclaimer';
            p.textContent = rf && rf.note
                ? `RF model ağırlıkları: ${rf.note} (ML modelleri yalnızca tam yerel motorda çalışır).`
                : 'Model ağırlıkları alınamadı (backend erişilemiyor veya model eğitilmemiş).';
            box.appendChild(p);
            return;
        }
        rf.feature_importances.forEach(({ feature, importance }) => {
            const pct = (importance * 100).toFixed(2);
            const row = document.createElement('div');
            row.className = 'weight-bar-container';
            row.innerHTML = `<div class="weight-label"><span></span> <span>%${pct}</span></div>
                <div class="weight-bar"><div class="fill" style="width: ${pct}%; background: #00cc88;"></div></div>`;
            row.querySelector('.weight-label span').textContent = feature;
            box.appendChild(row);
        });
        const note = document.createElement('p');
        note.className = 'disclaimer';
        const acc = rf.validation_results && rf.validation_results.selection_accuracy;
        note.textContent = `* ${rf.model_version}, eğitim ${String(rf.training_start).slice(0, 10)} – ${String(rf.training_end).slice(0, 10)}` +
            (acc != null ? `; seçim dönemi doğruluğu %${(acc * 100).toFixed(1)} (3 sınıf, naif taban ~%33).` : '.');
        box.appendChild(note);
    }

    fetch('/api/health').then(r => r.json()).then(h => {
        if (h.status !== 'ok') throw new Error(h.detail || 'Backend erişilemiyor');
        if (h.deployment === 'vercel-lite') {
            setStatus('status-backend', 'green', 'Sinyal motoru: Çevrimiçi (RSI/MOSTRSI)');
            setStatus('status-rf', 'amber', 'RF: bu dağıtımda yok');
            setStatus('status-lstm', 'amber', 'LSTM: bu dağıtımda yok');
            setStatus('status-sentiment', 'amber', 'Haber Analizi: bu dağıtımda yok');
            renderWeights(h.rf_model);
            return;
        }
        setStatus('status-backend', 'green', 'Backend: Çevrimiçi');
        setStatus('status-rf', h.rf_model.present ? 'green' : 'red',
            h.rf_model.present ? `RF Modeli: ${h.rf_model.model_version}` : 'RF Modeli: EĞİTİLMEMİŞ');
        setStatus('status-lstm', h.lstm.usable ? 'green' : 'amber',
            h.lstm.usable ? 'LSTM: Hazır' : (h.lstm.torch_installed ? 'LSTM: Model eğitilmemiş' : 'LSTM: torch kurulu değil'));
        setStatus('status-sentiment', h.sentiment_engine === 'finbert' ? 'green' : 'amber',
            h.sentiment_engine === 'finbert' ? 'Haber Analizi: FinBERT' : 'Haber Analizi: Sözlük (FinBERT yok)');
        renderWeights(h.rf_model);
    }).catch(err => {
        renderWeights(null);
        setStatus('status-backend', 'red', `Backend: Erişilemiyor`);
        ['status-rf', 'status-lstm', 'status-sentiment'].forEach(id => setStatus(id, '', id.replace('status-', '').toUpperCase() + ': bilinmiyor'));
    });

    // Navigation
    const navLinks = document.querySelectorAll('.nav-links a[href^="#"]');
    const sections = document.querySelectorAll('.view-section');

    function showSectionFromHash() {
        const targetId = window.location.hash.slice(1) || 'rsipu30';
        if (targetId === 'dashboard') { window.location.replace('/scanner'); return; }
        const target = Array.from(sections).find(section => section.id === targetId);
        if (!target) return;
        navLinks.forEach(link => link.parentElement.classList.toggle(
            'active', link.getAttribute('href') === `#${targetId}`));
        sections.forEach(section => section.classList.toggle('active', section === target));
    }
    // Native anchors keep browser Back/Forward and direct section links working.
    window.addEventListener('hashchange', showSectionFromHash);
    showSectionFromHash();

    const modals = document.querySelectorAll('.modal');
    modals.forEach(modal => {
        modal.addEventListener('click', event => {
            if (event.target === modal) modal.classList.add('hidden');
        });
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            modals.forEach(modal => modal.classList.add('hidden'));
        }
    });

    // ───────────────────────── RSI PU30 (Ayrı Motor) ─────────────────────────
    // The canonical RSI interface uses its own endpoints
    // (/api/scan/rsi-pu30), own cards, own chart modal. No shared state.
    const rsiPu30ScanBtn = document.getElementById('rsiPu30ScanBtn');
    const rsiPu30Status = document.getElementById('rsiPu30Status');
    const rsiPu30ErrorMsg = document.getElementById('rsiPu30ErrorMsg');
    const rsiPu30Results = document.getElementById('rsiPu30Results');
    const rsiPu30Grid = document.getElementById('rsiPu30Grid');
    const rsiPu30Scanned = document.getElementById('rsiPu30Scanned');
    const rsiPu30Matched = document.getElementById('rsiPu30Matched');
    const rsiPu30Skipped = document.getElementById('rsiPu30Skipped');

    const rsiPu30Modal = document.getElementById('rsiPu30Modal');
    const rsiPu30CloseModal = document.getElementById('rsiPu30CloseModal');
    const rsiPu30ChartTitle = document.getElementById('rsiPu30ChartTitle');
    const rsiPu30SignalInfo = document.getElementById('rsiPu30SignalInfo');
    let rsiPu30PriceChartInst = null;
    let rsiPu30RsiChartInst = null;
    let rsiPu30CandleSeries = null;
    let rsiPu30RsiSeries = null;
    let rsiPu30PriceMarkers = null;
    let rsiPu30RsiMarkers = null;
    let rsiPu30PriceConnector = null;
    let rsiPu30RsiConnector = null;
    let rsiPu30Interval = '4h';
    let rsiPu30Type = 'all';
    let rsiPu30LastData = null;
    let rsiPu30OpenSymbol = null;
    let rsiPu30SearchQuery = '';
    let rsiPu30ConfirmMode = 'all';
    let rsiPu30SortMode = 'confirmed';
    let rsiPu30ViewMode = 'cards';
    let rsiPu30TimerId = null;

    const rsiPu30Confirmed = document.getElementById('rsiPu30Confirmed');
    const rsiPu30StatusText = document.getElementById('rsiPu30StatusText');
    const rsiPu30Search = document.getElementById('rsiPu30Search');
    const rsiPu30Sort = document.getElementById('rsiPu30Sort');
    const rsiPu30ConfirmFilter = document.getElementById('rsiPu30ConfirmFilter');
    const rsiPu30ViewToggle = document.getElementById('rsiPu30ViewToggle');
    const rsiPu30TableWrap = document.getElementById('rsiPu30TableWrap');
    const rsiPu30FibStrip = document.getElementById('rsiPu30FibStrip');

    function getSignalTriggerInfo(s) {
        const isNU = s.type === 'NU70' || s.trend === 'BEAR';
        const lvl = s.saatlik_seviye || {};
        const triggerObj = isNU ? s.guven_kiran_dip : s.guven_tazeleyen_tepe;
        const triggerPrice = (triggerObj && triggerObj.price != null) ? triggerObj.price : lvl.seviye;
        const isTriggered = Boolean(s.tetiklendi || lvl.kirildi);
        return { isNU, lvl, triggerPrice, isTriggered };
    }

    function buildViopHref(s) {
        const { isNU, triggerPrice } = getSignalTriggerInfo(s);
        const side = isNU ? 'SHORT' : 'LONG';
        const entry = triggerPrice != null ? Number(triggerPrice) : Number(s.last_close);
        const p2 = s.tepe2 || s.dip2 || {};
        let stop = s.stop_loss != null && Number.isFinite(Number(s.stop_loss))
            ? Number(s.stop_loss)
            : (p2.price != null ? Number(p2.price) * (isNU ? 1.025 : 0.975) : Number.NaN);
        const params = new URLSearchParams({ symbol: String(s.symbol || ''), side });
        if (Number.isFinite(entry) && entry > 0) params.set('entry', entry.toFixed(2));
        if (Number.isFinite(stop) && stop > 0) params.set('stop', stop.toFixed(2));
        return `/viop-rehber?${params.toString()}#viop-calculator-section`;
    }

    function fmtTR(v, digits = 2) {
        return (v == null || isNaN(v)) ? '-' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }

    if (rsiPu30Search) {
        rsiPu30Search.addEventListener('input', () => {
            rsiPu30SearchQuery = rsiPu30Search.value.trim().toUpperCase();
            if (rsiPu30LastData) renderRsiPu30(rsiPu30LastData);
        });
    }
    if (rsiPu30Sort) {
        rsiPu30Sort.addEventListener('change', () => {
            rsiPu30SortMode = rsiPu30Sort.value;
            if (rsiPu30LastData) renderRsiPu30(rsiPu30LastData);
        });
    }
    if (rsiPu30ConfirmFilter) {
        rsiPu30ConfirmFilter.querySelectorAll('[data-confirm-filter]').forEach((btn) => {
            btn.addEventListener('click', () => {
                rsiPu30ConfirmMode = btn.getAttribute('data-confirm-filter') || 'all';
                rsiPu30ConfirmFilter.querySelectorAll('[data-confirm-filter]').forEach((b) => b.classList.toggle('active', b === btn));
                if (rsiPu30LastData) renderRsiPu30(rsiPu30LastData);
            });
        });
    }
    if (rsiPu30ViewToggle) {
        rsiPu30ViewToggle.querySelectorAll('[data-view]').forEach((btn) => {
            btn.addEventListener('click', () => {
                rsiPu30ViewMode = btn.getAttribute('data-view') || 'cards';
                rsiPu30ViewToggle.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b === btn));
                if (rsiPu30LastData) renderRsiPu30(rsiPu30LastData);
            });
        });
    }

    if (rsiPu30CloseModal) {
        rsiPu30CloseModal.addEventListener('click', () => rsiPu30Modal.classList.add('hidden'));
    }

    const rsiPu30IntervalToggle = document.getElementById('rsiPu30IntervalToggle');
    if (rsiPu30IntervalToggle) {
        rsiPu30IntervalToggle.querySelectorAll('.interval-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const next = btn.getAttribute('data-interval');
                if (next === rsiPu30Interval) return;
                rsiPu30Interval = next;
                rsiPu30IntervalToggle.querySelectorAll('.interval-btn').forEach((b) => b.classList.toggle('active', b === btn));
                if (rsiPu30PriceChartInst) {
                    rsiPu30PriceChartInst.remove();
                    rsiPu30RsiChartInst.remove();
                    rsiPu30PriceChartInst = null;
                    rsiPu30RsiChartInst = null;
                    rsiPu30CandleSeries = null;
                    rsiPu30RsiSeries = null;
                    rsiPu30PriceMarkers = null;
                    rsiPu30RsiMarkers = null;
                    rsiPu30PriceConnector = null;
                    rsiPu30RsiConnector = null;
                }
                rsiPu30Results.classList.add('hidden');
            });
        });
    }

    const rsiPu30TypeToggle = document.getElementById('rsiPu30TypeToggle');
    if (rsiPu30TypeToggle) {
        rsiPu30TypeToggle.querySelectorAll('.interval-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const next = btn.getAttribute('data-type');
                if (next === rsiPu30Type) return;
                rsiPu30Type = next;
                rsiPu30TypeToggle.querySelectorAll('.interval-btn').forEach((b) => b.classList.toggle('active', b === btn));
                if (rsiPu30LastData) {
                    renderRsiPu30(rsiPu30LastData);
                }
            });
        });
    }

    if (rsiPu30ScanBtn) {
        rsiPu30ScanBtn.addEventListener('click', async () => {
            rsiPu30ErrorMsg.classList.add('hidden');
            rsiPu30Results.classList.add('hidden');
            rsiPu30Status.classList.remove('hidden');
            rsiPu30ScanBtn.disabled = true;
            const startedAt = Date.now();
            if (rsiPu30StatusText) {
                rsiPu30StatusText.textContent = 'BIST100 hisseleri analiz ediliyor… (0 sn)';
            }
            if (rsiPu30TimerId) clearInterval(rsiPu30TimerId);
            rsiPu30TimerId = setInterval(() => {
                const sec = Math.floor((Date.now() - startedAt) / 1000);
                if (rsiPu30StatusText) {
                    rsiPu30StatusText.textContent = `BIST100 hisseleri analiz ediliyor… (${sec} sn)`;
                }
            }, 1000);

            try {
                const scanOne = async (itv) => {
                    const response = await fetch(`/api/scan/rsi-pu30?interval=${itv}&signal_type=${rsiPu30Type}`);
                    const text = await response.text();
                    let json;
                    try {
                        json = JSON.parse(text);
                    } catch {
                        throw new Error("Tarama motoru veriyi hazırlıyor veya backend sunucusuna bağlanılamadı.");
                    }
                    if (!response.ok || json.status === 'error' || !json.data) {
                        const firstErr = json.data && json.data.errors && json.data.errors.length ? ` (${json.data.errors[0].error})` : '';
                        throw new Error((json.detail || 'Tarama başarısız: hiçbir hisse taranamadı') + firstErr);
                    }
                    return json;
                };

                if (rsiPu30Interval === 'all') {
                    // Tüm zaman dilimlerini sırayla tara ve tek listede birleştir (sunucuyu yormamak için ardışık).
                    const itvs = ['15m', '1h', '4h', '1d'];
                    const merged = { signals: [], scanned: 0, attempted: 0, errors: [] };
                    const failed = [];
                    for (const itv of itvs) {
                        try {
                            const j = await scanOne(itv);
                            (j.data.signals || []).forEach((s) => merged.signals.push({ ...s, _interval: itv }));
                            merged.scanned = Math.max(merged.scanned, j.data.scanned || 0);
                            merged.attempted = Math.max(merged.attempted, j.data.attempted || 0);
                            (j.data.errors || []).forEach((e) => merged.errors.push({ ...e, symbol: `${e.symbol} (${itv})` }));
                        } catch (err) {
                            failed.push(`${itv}: ${err.message}`);
                        }
                    }
                    if (failed.length === itvs.length) {
                        throw new Error('Tarama başarısız — ' + failed.join(' | '));
                    }
                    const order = { '15m': 0, '1h': 1, '4h': 2, '1d': 3 };
                    merged.signals.sort((a, b) => a.symbol.localeCompare(b.symbol) || order[a._interval] - order[b._interval]);
                    renderRsiPu30(merged);
                    if (failed.length) {
                        rsiPu30ErrorMsg.textContent = `Kısmi tarama (taranamayan zaman dilimi): ${failed.join(' | ')}`;
                        rsiPu30ErrorMsg.classList.remove('hidden');
                    }
                } else {
                    const json = await scanOne(rsiPu30Interval);
                    json.data.signals = (json.data.signals || []).map((s) => ({ ...s, _interval: rsiPu30Interval }));
                    renderRsiPu30(json.data);
                    if (json.status === 'partial') {
                        rsiPu30ErrorMsg.textContent = `Kısmi tarama: ${json.data.scanned}/${json.data.attempted} hisse tarandı.`;
                        rsiPu30ErrorMsg.classList.remove('hidden');
                    }
                }
            } catch (error) {
                rsiPu30ErrorMsg.textContent = error.message;
                rsiPu30ErrorMsg.classList.remove('hidden');
            } finally {
                if (rsiPu30TimerId) { clearInterval(rsiPu30TimerId); rsiPu30TimerId = null; }
                rsiPu30Status.classList.add('hidden');
                rsiPu30ScanBtn.disabled = false;
            }
        });
    }

    function renderRsiPu30(data) {
        if (!data) return;
        rsiPu30LastData = data;
        let baseSignals = (data.signals || []).slice();
        if (rsiPu30Type === 'pu30') {
            baseSignals = baseSignals.filter(s => s.type === 'PU30' || s.trend === 'BULL');
        } else if (rsiPu30Type === 'nu70') {
            baseSignals = baseSignals.filter(s => s.type === 'NU70' || s.trend === 'BEAR');
        }

        const confirmedCount = baseSignals.filter(s => getSignalTriggerInfo(s).isTriggered).length;
        if (rsiPu30Scanned) rsiPu30Scanned.textContent = data.scanned != null ? data.scanned : '—';
        if (rsiPu30Matched) rsiPu30Matched.textContent = baseSignals.length;
        if (rsiPu30Confirmed) rsiPu30Confirmed.textContent = confirmedCount;
        if (rsiPu30Skipped) rsiPu30Skipped.textContent = (!data.errors || data.errors.length === 0) ? '—' : data.errors.map(e => e.symbol).join(', ');

        let signals = baseSignals.slice();
        if (rsiPu30SearchQuery) {
            signals = signals.filter(s => String(s.symbol || '').toUpperCase().includes(rsiPu30SearchQuery));
        }
        if (rsiPu30ConfirmMode === 'confirmed') {
            signals = signals.filter(s => getSignalTriggerInfo(s).isTriggered);
        } else if (rsiPu30ConfirmMode === 'pending') {
            signals = signals.filter(s => !getSignalTriggerInfo(s).isTriggered);
        }

        const getRsiDeltaAbs = (s) => {
            const p1 = s.tepe1 || s.dip1 || {};
            const p2 = s.tepe2 || s.dip2 || {};
            return Math.abs((Number(p2.rsi) || 0) - (Number(p1.rsi) || 0));
        };
        const getMovePct = (s) => {
            const isNU = s.type === 'NU70' || s.trend === 'BEAR';
            return Number(isNU ? s.pullback_pct : s.bounce_pct) || 0;
        };
        signals.sort((a, b) => {
            if (rsiPu30SortMode === 'newest') {
                return (Number(a.bars_since_confirm) || 0) - (Number(b.bars_since_confirm) || 0);
            }
            if (rsiPu30SortMode === 'bounce') {
                return getMovePct(b) - getMovePct(a);
            }
            if (rsiPu30SortMode === 'rsi') {
                return getRsiDeltaAbs(b) - getRsiDeltaAbs(a);
            }
            const ca = getSignalTriggerInfo(a).isTriggered ? 1 : 0;
            const cb = getSignalTriggerInfo(b).isTriggered ? 1 : 0;
            if (cb !== ca) return cb - ca;
            return (Number(a.bars_since_confirm) || 0) - (Number(b.bars_since_confirm) || 0);
        });

        const showTable = rsiPu30ViewMode === 'table' && Boolean(rsiPu30TableWrap);
        rsiPu30Grid.classList.toggle('hidden', showTable);
        if (rsiPu30TableWrap) rsiPu30TableWrap.classList.toggle('hidden', !showTable);

        rsiPu30Grid.innerHTML = '';
        if (rsiPu30TableWrap) rsiPu30TableWrap.innerHTML = '';

        if (signals.length === 0) {
            const emptyHtml = `<p style="color:var(--text-muted); padding:2rem; text-align:center; grid-column:1/-1;">Seçili filtrede (${rsiPu30Interval === 'all' ? 'TÜMÜ' : rsiPu30Interval.toUpperCase()}) sinyal bulunamadı.</p>`;
            if (showTable && rsiPu30TableWrap) rsiPu30TableWrap.innerHTML = emptyHtml;
            else rsiPu30Grid.innerHTML = emptyHtml;
            rsiPu30Results.classList.remove('hidden');
            return;
        }

        if (showTable && rsiPu30TableWrap) {
            const rowsHtml = signals.map((s) => {
                const { isNU, triggerPrice, isTriggered } = getSignalTriggerInfo(s);
                const itvKey = s._interval || rsiPu30Interval;
                const itvLabel = { '15m': '15 dk', '1h': '1 saat', '4h': '4 saat', '1d': 'Günlük' }[itvKey] || String(itvKey).toUpperCase();
                const p1 = s.tepe1 || s.dip1 || {};
                const p2 = s.tepe2 || s.dip2 || {};
                const movePct = isNU ? `-%${fmtTR(s.pullback_pct, 1)}` : `+%${fmtTR(s.bounce_pct, 1)}`;
                const trigLabel = triggerPrice != null
                    ? `${isTriggered ? '✅' : '⏳'} ${fmtTR(triggerPrice)} ₺`
                    : '⏳ Bekleniyor';
                const statusBadge = isTriggered
                    ? `<span class="rsi-pill rsi-pill-ok">✅ ${isNU ? 'GKD Kırıldı' : 'GVT Aşıldı'}</span>`
                    : `<span class="rsi-pill rsi-pill-wait">⏳ Teyit Bekliyor</span>`;
                return `
                    <tr>
                        <td><strong>${s.symbol}</strong></td>
                        <td>${itvLabel} · ${s.bars_since_confirm === 0 ? 'Bu bar' : `${s.bars_since_confirm || 0} bar`}</td>
                        <td><span class="rsi-pill ${isNU ? 'rsi-pill-nu' : 'rsi-pill-pu'}">${isNU ? '🔴 NU70' : '🟢 PU30'}</span></td>
                        <td>${statusBadge}</td>
                        <td><strong>${fmtTR(s.last_close)} ₺</strong></td>
                        <td>${fmtTR(p1.rsi, 1)} → ${fmtTR(p2.rsi, 1)}</td>
                        <td>${trigLabel}</td>
                        <td style="color:${isNU ? '#fda4af' : '#6ee7b7'};font-weight:700;">${movePct}</td>
                        <td>
                            <div style="display:flex;gap:6px;align-items:center;">
                                <button type="button" class="rsi-filter-btn active btn-chart-row" data-symbol="${s.symbol}" data-itv="${itvKey}">Grafik</button>
                                <a class="rsi-viop-btn" style="padding:5px 8px;font-size:11px;border-color:rgba(255,255,255,0.16);background:#1b202b;color:#f1f5f9;" href="/analysis/${encodeURIComponent(s.symbol)}?interval=${encodeURIComponent(itvKey)}">360°</a>
                                <a class="rsi-viop-btn" style="padding:5px 8px;font-size:11px;" href="${buildViopHref(s)}">VİOP</a>
                            </div>
                        </td>
                    </tr>`;
            }).join('');
            rsiPu30TableWrap.innerHTML = `
                <table class="rsi-signal-table">
                    <thead>
                        <tr>
                            <th>Hisse</th>
                            <th>Periyot</th>
                            <th>Yön</th>
                            <th>Teyit</th>
                            <th>Fiyat</th>
                            <th>RSI (1 → 2)</th>
                            <th>GVT / GKD</th>
                            <th>Hareket</th>
                            <th>İşlem</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>`;
            rsiPu30TableWrap.querySelectorAll('.btn-chart-row').forEach((btn) => {
                btn.addEventListener('click', () => openRsiPu30Chart(btn.getAttribute('data-symbol'), btn.getAttribute('data-itv')));
            });
            rsiPu30Results.classList.remove('hidden');
            return;
        }

        signals.forEach((s) => {
            const { isNU, triggerPrice, isTriggered } = getSignalTriggerInfo(s);
            const itvKey = s._interval || rsiPu30Interval;
            const itvLabel = { '15m': '15 dk', '1h': '1 saat', '4h': '4 saat', '1d': 'Günlük' }[itvKey] || String(itvKey).toUpperCase();
            const barsText = s.bars_since_confirm === 0 ? 'Bu bar' : `${s.bars_since_confirm || 0} bar önce`;

            const p1 = s.tepe1 || s.dip1 || {};
            const p2 = s.tepe2 || s.dip2 || {};
            const rsiChange = (Number(p2.rsi) || 0) - (Number(p1.rsi) || 0);
            const rsiChangeText = (rsiChange >= 0 ? '+' : '') + fmtTR(rsiChange, 1);
            const moveText = isNU ? `Düzeltme: -%${fmtTR(s.pullback_pct, 1)}` : `Tepki: +%${fmtTR(s.bounce_pct, 1)}`;
            const is15m = itvKey === '15m';
            const has1hConfirm = Boolean(
                s.cross_tf_confirmed ||
                (s.confluence_tier && !String(s.confluence_tier).includes('TRAP_15M')) ||
                (s.confluence_badge && (String(s.confluence_badge).includes('1S') || String(s.confluence_badge).includes('ÇİFT')))
            );

            const confirmPill = isTriggered
                ? `<span class="rsi-pill rsi-pill-ok">✅ ${isNU ? 'GKD Kırıldı' : 'GVT Aşıldı'}</span>`
                : `<span class="rsi-pill rsi-pill-wait">⏳ ${isNU ? 'GKD' : 'GVT'} Bekliyor</span>`;
            const trapPill = is15m
                ? (has1hConfirm
                    ? `<span class="rsi-pill rsi-pill-ok">1S Onaylı</span>`
                    : `<span class="rsi-pill rsi-pill-trap">⚠️ 15dk Tuzak Riski</span>`)
                : '';

            const summaryOneLine = isNU
                ? (isTriggered
                    ? `Satış teyidi aktif: ${fmtTR(triggerPrice)} ₺ GKD kırıldı. RSI ${fmtTR(p1.rsi, 1)} → ${fmtTR(p2.rsi, 1)} zayıfladı.`
                    : `RSI ${fmtTR(p1.rsi, 1)} → ${fmtTR(p2.rsi, 1)} geriledi; ${triggerPrice != null ? `<strong>${fmtTR(triggerPrice)} ₺</strong> GKD kırılmadan` : 'GKD kırılmadan'} erken satış/şort açma.`)
                : (isTriggered
                    ? `Alış teyidi aktif: ${fmtTR(triggerPrice)} ₺ GVT aşıldı. RSI ${fmtTR(p1.rsi, 1)} → ${fmtTR(p2.rsi, 1)} güçlendi.`
                    : `RSI ${fmtTR(p1.rsi, 1)} → ${fmtTR(p2.rsi, 1)} toparlandı; ${triggerPrice != null ? `<strong>${fmtTR(triggerPrice)} ₺</strong> GVT aşılmadan` : 'GVT aşılmadan'} erken alışa atlama.`);

            const detailParts = [];
            if (s.confluence_badge) detailParts.push(`<p><strong>Uyum:</strong> ${s.confluence_badge}</p>`);
            if (s.strategy_action) detailParts.push(`<p><strong>Strateji Notu:</strong> ${s.strategy_action}</p>`);
            if (s.explanation) detailParts.push(`<p>${s.explanation}</p>`);
            if (is15m && !has1hConfirm) detailParts.push(`<p style="color:#fcd34d;"><strong>⚠️ 15dk Kuralı:</strong> Saatlikte onay yokken öğlene kadar düşüp öğleden sonra yeni zirve yapabilir.</p>`);
            if (s.data_status && String(s.data_status).toUpperCase() === 'STALE') {
                detailParts.push(`<p style="color:#f59e0b;"><strong>Veri Uyarısı:</strong> Güncel değil (${s.data_updated_at ? s.data_updated_at.substring(0, 16) : ''})</p>`);
            }

            const card = document.createElement('div');
            card.className = `rsi-inv-card ${isNU ? 'is-nu70' : 'is-pu30'}${isTriggered ? ' is-confirmed' : ''}`;
            card.innerHTML = `
                <div class="rsi-inv-head">
                    <div class="rsi-inv-title-group">
                        <div class="rsi-inv-symbol-row">
                            <span class="rsi-inv-symbol">${s.symbol}</span>
                            <span class="rsi-pill ${isNU ? 'rsi-pill-nu' : 'rsi-pill-pu'}">${isNU ? '🔴 NU70 SAT' : '🟢 PU30 AL'}</span>
                        </div>
                        <span class="rsi-inv-meta">${itvLabel} · ${barsText}${s.data_updated_at ? ' · ' + s.data_updated_at.substring(0, 16) : ''}</span>
                    </div>
                    <div class="rsi-inv-price-box">
                        <div class="rsi-inv-price">${fmtTR(s.last_close)} ₺</div>
                        <div class="rsi-inv-pct" style="color:${isNU ? '#fda4af' : '#6ee7b7'};">${moveText}</div>
                    </div>
                </div>

                <div class="rsi-inv-badges">
                    ${confirmPill}
                    ${trapPill}
                </div>

                <div class="rsi-inv-metrics">
                    <div class="rsi-inv-metric"><span>${isNU ? '1. Tepe' : '1. Dip'}</span><strong>${fmtTR(p1.price)} ₺</strong></div>
                    <div class="rsi-inv-metric"><span>${isNU ? '2. Tepe' : '2. Dip'}</span><strong>${fmtTR(p2.price)} ₺</strong></div>
                    <div class="rsi-inv-metric"><span>RSI Değişim</span><strong style="color:${isNU ? '#fda4af' : '#6ee7b7'};">${rsiChangeText}</strong></div>
                    <div class="rsi-inv-metric"><span>${isNU ? 'GKD Eşiği' : 'GVT Eşiği'}</span><strong>${triggerPrice != null ? fmtTR(triggerPrice) + ' ₺' : 'Bekleniyor'}</strong></div>
                </div>

                <p class="rsi-inv-summary">${summaryOneLine}</p>

                ${detailParts.length ? `<details class="rsi-card-details"><summary>Detaylı strateji notu &amp; diğer motorlar</summary>${detailParts.join('')}<p style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;"><a href="/impulse-lab?symbol=${encodeURIComponent(s.symbol)}&interval=${encodeURIComponent(itvKey)}" style="color:#fbbf24;text-decoration:underline;">⚡ İtki Hedefleri</a><a href="/mtf-lab.html?symbol=${encodeURIComponent(s.symbol)}" style="color:#38bdf8;text-decoration:underline;">🔀 MTF Lab</a><a href="/agentic-ai?symbol=${encodeURIComponent(s.symbol)}&interval=${encodeURIComponent(itvKey)}" style="color:#a78bfa;text-decoration:underline;">🤖 AI Konseyi</a></p></details>` : ''}

                <div class="rsi-inv-actions" style="grid-template-columns: 1fr auto auto;">
                    <button type="button" class="btn-chart" data-symbol="${s.symbol}">📈 Grafik</button>
                    <a class="rsi-viop-btn" style="border-color:rgba(255,255,255,0.16);background:#1b202b;color:#f1f5f9;" href="/analysis/${encodeURIComponent(s.symbol)}?interval=${encodeURIComponent(itvKey)}">🔎 360°</a>
                    <a class="rsi-viop-btn" href="${buildViopHref(s)}">🧮 VİOP</a>
                </div>
            `;

            const chartBtn = card.querySelector('.btn-chart');
            if (chartBtn) {
                chartBtn.addEventListener('click', () => openRsiPu30Chart(s.symbol, itvKey));
            }
            rsiPu30Grid.appendChild(card);
        });
        rsiPu30Results.classList.remove('hidden');
    }

    function destroyRsiPu30Charts() {
        if (!rsiPu30PriceChartInst) return;
        rsiPu30PriceChartInst.remove();
        rsiPu30RsiChartInst.remove();
        rsiPu30PriceChartInst = null;
        rsiPu30RsiChartInst = null;
        rsiPu30CandleSeries = null;
        rsiPu30RsiSeries = null;
        rsiPu30PriceMarkers = null;
        rsiPu30RsiMarkers = null;
        rsiPu30PriceConnector = null;
        rsiPu30RsiConnector = null;
        rsiPu30PriceLines = [];
    }

    let rsiPu30ChartItv = null;

    function ensureRsiPu30Charts(itv) {
        // 'Tümü' modunda grafik zaman dilimi karttan gelir; saat gösterimi değişirse grafikleri yeniden kur.
        const chartItv = itv || rsiPu30Interval;
        const nextIntraday = chartItv === '1h' || chartItv === '15m';
        const prevIntraday = rsiPu30ChartItv === '1h' || rsiPu30ChartItv === '15m';
        if (rsiPu30PriceChartInst && rsiPu30ChartItv !== chartItv && (prevIntraday !== nextIntraday)) {
            destroyRsiPu30Charts();
        }
        if (rsiPu30PriceChartInst) { rsiPu30ChartItv = chartItv; return; }
        rsiPu30ChartItv = chartItv;

        // Bars now carry a UTCTimestamp "time" (epoch seconds, BIST-local
        // wall clock treated as UTC -- see _epoch_seconds in rsi_pu30.py) so
        // timeVisible can show real hour-of-day on the 1h timeframe, not
        // just a date.
        const timeVisible = chartItv === '1h' || chartItv === '15m';
        rsiPu30PriceChartInst = LightweightCharts.createChart(document.getElementById('rsiPu30PriceChart'), {
            layout: { background: { type: 'solid', color: '#111b28' }, textColor: '#d1d4dc' },
            grid: { vertLines: { color: '#27384b' }, horzLines: { color: '#27384b' } },
            crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
            timeScale: { borderColor: '#27384b', timeVisible, secondsVisible: false },
            rightPriceScale: { borderColor: '#27384b' },
        });
        rsiPu30CandleSeries = rsiPu30PriceChartInst.addSeries(LightweightCharts.CandlestickSeries, {
            upColor: '#10b981', downColor: '#f43f5e', borderVisible: false, wickUpColor: '#10b981', wickDownColor: '#f43f5e',
        });
        rsiPu30PriceMarkers = LightweightCharts.createSeriesMarkers(rsiPu30CandleSeries, []);

        rsiPu30RsiChartInst = LightweightCharts.createChart(document.getElementById('rsiPu30RsiChart'), {
            layout: { background: { type: 'solid', color: '#111b28' }, textColor: '#d1d4dc' },
            grid: { vertLines: { color: '#27384b' }, horzLines: { color: '#27384b' } },
            crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
            timeScale: { borderColor: '#27384b', timeVisible, secondsVisible: false },
            rightPriceScale: { borderColor: '#27384b' },
        });
        rsiPu30RsiSeries = rsiPu30RsiChartInst.addSeries(LightweightCharts.LineSeries, {
            color: '#a78bfa', lineWidth: 2, lastValueVisible: true, priceLineVisible: false,
        });

        // Sarı RSI Hareketli Ortalaması (SMA 14 - Fotoğraftaki Sarı Sinyal Çizgisi)
        rsiPu30RsiMaSeries = rsiPu30RsiChartInst.addSeries(LightweightCharts.LineSeries, {
            color: '#facc15', lineWidth: 1.5, lastValueVisible: true, priceLineVisible: false,
        });

        // 70, 50, 30 Eşik Çizgileri
        rsiPu30RsiSeries.createPriceLine({ price: 70, color: '#f43f5e', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '70 Aşırı Alım' });
        rsiPu30RsiSeries.createPriceLine({ price: 50, color: '#71717a', lineWidth: 1, lineStyle: 3, axisLabelVisible: false, title: '50 Nötr' });
        rsiPu30RsiSeries.createPriceLine({ price: 30, color: '#10b981', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '30 Aşırı Satım' });

        rsiPu30RsiChartInst.priceScale('right').applyOptions({ scaleMargins: { top: 0.08, bottom: 0.08 } });
        rsiPu30RsiSeries.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) });
        rsiPu30RsiMarkers = LightweightCharts.createSeriesMarkers(rsiPu30RsiSeries, []);

        let syncing = false;
        const syncFrom = (target) => (range) => {
            if (syncing || !range) return;
            syncing = true;
            target.timeScale().setVisibleLogicalRange(range);
            syncing = false;
        };
        rsiPu30PriceChartInst.timeScale().subscribeVisibleLogicalRangeChange(syncFrom(rsiPu30RsiChartInst));
        rsiPu30RsiChartInst.timeScale().subscribeVisibleLogicalRangeChange(syncFrom(rsiPu30PriceChartInst));

        // Crosshair move fires synchronously inside setData() when the mouse is
        // over a pane. If the other pane has no point at that time yet (still
        // empty while loading, or RSI warm-up bars), setCrosshairPosition throws
        // "Value is null", which would abort openRsiPu30Chart mid-render and
        // leave the RSI pane and all divergence lines undrawn.
        const syncCrosshair = (targetChart, targetSeries) => (param) => {
            try {
                if (param.time) targetChart.setCrosshairPosition(0, param.time, targetSeries);
                else targetChart.clearCrosshairPosition();
            } catch (e) {
                targetChart.clearCrosshairPosition();
            }
        };
        rsiPu30PriceChartInst.subscribeCrosshairMove(syncCrosshair(rsiPu30RsiChartInst, rsiPu30RsiSeries));
        rsiPu30RsiChartInst.subscribeCrosshairMove(syncCrosshair(rsiPu30PriceChartInst, rsiPu30CandleSeries));
    }

    let rsiPu30PriceLines = [];

    async function openRsiPu30Chart(symbol, itv) {
        itv = itv || rsiPu30Interval;
        rsiPu30OpenSymbol = symbol;
        const intervalLabel = itv === '15m'
            ? '15 Dakikalık (15dk)'
            : (itv === '1h' ? '1 Saatlik (1s)' : (itv === '4h' ? '4 Saatlik (4s)' : 'Günlük (1g)'));
        rsiPu30ChartTitle.textContent = `${symbol} — Semih Ersoy Uyumsuzluk & Formasyon Çizgileri (${intervalLabel})`;
        rsiPu30SignalInfo.innerHTML = '<p style="color:var(--text-muted);">Yükleniyor...</p>';
        if (rsiPu30FibStrip) { rsiPu30FibStrip.innerHTML = ''; rsiPu30FibStrip.classList.add('hidden'); }
        rsiPu30Modal.classList.remove('hidden');
        const modalContent = rsiPu30Modal.querySelector('.modal-content') || rsiPu30Modal;
        let legendEl = rsiPu30Modal.querySelector('[data-rsi-legend]');
        if (!legendEl && modalContent) {
            legendEl = document.createElement('div');
            legendEl.setAttribute('data-rsi-legend', '1');
            legendEl.className = 'rsi-chart-legend';
            legendEl.style.cssText = 'margin-top:0.75rem;padding:0.55rem 0.85rem;border-radius:10px;border:1px solid rgba(51,65,85,0.75);background:rgba(15,23,42,0.85);font-size:0.76rem;color:#cbd5e1;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.6rem;';
            modalContent.appendChild(legendEl);
        }
        if (legendEl) {
            legendEl.innerHTML = `<span><strong>Renk Lejantı:</strong> 🔵 Mavi: PU30/NU70 · 🟢 Yeşil: GVT · 🔴 Kırmızı: GKD &amp; Stop · 🟡 Sarı: RSI SMA(14)</span><span style="display:flex;flex-wrap:wrap;gap:10px;"><a href="/analysis/${encodeURIComponent(symbol)}?interval=${encodeURIComponent(itv)}" style="color:#f8fafc;font-weight:700;text-decoration:underline;white-space:nowrap;">🔎 360° Analiz</a><a href="/impulse-lab?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(itv)}" style="color:#fbbf24;font-weight:700;text-decoration:underline;white-space:nowrap;">⚡ İtki</a><a href="/mtf-lab.html?symbol=${encodeURIComponent(symbol)}" style="color:#38bdf8;font-weight:700;text-decoration:underline;white-space:nowrap;">🔀 MTF</a><a href="/agentic-ai?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(itv)}" style="color:#a78bfa;font-weight:700;text-decoration:underline;white-space:nowrap;">🤖 Konsey</a><a href="/viop-rehber?symbol=${encodeURIComponent(symbol)}#viop-calculator-section" style="color:#00d09c;font-weight:700;text-decoration:underline;white-space:nowrap;">🧮 VİOP</a></span>`;
        }
        ensureRsiPu30Charts(itv);

        // Önceki yatay seviye çizgilerini temizle
        if (rsiPu30PriceLines.length > 0) {
            rsiPu30PriceLines.forEach(pl => {
                try { rsiPu30CandleSeries.removePriceLine(pl); } catch (e) {}
            });
            rsiPu30PriceLines = [];
        }

        if (rsiPu30PriceConnector) { rsiPu30PriceChartInst.removeSeries(rsiPu30PriceConnector); rsiPu30PriceConnector = null; }
        if (rsiPu30RsiConnector) { rsiPu30RsiChartInst.removeSeries(rsiPu30RsiConnector); rsiPu30RsiConnector = null; }
        rsiPu30PriceMarkers.setMarkers([]);
        rsiPu30RsiMarkers.setMarkers([]);

        try {
            const res = await fetch(`/api/scan/rsi-pu30/${symbol}?interval=${itv}`);
            const json = await res.json();
            if (json.status !== 'success' || !json.data) throw new Error(json.detail || 'Veri alınamadı');
            const detail = json.data;

            const cData = detail.bars.map(b => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close }));
            const rData = detail.bars.filter(b => b.rsi != null).map(b => ({ time: b.time, value: b.rsi }));
            const rMaData = detail.bars.filter(b => b.rsi_sma != null).map(b => ({ time: b.time, value: b.rsi_sma }));

            rsiPu30CandleSeries.setData(cData);
            rsiPu30RsiSeries.setData(rData);
            if (rsiPu30RsiMaSeries) rsiPu30RsiMaSeries.setData(rMaData);

            if (detail.signal && detail.signal.dip1 && detail.signal.dip2) {
                const sig = detail.signal;
                const isNU = sig.type === 'NU70' || sig.trend === 'BEAR';
                const actionColor = isNU ? '#f43f5e' : '#10b981';
                const actionLabel = isNU ? '🔴 NU70 Zirve Düşüşü' : '🟢 PU30 Dip Yükselişi';
                const changeVal = isNU ? `-%${fmtTR(sig.pullback_pct, 1)}` : `+%${fmtTR(sig.bounce_pct, 1)}`;

                let extraInfoHtml = '';
                const lvl = sig.saatlik_seviye || {};
                const waitText = {
                    bekleniyor_yapi: isNU ? 'Zirveyi geçemeyen saatlik tepe bekleniyor' : 'Dibi kıramayan saatlik dip bekleniyor',
                    gecersiz: isNU ? 'Zirve aşıldı: saatlik yapı bozuldu' : '2. dibin altına inildi: saatlik yapı bozuldu',
                    veri_yok: 'Saatlik veri alınamadı',
                }[lvl.durum];
                if (isNU && sig.guven_kiran_dip) {
                    extraInfoHtml = `
                        <div class="target-item" style="border: 1px solid #ef4444; background: rgba(239, 68, 68, 0.12);">
                            <div class="target-label" style="color:#fca5a5;">⚠️ Saatlik Güven Kıran Dip</div>
                            <div class="target-val" style="font-size:1.1rem; color:#ef4444; font-weight:800;">${fmtTR(sig.guven_kiran_dip.price)} ₺</div>
                            <div style="font-size:0.75rem; color:#fca5a5; margin-top:0.3rem;">${lvl.kirildi ? (lvl.fiyat_seviyenin === 'ustunde' ? 'Kırıldı, fiyat şu an yeniden üstünde' : 'KIRILDI: satış / stop') : 'Altında saatlik kapanışta sat / stop'}</div>
                        </div>
                    `;
                } else if (!isNU && sig.guven_tazeleyen_tepe) {
                    extraInfoHtml = `
                        <div class="target-item" style="border: 1px solid #10b981; background: rgba(16, 185, 129, 0.12);">
                            <div class="target-label" style="color:#6ee7b7;">🎯 Saatlik Güven Tazeleyen Tepe</div>
                            <div class="target-val" style="font-size:1.1rem; color:#10b981; font-weight:800;">${fmtTR(sig.guven_tazeleyen_tepe.price)} ₺</div>
                            <div style="font-size:0.75rem; color:#6ee7b7; margin-top:0.3rem;">${lvl.kirildi ? (lvl.fiyat_seviyenin === 'altinda' ? 'Aşıldı, fiyat şu an yeniden altında' : 'AŞILDI: alış teyidi') : 'Üzerinde saatlik kapanışta alış'}</div>
                        </div>
                    `;
                } else if (waitText) {
                    extraInfoHtml = `
                        <div class="target-item" style="border: 1px dashed #64748b;">
                            <div class="target-label">${isNU ? '⚠️ Saatlik Güven Kıran Dip' : '🎯 Saatlik Güven Tazeleyen Tepe'}</div>
                            <div style="font-size:0.85rem; color:var(--text-muted); margin-top:0.3rem;">${waitText}</div>
                        </div>
                    `;
                }

                let nuPlanHtml = '';
                if (isNU && (sig.fractal_profit_plan || sig.fractal_phase_badge || sig.target_1r != null || sig.target_tp1 != null)) {
                    const candleBadge = sig.candle_label && sig.candle_label !== 'Yok'
                        ? ` · <strong>${sig.is_hanging_man ? '🕯️ ' : (sig.is_shooting_star ? '☄️ ' : '')}${sig.candle_label}</strong>`
                        : '';
                    nuPlanHtml = `
                        <div class="target-item" style="grid-column: 1 / -1; border: 1px solid #f43f5e66; background: rgba(244, 63, 94, 0.1);">
                            <div class="target-label" style="color:#fda4af;">
                                ${sig.fractal_phase_badge || '🔴 NU70 Fraktal Planı'}${candleBadge}
                                · 1R Salınım: <strong>${fmtTR(sig.target_1r)} ₺</strong>
                                · 2R Sert Satış: <strong>${fmtTR(sig.target_tp1)} ₺</strong>
                                · İptal Stopu: <strong>${fmtTR(sig.stop_loss)} ₺</strong>
                            </div>
                            ${sig.fractal_profit_plan ? `<div style="font-size:0.8rem; color:#e2e8f0; margin-top:0.35rem; line-height:1.4;">🎯 <strong>Semih Hoca NU70 &amp; Fraktal Kâr Planı:</strong> ${sig.fractal_profit_plan}</div>` : ''}
                        </div>
                    `;
                }

                let prePuHtml = '';
                if (detail.pre_pu30 && detail.pre_pu30.has_oversold_dip1) {
                    prePuHtml = `
                        <div class="target-item" style="grid-column: 1 / -1; border: 1px solid #f59e0b66; background: rgba(245, 158, 11, 0.1);">
                            <div class="target-label" style="color:#fcd34d;">⚠️ ${detail.pre_pu30.badge || 'Aşırı Satım Sonrası 1 Dip Daha Bekleniyor'}</div>
                            <div style="font-size:0.8rem; color:#fef3c7; margin-top:0.35rem; line-height:1.4;"><strong>📌 Semih Hoca Kuralı (En Az 1 Dip Daha):</strong> ${detail.pre_pu30.explanation || ''}</div>
                        </div>
                    `;
                }

                rsiPu30SignalInfo.innerHTML = `
                    <div class="target-item">
                        <div class="target-label">${isNU ? '🟣 1. Zirve (RSI > 70)' : '🔵 1. Dip (RSI < 30)'}</div>
                        <div class="target-val" style="font-size:1rem;">${fmtTR(sig.dip1.price)} ₺ / RSI ${fmtTR(sig.dip1.rsi, 1)}</div>
                        <div style="font-size:0.75rem; color:var(--text-muted); margin-top:0.3rem;">${sig.dip1.date || '-'}</div>
                    </div>
                    <div class="target-item">
                        <div class="target-label">${isNU ? '🟣 2. Zirve (RSI < 70)' : '🟢 2. Dip (RSI > 30)'}</div>
                        <div class="target-val" style="font-size:1rem; color:${actionColor};">${fmtTR(sig.dip2.price)} ₺ / RSI ${fmtTR(sig.dip2.rsi, 1)}</div>
                        <div style="font-size:0.75rem; color:var(--text-muted); margin-top:0.3rem;">${sig.dip2.date || '-'}</div>
                    </div>
                    ${extraInfoHtml}
                    <div class="target-item">
                        <div class="target-label">${actionLabel}</div>
                        <div class="target-val" style="font-size:1rem; color:${actionColor};">${sig.bars_since_confirm || 0} bar önce</div>
                        <div style="font-size:0.75rem; color:var(--accent); margin-top:0.3rem;">${isNU ? 'Düzeltme: ' : 'Tepki: '}${changeVal}</div>
                    </div>
                    ${nuPlanHtml}
                    ${prePuHtml}
                `;

                const d1Time = sig.dip1.time;
                const d2Time = sig.dip2.time;

                if (d1Time && d2Time) {
                    const lineColor = isNU ? '#f43f5e' : '#10b981';
                    const markerShape = isNU ? 'arrowDown' : 'arrowUp';
                    const markerPos = isNU ? 'aboveBar' : 'belowBar';
                    const markerText = isNU ? `NU70 Satış (${fmtTR(sig.dip2.price)} ₺)` : `PU30 Alış (${fmtTR(sig.dip2.price)} ₺)`;

                    // 1. Fiyat Uyumsuzluk Trend Çizgisi (Semih Ersoy TradingView Mavi Trend Çizgisi)
                    // Fiyatta 1. Dip/Tepe ile 2. Dip/Tepe arasına çekilen net doğrusal trend
                    const trendColor = '#3b82f6'; // Semih Ersoy'un TradingView Akbank grafiğindeki canlı mavi trend rengi
                    rsiPu30PriceConnector = rsiPu30PriceChartInst.addSeries(LightweightCharts.LineSeries, {
                        color: trendColor, lineWidth: 3, lineStyle: LightweightCharts.LineStyle.Solid,
                        crosshairMarkerVisible: true, lastValueVisible: false, priceLineVisible: false,
                    });
                    rsiPu30PriceConnector.setData([{ time: d1Time, value: sig.dip1.price }, { time: d2Time, value: sig.dip2.price }]);

                    // 2. Fiyat İşaretçileri (Fotoğraftaki Baloncuklar)
                    rsiPu30PriceMarkers.setMarkers([
                        { time: d1Time, position: markerPos, color: '#a855f7', shape: 'circle', text: `${isNU ? 'Zirve' : '1. Dip'}: ${fmtTR(sig.dip1.price)} ₺` },
                        { time: d2Time, position: markerPos, color: lineColor, shape: markerShape, text: markerText },
                    ]);

                    // 3. Fiyatta Semih Ersoy Yatay Çizgileri (Fotoğraftaki Mor ve Kırmızı Çizgiler)
                    if (isNU) {
                        // Mor Zirve Çizgisi
                        rsiPu30PriceLines.push(rsiPu30CandleSeries.createPriceLine({
                            price: sig.dip1.price,
                            color: '#a855f7',
                            lineWidth: 2,
                            lineStyle: LightweightCharts.LineStyle.Solid,
                            axisLabelVisible: true,
                            title: `🟣 Zirve: ${fmtTR(sig.dip1.price)} ₺`
                        }));
                        // Zirveyi Geçemeyen Tepe Çizgisi
                        rsiPu30PriceLines.push(rsiPu30CandleSeries.createPriceLine({
                            price: sig.dip2.price,
                            color: '#c084fc',
                            lineWidth: 2,
                            lineStyle: LightweightCharts.LineStyle.Dashed,
                            axisLabelVisible: true,
                            title: `🟣 Zirveyi Geçemeyen Tepe: ${fmtTR(sig.dip2.price)} ₺`
                        }));
                        // Kırmızı Güven Kıran Dip Çizgisi!
                        if (sig.guven_kiran_dip) {
                            rsiPu30PriceLines.push(rsiPu30CandleSeries.createPriceLine({
                                price: sig.guven_kiran_dip.price,
                                color: '#ef4444',
                                lineWidth: 3,
                                lineStyle: LightweightCharts.LineStyle.Solid,
                                axisLabelVisible: true,
                                title: `🔴 Güven Kıran Dip: ${fmtTR(sig.guven_kiran_dip.price)} ₺ [SAT/STOP]`
                            }));
                        }
                        if (sig.stop_loss != null && Number.isFinite(sig.stop_loss)) {
                            rsiPu30PriceLines.push(rsiPu30CandleSeries.createPriceLine({
                                price: sig.stop_loss,
                                color: '#fb7185',
                                lineWidth: 1,
                                lineStyle: LightweightCharts.LineStyle.Dashed,
                                axisLabelVisible: true,
                                title: `İptal Stopu (+%2.5): ${fmtTR(sig.stop_loss)} ₺`
                            }));
                        }
                        if (sig.target_1r != null && Number.isFinite(sig.target_1r)) {
                            rsiPu30PriceLines.push(rsiPu30CandleSeries.createPriceLine({
                                price: sig.target_1r,
                                color: '#f59e0b',
                                lineWidth: 2,
                                lineStyle: LightweightCharts.LineStyle.Dotted,
                                axisLabelVisible: true,
                                title: `1R Salınım Hedefi: ${fmtTR(sig.target_1r)} ₺`
                            }));
                        }
                        if (sig.target_tp1 != null && Number.isFinite(sig.target_tp1)) {
                            rsiPu30PriceLines.push(rsiPu30CandleSeries.createPriceLine({
                                price: sig.target_tp1,
                                color: '#f43f5e',
                                lineWidth: 2,
                                lineStyle: LightweightCharts.LineStyle.Dotted,
                                axisLabelVisible: true,
                                title: `2R Sert Satış Hedefi: ${fmtTR(sig.target_tp1)} ₺`
                            }));
                        }
                    } else {
                        // PU30: 1. Dip ve 2. Dip Yatay Çizgileri
                        rsiPu30PriceLines.push(rsiPu30CandleSeries.createPriceLine({
                            price: sig.dip1.price,
                            color: '#06b6d4',
                            lineWidth: 2,
                            lineStyle: LightweightCharts.LineStyle.Solid,
                            axisLabelVisible: true,
                            title: `🔵 1. Dip: ${fmtTR(sig.dip1.price)} ₺`
                        }));
                        rsiPu30PriceLines.push(rsiPu30CandleSeries.createPriceLine({
                            price: sig.dip2.price,
                            color: '#10b981',
                            lineWidth: 2,
                            lineStyle: LightweightCharts.LineStyle.Dashed,
                            axisLabelVisible: true,
                            title: `🟢 2. Dip: ${fmtTR(sig.dip2.price)} ₺`
                        }));
                        // Yeşil Güven Tazeleyen Tepe / Direnç
                        if (sig.guven_tazeleyen_tepe) {
                            rsiPu30PriceLines.push(rsiPu30CandleSeries.createPriceLine({
                                price: sig.guven_tazeleyen_tepe.price,
                                color: '#10b981',
                                lineWidth: 3,
                                lineStyle: LightweightCharts.LineStyle.Solid,
                                axisLabelVisible: true,
                                title: `🎯 Güven Tazeleyen Direnç: ${fmtTR(sig.guven_tazeleyen_tepe.price)} ₺ [ALIŞ]`
                            }));
                        }
                    }

                    // 4. Fibonacci Seviyeleri: mumların üstünde etiket çakışması yaratmaması için
                    // ince kılavuz çizgisi çizilip etiketler grafik altındaki KPI şeridinde gösterilir.
                    if (rsiPu30FibStrip) {
                        if (sig.fibonacci_levels && sig.fibonacci_levels.length > 0) {
                            const fibCards = sig.fibonacci_levels.map(fibo => {
                                const c = fibo.color || (isNU ? '#fda4af' : '#6ee7b7');
                                return `<div class="rsi-fib-pill"><span>${fibo.label}</span><strong style="color:${c};">${fmtTR(fibo.price)} ₺</strong></div>`;
                            }).join('');
                            rsiPu30FibStrip.innerHTML = `<div class="rsi-fib-strip-title">Fibonacci Hedef &amp; Seviye Tablosu (mumları kapatmamak için aşağı taşındı)</div><div class="rsi-fib-grid">${fibCards}</div>`;
                            rsiPu30FibStrip.classList.remove('hidden');
                            sig.fibonacci_levels.forEach(fibo => {
                                rsiPu30PriceLines.push(rsiPu30CandleSeries.createPriceLine({
                                    price: fibo.price,
                                    color: fibo.color || (isNU ? 'rgba(244,63,94,0.45)' : 'rgba(16,185,129,0.45)'),
                                    lineWidth: 1,
                                    lineStyle: LightweightCharts.LineStyle.SparseDotted,
                                    axisLabelVisible: false,
                                    title: ''
                                }));
                            });
                        } else {
                            rsiPu30FibStrip.innerHTML = '';
                            rsiPu30FibStrip.classList.add('hidden');
                        }
                    }

                    // 5. RSI Uyumsuzluk Trend Çizgisi (Semih Ersoy TradingView Mavi Trend Çizgisi)
                    // RSI penceresinde 1. Dip/Tepe RSI ile 2. Dip/Tepe RSI arasına çekilen net doğrusal trend
                    rsiPu30RsiConnector = rsiPu30RsiChartInst.addSeries(LightweightCharts.LineSeries, {
                        color: trendColor, lineWidth: 3, lineStyle: LightweightCharts.LineStyle.Solid,
                        crosshairMarkerVisible: true, lastValueVisible: false, priceLineVisible: false,
                    });
                    rsiPu30RsiConnector.setData([{ time: d1Time, value: sig.dip1.rsi }, { time: d2Time, value: sig.dip2.rsi }]);
                    rsiPu30RsiMarkers.setMarkers([
                        { time: d1Time, position: isNU ? 'above' : 'below', color: '#a855f7', shape: 'circle', text: `RSI ${fmtTR(sig.dip1.rsi, 1)}` },
                        { time: d2Time, position: isNU ? 'above' : 'below', color: trendColor, shape: 'circle', text: `RSI ${fmtTR(sig.dip2.rsi, 1)}` },
                    ]);
                }
            } else if (detail.last_bull) {
                const b = detail.last_bull;
                rsiPu30SignalInfo.innerHTML = `
                    <div class="target-item">
                        <div class="target-label">Son Kırılım</div>
                        <div class="target-val" style="font-size:1rem; color:var(--neon-green);">${fmtTR(b.price)} ₺</div>
                        <div style="font-size:0.75rem; color:var(--text-muted); margin-top:0.3rem;">${b.date || '-'}</div>
                    </div>
                    <div class="target-item">
                        <div class="target-label">MOSTRSI Seviyeleri</div>
                        <div class="target-val" style="font-size:1rem; color:#a78bfa;">VAR ${fmtTR(b.exmov, 1)} / ${fmtTR(b.most, 1)}</div>
                        <div style="font-size:0.75rem; color:var(--text-muted); margin-top:0.3rem;">RSI: ${fmtTR(b.rsi, 1)}</div>
                    </div>
                    <div class="target-item">
                        <div class="target-label">Durum</div>
                        <div class="target-val" style="font-size:1rem; color:var(--neon-green);">BULL AL</div>
                        <div style="font-size:0.75rem; color:var(--text-muted); margin-top:0.3rem;">${b.bars_ago || 0} bar önce</div>
                    </div>
                `;
            } else {
                rsiPu30SignalInfo.innerHTML = detail.pre_pu30 && detail.pre_pu30.has_oversold_dip1
                    ? `<div class="target-item" style="grid-column: 1 / -1; border: 1px solid #f59e0b66; background: rgba(245, 158, 11, 0.1);">
                            <div class="target-label" style="color:#fcd34d;">⚠️ ${detail.pre_pu30.badge || 'Aşırı Satım Sonrası 1 Dip Daha Bekleniyor'}</div>
                            <div style="font-size:0.8rem; color:#fef3c7; margin-top:0.35rem; line-height:1.4;"><strong>📌 Semih Hoca Kuralı (En Az 1 Dip Daha):</strong> ${detail.pre_pu30.explanation || ''}</div>
                       </div>`
                    : '<p style="color:var(--text-muted);">Seçili zaman diliminde sinyal detayı bulunamadı.</p>';
            }

            if (detail.pre_pu30 && detail.pre_pu30.has_oversold_dip1 && detail.pre_pu30.oversold_price != null) {
                rsiPu30PriceLines.push(rsiPu30CandleSeries.createPriceLine({
                    price: Number(detail.pre_pu30.oversold_price),
                    color: '#f59e0b',
                    lineWidth: 2,
                    lineStyle: LightweightCharts.LineStyle.Dashed,
                    axisLabelVisible: true,
                    title: `⚠️ 1. Aşırı Satım Dibi (En Az 1 Dip Daha): ${fmtTR(detail.pre_pu30.oversold_price)} ₺`
                }));
            }

            rsiPu30PriceChartInst.timeScale().fitContent();
            rsiPu30RsiChartInst.timeScale().fitContent();
        } catch (e) {
            rsiPu30SignalInfo.innerHTML = `<p style="color:var(--neon-red);">${e.message}</p>`;
            console.error("RSI PU30 chart load failed", e);
        }
    }
    // Legacy symbol URLs open the original chart rather than a different UI.
    const requestedSymbol = new URLSearchParams(window.location.search).get('symbol')?.trim().toUpperCase();
    if (requestedSymbol && /^[A-Z0-9]{2,12}(?:\.IS)?$/.test(requestedSymbol)) {
        openRsiPu30Chart(requestedSymbol);
    }

});
