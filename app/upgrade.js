/* WorshipPrep v1.3 — 실제 송출 엔진(PR / presList / remState / stageDoc) 완전 통합 모듈 */
(function () {
  'use strict';
  const LS_SNAP = 'wp.up.snapshots.v1';
  const LS_LB = 'wp.up.linebreaks.v1';
  const LS_DESIGN = 'wp.up.designs.v1';
  const LS_MEDIA = 'wp.up.media.v1';
  const CH = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('wp_upgrade_bus') : null;

  const LS_OV_TPL = 'wp_ov_tpl_v1';
  const BUILTIN_OVERLAYS = [
    ['01_프레임_샴페인골드이중선', '01. 프레임 · 샴페인 골드 이중선'],
    ['02_프레임_아이보리미니멀라인', '02. 프레임 · 아이보리 미니멀 라운드'],
    ['03_프레임_코너골드브래킷', '03. 프레임 · 모서리 골드 브래킷'],
    ['04_프레임_아르데코골드코너', '04. 프레임 · 아르데코 골드 코너'],
    ['05_프레임_클래식아치골드', '05. 프레임 · 클래식 성전 아치선'],
    ['06_절기_성탄전야별빛프레임', '06. 절기 · 성탄 별빛 프레임'],
    ['07_절기_에메랄드골드이중선', '07. 절기 · 에메랄드 골드 이중선'],
    ['08_절기_버건디골드성찬라인', '08. 절기 · 버건디 골드 성찬선'],
    ['09_절기_새벽선라이즈상하선', '09. 절기 · 새벽 골드 상하 라인'],
    ['10_절기_딥네이비실버라인', '10. 절기 · 딥네이비 실버 라인'],
    ['11_가독성_시네마틱비네트', '11. 가독성 · 시네마틱 소프트 비네트'],
    ['12_방송_하단자막가독성음영', '12. 방송 · 하단 자막 가독성 그라데이션']
  ];
  const _VALID_OV_IDS = new Set(BUILTIN_OVERLAYS.map(x => x[0]));
  const savedOvTpl = (() => {
    try { const o = JSON.parse(localStorage.getItem(LS_OV_TPL) || 'null'); if (o && typeof o === 'object') return o; } catch (_) {}
    return {};
  })();
  const saveOvTpl = () => {
    try { localStorage.setItem(LS_OV_TPL, JSON.stringify({ id: fx.ovTpl || '', op: fx.ovOp, ratio: fx.ovRatio || 'auto' })); } catch (_) {}
  };
  const resolveOvUrl = (id, use169) => {
    if (!id) return '';
    try {
      return new URL(`templates/overlays_${use169 ? '16x9' : '16x10'}/${encodeURIComponent(id)}.png`, window.location.href).href;
    } catch (_) {
      return `templates/overlays_${use169 ? '16x9' : '16x10'}/${encodeURIComponent(id)}.png`;
    }
  };
  const fx = {
    borderOn: false, borderOp: 0.55,
    bokehOn: false, bokehOp: 0.45,
    ovTpl: (typeof savedOvTpl.id === 'string' && _VALID_OV_IDS.has(savedOvTpl.id)) ? savedOvTpl.id : '',
    ovOp: typeof savedOvTpl.op === 'number' ? savedOvTpl.op : 0.9,
    ovRatio: typeof savedOvTpl.ratio === 'string' ? savedOvTpl.ratio : 'auto',
    overlay: { on: false, title: '', sermon: '', preacher: '' },
    autoCam: false, emergency: false, timerBar: false,
    svcStart: null, slideStart: null, lastKey: '',
    tab: 'live'
  };

  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtDur(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const p = n => String(n).padStart(2, '0');
    return h > 0 ? `${p(h)}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  }
  function wb() { return window.__wb || null; }
  function PR() { const a = wb(); return (a && a.PR) ? a.PR() : null; }
  function pushStage() {
    const a = wb();
    if (a && a.drawStage) { try { a.drawStage(); } catch (e) {} }
    if (a && a.remPush) { try { a.remPush(true); } catch (e) {} }
    syncBar();
    broadcastState();
  }

  /* ---------- Exposed to index.html real engine ---------- */
  window.__wpTimers = function () {
    return {
      svcSec: fx.svcStart ? (Date.now() - fx.svcStart) / 1000 : 0,
      sldSec: fx.slideStart ? (Date.now() - fx.slideStart) / 1000 : 0
    };
  };

  const LS_LOGO_THUMB = 'wp_logo_thumb_v1';
  const DEFAULT_LOGO_SUB = '잠시 후 예배가 이어집니다';
  function getLogoCfg() {
    try {
      const o = JSON.parse(localStorage.getItem(LS_LOGO_THUMB) || 'null');
      if (o && typeof o === 'object') {
        if (typeof o.title !== 'string') o.title = '';
        if (typeof o.sub !== 'string') o.sub = DEFAULT_LOGO_SUB;
        return o;
      }
    } catch (e) {}
    return { img: '', fit: 'cover', showText: false, name: '', title: '', sub: DEFAULT_LOGO_SUB };
  }
  function saveLogoCfg(cfg) {
    try {
      localStorage.setItem(LS_LOGO_THUMB, JSON.stringify(cfg));
    } catch (e) {
      alert('이미지 용량이 커서 저장하지 못했어요. 더 작은 이미지를 골라 주세요.');
    }
  }
  function buildLogoHTML(isMini) {
    const cfg = getLogoCfg();
    const pn = (typeof cfg.title === 'string') ? cfg.title.trim() : '';
    const subRaw = (typeof cfg.sub === 'string') ? cfg.sub : DEFAULT_LOGO_SUB;
    const subHtml = subRaw.trim() !== ''
      ? esc(subRaw).replace(/\n/g, '<br>')
      : '';
    if (cfg.img) {
      const isContain = cfg.fit === 'contain';
      const hasTxt = !!(pn || subHtml);
      const txtOverlay = (cfg.showText && hasTxt)
        ? `<div style="position:absolute;inset:0;z-index:1;background:linear-gradient(to top,rgba(0,0,0,.72),rgba(0,0,0,.12) 55%,rgba(0,0,0,.25));display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding:${isMini ? '10px' : '6vh 4vw'};text-align:center">` +
            (pn ? `<div style="font-size:${isMini ? '14px' : '5.5vh'};font-weight:800;color:#fff;text-shadow:0 2px 12px rgba(0,0,0,.7)">${esc(pn)}</div>` : '') +
            (subHtml ? `<div style="font-size:${isMini ? '10px' : '2.2vh'};color:#e5e7eb;margin-top:${pn ? (isMini ? '2px' : '8px') : '0'};line-height:1.4;text-shadow:0 1px 8px rgba(0,0,0,.7)">${subHtml}</div>` : '') +
          `</div>`
        : '';
      if (isContain) {
        return `<div style="position:absolute;inset:0;width:100%;height:100%;background:#000;overflow:hidden;z-index:2"><img src="${cfg.img}" alt="예배 썸네일" style="width:100%;height:100%;object-fit:contain;display:block">${txtOverlay}</div>`;
      }
      // 현장 화면 비율의 '꽉 채우기'(.cov .sl: 16:10 비율로 max(100vw, 160vh) 꽉 채움)와 동일하게 렌더링
      return `<div style="position:absolute;inset:0;width:100%;height:100%;background:#000;overflow:hidden;z-index:2;container-type:size;display:grid;place-items:center"><div style="width:100%;height:100%;position:relative;overflow:hidden;flex:none"><img src="${cfg.img}" alt="예배 썸네일" style="width:100%;height:100%;object-fit:fill;display:block"></div>${txtOverlay}</div>`;
    }
    return `<div style="position:absolute;inset:0;width:100%;height:100%;background:#141416;color:#eef0f4;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${isMini ? '4px' : '14px'};padding:10px;text-align:center;z-index:2">${pn ? `<div style="font-size:${isMini ? '16px' : '7vh'};font-weight:800;letter-spacing:.04em;color:#60a5fa">${esc(pn)}</div>` : ''}${subHtml ? `<div style="font-size:${isMini ? '10px' : '2.6vh'};color:#9a9da8;line-height:1.45">${subHtml}</div>` : ''}</div>`;
  }
  function resizeImgDataURL(file, cb) {
    const rd = new FileReader();
    rd.onload = () => {
      const img = new Image();
      img.onload = () => {
        // Support up to 1920x1080 (16:9) and 1920x1200 (16:10 WUXGA) natively
        const maxW = 1920, maxH = 1200;
        let w = img.naturalWidth || maxW, h = img.naturalHeight || maxH;
        const sc = Math.min(1, maxW / w, maxH / h);
        w = Math.round(w * sc); h = Math.round(h * sc);
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        let out = cv.toDataURL('image/jpeg', 0.88);
        if (out.length > 2_400_000) out = cv.toDataURL('image/jpeg', 0.78);
        cb(out);
      };
      img.onerror = () => cb(rd.result);
      img.src = rd.result;
    };
    rd.readAsDataURL(file);
  }

  window.__wpGetLogoCfg = getLogoCfg;
  window.__wpBuildLogoHTML = buildLogoHTML;
  window.__wpBuildMiniStageOverlays = function (w, pr, src) {
    const parts = [];
    const p = pr || {};
    const isStage = (src === 'stage' || src === 'pnow');
    if (isStage) {
      if (fx.borderOn) {
        parts.push(`<div style="position:absolute;inset:0;box-sizing:border-box;border:4px solid rgba(59,130,246,${fx.borderOp});box-shadow:inset 0 0 18px rgba(59,130,246,${(fx.borderOp * 0.6).toFixed(2)});pointer-events:none"></div>`);
      }
      if (fx.bokehOn) {
        let orbs = '';
        for (let i = 0; i < 8; i++) {
          const sz = 14 + (i % 4) * 9;
          orbs += `<div style="position:absolute;border-radius:50%;width:${sz}px;height:${sz}px;left:${(i * 19) % 88}%;top:${(i * 23) % 84}%;background:radial-gradient(circle,rgba(246,239,228,${fx.bokehOp}),rgba(59,130,246,0) 70%);pointer-events:none"></div>`;
        }
        parts.push(`<div style="position:absolute;inset:0;overflow:hidden;pointer-events:none">${orbs}</div>`);
      }
      if (fx.ovTpl) {
        const use169 = fx.ovRatio === '16:9';
        const url = resolveOvUrl(fx.ovTpl, use169);
        parts.push(`<img src="${url}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:fill;opacity:${fx.ovOp};pointer-events:none">`);
      }
      if (fx.overlay && fx.overlay.on && (fx.overlay.title || fx.overlay.sermon || fx.overlay.preacher)) {
        parts.push(`<div style="position:absolute;top:6px;left:6px;background:rgba(11,17,32,.86);color:#eef0f4;border-left:3px solid #ef4444;padding:3px 6px;border-radius:4px;max-width:65%;pointer-events:none;line-height:1.25"><div style="font-size:7px;color:#60a5fa;font-weight:700">${esc(fx.overlay.title)}</div><div style="font-size:9px;font-weight:800">${esc(fx.overlay.sermon)}</div><div style="font-size:7px;color:#9a9da8">${esc(fx.overlay.preacher)}</div></div>`);
      }
      if (p.ticker) {
        parts.push(`<div style="position:absolute;left:0;right:0;bottom:0;background:rgba(11,17,32,.92);color:#fef08a;font-size:9px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-top:2px solid #ef4444;padding:2px 6px;pointer-events:none">${esc(p.ticker)}</div>`);
      }
      if (p.urgent) {
        parts.push(`<div style="position:absolute;left:0;right:0;bottom:0;background:rgba(239,68,68,.96);color:#fff;font-size:10px;font-weight:800;text-align:center;padding:4px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none">${esc(p.urgent)}</div>`);
      }
    }
    // Countdown overlay (stage / pnow / mon / obs)
    const cd = (w && typeof w.cd === 'function') ? w.cd() : null;
    if (cd && cd.on && cd.end) {
      const now = (w && typeof w.nowT === 'function') ? w.nowT() : Date.now();
      const rem = Math.max(0, Math.ceil((cd.end - now) / 1000));
      const mm = String(Math.floor(rem / 60)).padStart(2, '0');
      const ss = String(rem % 60).padStart(2, '0');
      const tStr = `${mm}:${ss}`;
      if (isStage) {
        if (cd.look === 'corner') {
          parts.push(`<div style="position:absolute;right:6px;bottom:6px;background:rgba(11,17,32,.88);color:#fff;border:1px solid rgba(255,255,255,.22);border-radius:6px;padding:3px 7px;font-size:12px;font-weight:800;font-variant-numeric:tabular-nums;pointer-events:none">${tStr}</div>`);
        } else {
          parts.push(`<div style="position:absolute;inset:0;background:rgba(8,10,14,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;pointer-events:none;z-index:8"><div style="font-size:28px;font-weight:900;color:#fff;font-variant-numeric:tabular-nums;letter-spacing:0.04em">${tStr}</div>${cd.msg ? `<div style="font-size:10px;color:#cbd5e1;font-weight:600">${esc(cd.msg)}</div>` : ''}</div>`);
        }
      } else if (src && src.startsWith('mon:') && cd.mon) {
        parts.push(`<div style="position:absolute;right:5px;bottom:5px;background:rgba(11,17,32,.9);color:#fde047;border:1px solid rgba(253,224,71,.35);border-radius:4px;padding:2px 5px;font-size:10px;font-weight:800;font-variant-numeric:tabular-nums;pointer-events:none">${tStr}</div>`);
      } else if ((src === 'obs' || src === 'cast') && cd.obs) {
        parts.push(`<div style="position:absolute;right:5px;bottom:5px;background:rgba(11,17,32,.88);color:#fff;border-radius:4px;padding:2px 6px;font-size:10px;font-weight:800;font-variant-numeric:tabular-nums;pointer-events:none">${tStr}</div>`);
      }
    }
    if (!parts.length) return { key: '', html: '' };
    const joined = parts.join('');
    return { key: 'OV:' + joined.length + ':' + joined.slice(0, 120) + ':' + joined.slice(-60), html: `<div class="wp-mini-ov" style="position:absolute;inset:0;z-index:7;pointer-events:none;overflow:hidden">${joined}</div>` };
  };
  function extractEntryText(entry) {
    if (!entry) return '';
    const s = entry.s || {};
    if (Array.isArray(s.els) && s.els.length) {
      const txt = s.els.filter(x => x && x.k === 't' && x.text).map(x => String(x.text).trim()).filter(Boolean).join('\n');
      if (txt) return txt;
    }
    if (s.rd) return `교독문 ${s.rd[0]}번 (${(s.rd[1] || 0) + 1}장)`;
    if (s.vid) return '영상 슬라이드';
    if (s.bgImg) return (entry.it && entry.it.title) ? `${entry.it.title} (이미지)` : '이미지 슬라이드';
    return '';
  }

  function buildStageOverlayHTML(doc, isCast) {
    const a = wb();
    const pr = PR() || {};
    const parts = [];
    if (fx.borderOn || fx.bokehOn || fx.ovTpl) {
      let fitMode = 'contain';
      try {
        const stWin = (doc && doc.defaultView) || (a && a.stageDoc && a.stageDoc() && a.stageDoc().defaultView) || window;
        if (a && typeof a.stFitMode === 'function') fitMode = a.stFitMode(stWin);
        else {
          const stSet = a && a.settings ? a.settings() : null;
          const sf = (stSet && stSet.stFit) || 'auto';
          if (sf === 'auto') fitMode = (stWin.innerWidth / Math.max(1, stWin.innerHeight)) > 1.7 ? 'r169' : 'contain';
          else fitMode = sf;
        }
      } catch (_) {}
      const effRatio = (fx.ovRatio === '16:9') ? 'r169' : (fx.ovRatio === '16:10' ? 'contain' : fitMode);
      const frameCss = effRatio === 'cover'
        ? 'width:100%;height:100%'
        : (effRatio === 'r169'
          ? 'width:min(100cqw,177.78cqh);aspect-ratio:16/9'
          : 'width:min(100cqw,160cqh);aspect-ratio:16/10');
      const fxInner = [];
      if (fx.borderOn) {
        fxInner.push(`<div style="position:absolute;inset:0;box-sizing:border-box;border:12px solid rgba(59,130,246,${fx.borderOp});box-shadow:inset 0 0 70px rgba(59,130,246,${(fx.borderOp * 0.6).toFixed(2)});animation:wpPulseL 4s ease-in-out infinite"></div>`);
      }
      if (fx.bokehOn) {
        let orbs = '';
        for (let i = 0; i < 10; i++) {
          const sz = 60 + (i % 4) * 38;
          orbs += `<div style="position:absolute;border-radius:50%;width:${sz}px;height:${sz}px;left:${(i * 19) % 92}%;top:${(i * 23) % 90}%;background:radial-gradient(circle,rgba(246,239,228,${fx.bokehOp}),rgba(59,130,246,0) 70%);animation:wpFloatL ${11 + (i % 5) * 2}s linear ${i}s infinite"></div>`;
        }
        fxInner.push(`<div style="position:absolute;inset:0;overflow:hidden">${orbs}</div>`);
      }
      if (fx.ovTpl) {
        const use169 = (effRatio === 'r169');
        const url = isCast
          ? `/tpl/overlays_${use169 ? '16x9' : '16x10'}/${encodeURIComponent(fx.ovTpl)}.png`
          : resolveOvUrl(fx.ovTpl, use169);
        fxInner.push(`<img src="${url}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:fill;opacity:${fx.ovOp};pointer-events:none">`);
      }
      parts.push(`<div style="position:fixed;inset:0;display:grid;place-items:center;container-type:size;overflow:hidden;pointer-events:none"><div style="position:relative;${frameCss};overflow:hidden">${fxInner.join('')}</div></div>`);
    }
    if (fx.overlay.on && (fx.overlay.title || fx.overlay.sermon || fx.overlay.preacher)) {
      parts.push(`<div style="position:fixed;top:3vh;left:3vw;background:rgba(11,17,32,.86);color:#eef0f4;border-left:6px solid #ef4444;padding:10px 18px;border-radius:8px;max-width:48vw"><div style="font-size:1.5vh;color:#60a5fa;font-weight:700">${esc(fx.overlay.title)}</div><div style="font-size:2.6vh;font-weight:800">${esc(fx.overlay.sermon)}</div><div style="font-size:1.6vh;color:#9a9da8">${esc(fx.overlay.preacher)}</div></div>`);
    }
    if (pr.ticker) {
      parts.push(`<div style="position:fixed;left:0;right:0;bottom:0;background:rgba(11,17,32,.92);color:#fef08a;font-size:2.4vh;font-weight:700;overflow:hidden;white-space:nowrap;border-top:4px solid #ef4444;padding:8px 0"><span style="display:inline-block;padding-left:100%;animation:wpScrollL 18s linear infinite">${esc(pr.ticker)}</span></div>`);
    }
    if (pr.urgent) {
      parts.push(`<div style="position:fixed;left:0;right:0;bottom:0;background:rgba(239,68,68,.96);color:#fff;font-size:3vh;font-weight:800;text-align:center;padding:14px 20px;box-shadow:0 -6px 24px rgba(0,0,0,.45)">${esc(pr.urgent)}</div>`);
    }
    return parts.join('');
  }
  window.__wpStageOverlayHTML = function (isCast) { return buildStageOverlayHTML(null, !!isCast); };
  window.__wpSyncPv = () => { if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl(); };
  window.__wpApplyStage = function (doc, st) {
    if (!doc || !doc.body) {
      if (!window.__wpUiRaf) {
        window.__wpUiRaf = requestAnimationFrame(() => {
          window.__wpUiRaf = 0;
          syncBar();
          broadcastState();
          if (typeof window.__wpSyncBadges === 'function') window.__wpSyncBadges();
          if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
        });
      }
      return;
    }
    const pr = PR() || {};
    const host = (doc === document) ? (doc.getElementById('stageHere') || doc.body) : doc.body;
    let layer = doc.getElementById('wpLiveLayer');
    if (!layer) {
      layer = doc.createElement('div');
      layer.id = 'wpLiveLayer';
      layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:99990;overflow:hidden;font-family:"Noto Sans KR","Malgun Gothic",sans-serif';
      host.appendChild(layer);
    } else if (layer.parentNode !== host) {
      host.appendChild(layer);
    }
    if (!doc.getElementById('wpLiveStyle')) {
      const style = doc.createElement('style');
      style.id = 'wpLiveStyle';
      style.textContent =
        '@keyframes wpScrollL{0%{transform:translateX(0)}100%{transform:translateX(-100%)}}' +
        '@keyframes wpFloatL{0%{transform:translateY(20vh) scale(.9);opacity:.2}50%{opacity:.7}100%{transform:translateY(-25vh) scale(1.2);opacity:.1}}' +
        '@keyframes wpPulseL{0%,100%{opacity:.7}50%{opacity:1}}';
      (doc.head || doc.body).appendChild(style);
    }
    const _h = buildStageOverlayHTML(doc, false) + (pr.logo ? buildLogoHTML(false) : '');
    if (layer.__wpH !== _h) { layer.__wpH = _h; layer.innerHTML = _h; }
    if (!window.__wpUiRaf) {
      window.__wpUiRaf = requestAnimationFrame(() => {
        window.__wpUiRaf = 0;
        syncBar();
        broadcastState();
        if (typeof window.__wpSyncBadges === 'function') window.__wpSyncBadges();
        if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
      });
    }
  };
  window.__wpSyncStageOverlay = pushStage;

  function broadcastState() {
    const a = wb(), pr = PR() || {};
    const p = a && a.plan ? a.plan() : null;
    const items = (p && Array.isArray(p.items)) ? p.items.filter(x => !x.skip) : [];
    const curEntry = pr.on ? (pr.override || (pr.list && pr.list[pr.i])) : null;
    const nxtEntry = pr.on && pr.list ? pr.list[pr.i + 1] : null;
    const curIt = curEntry ? curEntry.it : items[0];
    const nxtIt = nxtEntry ? nxtEntry.it : items[1];
    const nm = it => it ? (a && a.itemName ? a.itemName(it) : it.title || '') : '';
    const tm = window.__wpTimers();
    const payload = {
      type: 'state',
      on: !!pr.on, black: !!pr.black,
      rehearsal: !!pr.rehearsal, emergency: fx.emergency,
      logo: !!pr.logo, freeze: !!pr.freeze,
      borderOn: fx.borderOn, borderOp: fx.borderOp,
      bokehOn: fx.bokehOn, bokehOp: fx.bokehOp,
      overlay: fx.overlay,
      svcSec: tm.svcSec, sldSec: tm.sldSec,
      stageMemo: pr.msg || '', urgentText: pr.urgent || '', ticker: pr.ticker || '',
      planName: ($('#planName') && $('#planName').value) || (p && p.name) || '예배 순서',
      curItem: pr.override ? '즉석 송출' : nm(curIt),
      nextItem: nm(nxtIt),
      curText: pr.black ? '' : extractEntryText(curEntry),
      nextText: extractEntryText(nxtEntry),
      slideIdx: pr.on ? (pr.i || 0) : 0,
      slideTotal: pr.on && pr.list ? pr.list.length : 0,
      itemCount: items.length
    };
    if (CH) { try { CH.postMessage(payload); } catch (e) {} }
    if (window.prepApp && typeof window.prepApp.upgradeState === 'function') {
      try { window.prepApp.upgradeState(payload); } catch (e) {}
    }
  }

  /* ---------- Mount Native UI ---------- */
  function mount() {
    if ($('#wpUpBtn')) return;
    const acts = document.querySelector('header .acts');
    if (acts) {
      const btn = document.createElement('button');
      btn.id = 'wpUpBtn'; btn.type = 'button';
      btn.textContent = '방송실 도구';
      btn.title = '멀티뷰 · 사회석 · 3분할 · 긴급문자 · 보더/보케 · 곡정리 · 주보/ProPresenter';
      btn.onclick = openModal;
      const pres = $('#bPres');
      if (pres) acts.insertBefore(btn, pres); else acts.appendChild(btn);
    }

    // #wpUpBar removed per user request

    // Context menu connected to real PR actions
    const ctx = document.createElement('div');
    ctx.id = 'wpCtxMenu';
    ctx.innerHTML =
      '<button data-a="logo">로고 화면 토글</button>' +
      '<button data-a="freeze">화면 멈춤(FREEZE) 토글</button>' +
      '<button data-a="mv">멀티뷰 창 열기</button>' +
      '<button data-a="mc">사회석 프롬프터 열기</button>' +
      '<button data-a="tri">성도석 3분할 열기</button>' +
      '<button data-a="emg">긴급문자 / 티커</button>' +
      '<button data-a="open">방송실 도구 열기</button>';
    document.body.appendChild(ctx);
    ctx.onclick = e => {
      const b = e.target.closest('button[data-a]'); if (!b) return;
      ctx.classList.remove('on');
      const a = b.dataset.a, pr = PR();
      if (a === 'logo' && pr) { pr.logo = !pr.logo; if (pr.logo) pr.black = false; pushStage(); }
      else if (a === 'freeze' && pr) { pr.freeze = !pr.freeze; pushStage(); }
      else if (a === 'mv') openMultiview();
      else if (a === 'mc') openMC();
      else if (a === 'tri') openTriple();
      else if (a === 'emg') { fx.tab = 'live'; openModal(); }
      else openModal();
    };
    document.addEventListener('contextmenu', e => {
      if (e.target && typeof e.target.closest === 'function' && e.target.closest('input,textarea,select,[contenteditable]')) return;
      e.preventDefault();
      ctx.style.left = Math.min(e.clientX, window.innerWidth - 210) + 'px';
      ctx.style.top = Math.min(e.clientY, window.innerHeight - 240) + 'px';
      ctx.classList.add('on');
    });
    document.addEventListener('click', () => ctx.classList.remove('on'));

    const ov = document.createElement('div');
    ov.id = 'wpUpOverlay';
    ov.innerHTML = `
      <div id="wpUpModal" role="dialog" aria-label="방송실 도구">
        <header>
          <h2>방송실 도구</h2>
          <button type="button" id="wpUpClose">닫기 (Esc)</button>
        </header>
        <div class="wp-tabs" id="wpTabs">
          <button data-t="live">송출·메시지·멀티뷰</button>
          <button data-t="design">보더·보케·티커·교회디자인</button>
          <button data-t="song">곡정리·줄배분·절순서</button>
          <button data-t="import">주보·ProPresenter·순서건너뛰기</button>
          <button data-t="media">채널영상·교회자료</button>
          <button data-t="backup">점검·비상세트·스냅샷</button>
        </div>
        <div class="wp-body" id="wpBody"></div>
      </div>`;
    document.body.appendChild(ov);
    $('#wpUpClose').onclick = closeModal;
    ov.onclick = e => { if (e.target === ov) closeModal(); };
    $('#wpTabs').onclick = e => {
      const b = e.target.closest('button[data-t]'); if (!b) return;
      fx.tab = b.dataset.t; renderTab();
    };
    // Escape closing is handled centrally in capture phase (initV190)

    if (CH) CH.onmessage = e => { if (e.data && e.data.type === 'ping') broadcastState(); };

    const bPres = $('#bPres');
    if (bPres) bPres.addEventListener('click', () => {
      if (!fx.svcStart) fx.svcStart = Date.now();
      fx.slideStart = Date.now(); fx.timerBar = true; syncBar();
    });

    setInterval(tick, 1000);
    setInterval(() => { try { saveSnapshot('자동 저장', true); } catch (e) {} }, 180000);
  }

  function syncBar() {
    return; // #wpUpBar removed
    const pr = PR() || {};
    const bar = $('#wpUpBar'); if (!bar) return;
    bar.classList.toggle('on', fx.timerBar || !!pr.rehearsal || fx.emergency || !!pr.logo || !!pr.freeze || !!pr.urgent || !!pr.ticker);
    const mb = $('#wpModeBadge');
    if (mb) {
      if (fx.emergency) { mb.textContent = '비상 송출'; mb.className = 'wp-badge emg'; }
      else if (pr.urgent) { mb.textContent = '긴급문자'; mb.className = 'wp-badge emg'; }
      else if (pr.rehearsal) { mb.textContent = '리허설'; mb.className = 'wp-badge reh'; }
      else { mb.textContent = 'LIVE'; mb.className = 'wp-badge'; }
    }
    const fb = $('#wpFreezeBadge'); if (fb) fb.style.display = pr.freeze ? 'inline-block' : 'none';
    const lb = $('#wpLogoBadge'); if (lb) lb.style.display = pr.logo ? 'inline-block' : 'none';
  }

  function tick() {
    const pr = PR() || {};
    const tm = window.__wpTimers();
    if (fx.svcStart) { const el = $('#wpSvcTime'); if (el) el.textContent = fmtDur(tm.svcSec); }
    const key = pr.on ? `${pr.i}|${pr.on}` : '';
    if (key && key !== fx.lastKey) { fx.lastKey = key; fx.slideStart = Date.now(); }
    if (fx.slideStart) { const el = $('#wpSldTime'); if (el) el.textContent = fmtDur(tm.sldSec); }
    if (pr.on || fx.timerBar) broadcastState();
  }

  function openModal() { const ov = $('#wpUpOverlay'); if (ov) { ov.classList.add('on'); renderTab(); if (typeof window.__wpSyncScrollLock === 'function') window.__wpSyncScrollLock(); } }
  function closeModal() { const ov = $('#wpUpOverlay'); if (ov) ov.classList.remove('on'); if (typeof window.__wpSyncScrollLock === 'function') window.__wpSyncScrollLock(); }

  function openPopup(name, w, h, html) {
    const win = window.open('', name, `width=${w},height=${h}`);
    if (!win) { alert('팝업 창을 열지 못했습니다.'); return; }
    const escScript = '<script>window.addEventListener("keydown",function(e){if(e.key==="Escape"){e.preventDefault();window.close();}});<\/script>';
    const patched = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, escScript + '</body>') : (html + escScript);
    win.document.open(); win.document.write(patched); win.document.close();
    try { win.focus(); } catch (e) {}
  }
  function openMultiview() {
    openPopup('wp_multiview', 1020, 640, `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>WorshipPrep 멀티뷰</title>
<style>*{box-sizing:border-box}body{margin:0;background:#121318;color:#eef0f4;font-family:"Noto Sans KR","Malgun Gothic",sans-serif;padding:16px;display:flex;flex-direction:column;height:100vh;gap:12px}
.top{display:flex;justify-content:space-between;align-items:center;gap:12px}.clk{font-size:18px;font-weight:700;color:#cbd5e1;font-variant-numeric:tabular-nums}
.grid{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1.25fr 0.85fr;gap:12px;flex:1;min-height:0}
.box{background:#1b1c22;border:2px solid #2e3037;border-radius:10px;padding:14px 16px;display:flex;flex-direction:column;min-height:0;overflow:hidden}
.live{border-color:#ef4444}.memo{border-color:#3b82f6}h3{margin:0 0 8px;font-size:12.5px;color:#9a9da8;display:flex;justify-content:space-between}
.big{font-size:28px;font-weight:800;color:#60a5fa;font-variant-numeric:tabular-nums}.sub{font-size:15px;font-weight:700;color:#fff;margin-top:4px}
.txt{margin-top:8px;font-size:16px;line-height:1.45;color:#e2e8f0;white-space:pre-line;overflow:auto;flex:1}</style></head><body>
<div class="top"><div><strong style="font-size:16px">예배 도우미 멀티뷰</strong> <span id="mvPlan" style="color:#9a9da8;margin-left:8px;font-size:13px"></span></div>
<div style="display:flex;align-items:center;gap:10px"><span class="clk" id="mvClk">--:--:--</span><span id="mvMode" style="background:#475569;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:800;color:#fff">대기</span></div></div>
<div class="grid">
  <div class="box live"><h3><span>성도석 · 현재 송출</span><span id="mvCnt">-</span></h3><div class="big" id="mvSvc">00:00</div><div class="sub" id="mvCur">-</div><div class="txt" id="mvCurTxt"></div></div>
  <div class="box"><h3><span>현재 장 경과 · 다음 순서</span><span id="mvNxtLbl">-</span></h3><div class="big" id="mvSld">00:00</div><div class="sub" id="mvNxt" style="color:#cbd5e1">다음: -</div><div class="txt" id="mvNxtTxt" style="color:#94a3b8"></div></div>
  <div class="box memo"><h3>무대 · 사회석 메모</h3><div id="mvMemo" style="font-size:22px;font-weight:700;color:#fde047;overflow:auto">(없음)</div></div>
  <div class="box live"><h3>긴급문자 · 하단 티커</h3><div id="mvEmg" style="font-size:20px;font-weight:700;color:#fca5a5;overflow:auto">(없음)</div></div>
</div>
<script>const fmt=s=>{s=Math.max(0,Math.floor(s||0));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=s%60,p=n=>String(n).padStart(2,'0');return h?p(h)+':'+p(m)+':'+p(r):p(m)+':'+p(r)};
setInterval(()=>{mvClk.textContent=new Date().toTimeString().slice(0,8)},500);mvClk.textContent=new Date().toTimeString().slice(0,8);
const bc=new BroadcastChannel('wp_upgrade_bus');bc.onmessage=e=>{const d=e.data||{};if(d.type==='state'){
mvPlan.textContent=d.planName||'';mvSvc.textContent=fmt(d.svcSec);mvSld.textContent=fmt(d.sldSec);
mvCur.textContent=d.curItem||'-';mvCurTxt.textContent=d.black?'(검은 화면)':(d.logo?'(로고 화면)':(d.curText||''));
mvNxt.textContent='다음: '+(d.nextItem||'-');mvNxtTxt.textContent=d.nextText||'';
mvCnt.textContent=d.slideTotal?((d.slideIdx||0)+1)+' / '+d.slideTotal+'장':'-';
const mt=d.emergency?'비상 송출':(d.black?'검은 화면':(d.logo?'로고':(d.freeze?'멈춤':(d.rehearsal?'리허설':(d.on?'LIVE':'대기')))));
mvMode.textContent=mt;mvMode.style.background=(d.emergency||d.on)?'#ef4444':((d.rehearsal||d.logo||d.freeze)?'#d97706':'#475569');
mvMemo.textContent=d.stageMemo||'(없음)';mvEmg.textContent=d.urgentText||d.ticker||'(없음)';}};bc.postMessage({type:'ping'});<\/script></body></html>`);
  }
  function openMC() {
    openPopup('wp_mc', 1020, 640, `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>사회석 프롬프터</title>
<style>*{box-sizing:border-box}body{margin:0;background:#121318;color:#eef0f4;font-family:"Noto Sans KR","Malgun Gothic",sans-serif;padding:20px 24px;display:flex;flex-direction:column;height:100vh;gap:14px;overflow:hidden}
.top{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #2e3037;padding-bottom:12px;gap:16px}
.times{display:flex;align-items:baseline;gap:18px;flex-wrap:wrap}.clk{font-size:40px;font-weight:800;color:#fff;font-variant-numeric:tabular-nums}.time{font-size:26px;font-weight:800;color:#60a5fa;font-variant-numeric:tabular-nums}.sld{font-size:17px;color:#9a9da8;font-variant-numeric:tabular-nums}
.badge{padding:6px 16px;border-radius:999px;font-weight:800;font-size:17px;background:#475569;color:#fff}
.main{display:grid;grid-template-columns:1.45fr 1fr;gap:14px;flex:1;min-height:0}
.card{background:#1a1c24;border:1.5px solid #2e3037;border-radius:12px;padding:16px 20px;display:flex;flex-direction:column;min-height:0;overflow:hidden}
.card.curc{border-color:#ef4444}.lbl{font-size:13px;font-weight:700;color:#9a9da8;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:12px}.lbl>span:first-child{white-space:nowrap;flex:none}.lbl>span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right}
.cur{font-size:30px;font-weight:800;line-height:1.25;margin-bottom:10px}.lyric{font-size:32px;font-weight:700;line-height:1.42;white-space:pre-line;overflow:auto;flex:1}
.next{font-size:22px;font-weight:600;color:#cbd5e1;white-space:pre-line;overflow:auto;flex:1}
.memo{background:#231f16;border:3px solid #f59e0b;border-radius:12px;padding:14px 18px;font-size:28px;font-weight:800;color:#fde047;min-height:62px}
.memo.empty{background:#181a20;border-color:#2e3037;color:#6b7280;font-size:17px;font-weight:600}</style></head><body>
<div class="top"><div><div id="pName" style="font-size:16px;color:#9a9da8">예배 순서</div>
<div class="times"><span class="clk" id="clk">--:--:--</span><span class="time" id="svcT">예배 00:00</span><span class="sld" id="sldT">현재 장 00:00</span></div></div><span class="badge" id="modeB">대기</span></div>
<div class="main">
  <div class="card curc"><div class="lbl"><span>지금 순서 · 화면</span><span id="cntI">-</span></div><div class="cur" id="curI">대기 중</div><div class="lyric" id="curTxt"></div></div>
  <div class="card"><div class="lbl"><span>다음 순서 · 다음 장</span><span id="nxtI">-</span></div><div class="next" id="nxtTxt"></div></div>
</div>
<div class="memo empty" id="memoB">(무대·사회석 메모 없음)</div>
<script>const fmt=s=>{s=Math.max(0,Math.floor(s||0));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=s%60,p=n=>String(n).padStart(2,'0');return h?p(h)+':'+p(m)+':'+p(r):p(m)+':'+p(r)};
setInterval(()=>{clk.textContent=new Date().toTimeString().slice(0,8)},500);clk.textContent=new Date().toTimeString().slice(0,8);
const bc=new BroadcastChannel('wp_upgrade_bus');bc.onmessage=e=>{const d=e.data||{};if(d.type==='state'){
pName.textContent=d.planName||'예배 순서';svcT.textContent='예배 '+fmt(d.svcSec);sldT.textContent='현재 장 '+fmt(d.sldSec);
curI.textContent=d.curItem||'대기 중';curTxt.textContent=d.black?'(검은 화면)':(d.logo?'(로고 화면)':(d.curText||''));
nxtI.textContent=d.nextItem||'-';nxtTxt.textContent=d.nextText||(d.nextItem?'':'마지막 장입니다');
cntI.textContent=d.slideTotal?((d.slideIdx||0)+1)+' / '+d.slideTotal+'장':'-';
const mm=(d.stageMemo||'').trim();memoB.textContent=mm?('📢 '+mm):'(무대·사회석 메모 없음)';memoB.className='memo'+(mm?'':' empty');
const mt=d.emergency?'비상 송출':(d.black?'검은 화면':(d.logo?'로고 화면':(d.freeze?'화면 멈춤':(d.rehearsal?'리허설':(d.on?'LIVE':'대기')))));
modeB.textContent=mt;modeB.style.background=(d.emergency||d.on)?'#ef4444':((d.rehearsal||d.logo||d.freeze)?'#d97706':'#475569');}};bc.postMessage({type:'ping'});<\/script></body></html>`);
  }
  function openTriple() {
    openPopup('wp_triple', 1140, 440, `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>성도석 3분할 미리보기</title>
<style>*{box-sizing:border-box}body{margin:0;background:#0a0b0e;color:#eef0f4;font-family:"Noto Sans KR","Malgun Gothic",sans-serif;display:grid;grid-template-columns:1fr 1.25fr 1fr;height:100vh;gap:6px;padding:6px}
.pane{background:#1b1c20;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:18px;text-align:center;border:1.5px solid #2e3037;border-radius:10px;overflow:hidden}
.kf{background:repeating-conic-gradient(#1b1c20 0% 25%,#24252a 0% 50%) 50%/20px 20px;border-color:#3b82f6}
.lbl{font-size:12.5px;font-weight:700;color:#9a9da8;margin-bottom:6px}.sub{font-size:14px;color:#60a5fa;font-weight:700;margin-bottom:8px}.txt{font-size:23px;font-weight:700;line-height:1.4;white-space:pre-line;word-break:keep-all}</style></head><body>
<div class="pane"><div class="lbl">좌 화면 (성도석)</div><div class="sub" id="lSub">-</div><div class="txt" id="lTxt">가사 · 카메라</div></div>
<div class="pane kf"><div class="lbl">중앙 화면 (KEY / FILL)</div><div class="sub" id="cSub">투명 자막 영역</div><div class="txt" id="cTxt">투명 자막 영역</div></div>
<div class="pane"><div class="lbl">우 화면 (안내 · 다음)</div><div class="sub" id="rSub">다음 순서</div><div class="txt" id="rTxt">-</div></div>
<script>const bc=new BroadcastChannel('wp_upgrade_bus');bc.onmessage=e=>{const d=e.data||{};if(d.type==='state'){
lSub.textContent=d.curItem||'성도석';lTxt.textContent=d.black?'(검은 화면)':(d.logo?'(로고 화면)':(d.curText||d.curItem||'가사 · 카메라'));
cSub.textContent=d.urgentText?'긴급문자 송출 중':(d.ticker?'하단 티커 송출 중':'투명 자막 영역');
cTxt.textContent=d.urgentText||d.ticker||d.curText||d.curItem||'투명 자막 영역';
rSub.textContent='다음: '+(d.nextItem||'-');rTxt.textContent=d.nextText||(d.nextItem||'마지막 장입니다');}};bc.postMessage({type:'ping'});<\/script></body></html>`);
  }

  function renderTab() {
    document.querySelectorAll('#wpTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === fx.tab));
    const body = $('#wpBody'); if (!body) return;
    body.onclick = null;
    if (fx.tab === 'live') renderLive(body);
    else if (fx.tab === 'design') renderDesign(body);
    else if (fx.tab === 'song') renderSong(body);
    else if (fx.tab === 'import') renderImport(body);
    else if (fx.tab === 'media') renderMedia(body);
    else renderBackup(body);
  }

  function renderLive(body) {
    const pr = PR() || {};
    body.innerHTML = `
      <div class="wp-card">
        <h3>실제 송출 제어 (발표 창 · 송출 PC · 리모컨 즉시 동기화)</h3>
        <div class="wp-row">
          <button class="wp-btn ${pr.logo ? 'warn' : ''}" id="wpLogoBtn">${pr.logo ? '로고 끄기' : '로고 화면'}</button>
          <button class="wp-btn ${pr.freeze ? 'warn' : ''}" id="wpFreezeBtn">${pr.freeze ? '멈춤 풀기' : '화면 멈춤(FREEZE)'}</button>
          <button class="wp-btn ${pr.rehearsal ? 'warn' : ''}" id="wpRehBtn">${pr.rehearsal ? '리허설 종료' : '리허설 모드'}</button>
        </div>
        <div class="wp-row">
          <button class="wp-btn" id="wpOpenMV">멀티뷰 창</button>
          <button class="wp-btn" id="wpOpenMC">사회석 프롬프터</button>
          <button class="wp-btn" id="wpOpenTri">성도석 3분할 미리보기</button>
        </div>
        <div id="wpLanLinks" style="font-size:12px;color:#9a9da8;margin-top:6px"></div>
      </div>
      <div class="wp-card">
        <h3>로고 화면 · 예배 썸네일 설정 (단축키 G)</h3>
        ${(() => {
          const cfg = getLogoCfg();
          const p = wb() && wb().plan ? wb().plan() : null;
          const imgOf = it => (it && Array.isArray(it.images) && it.images.length) ? it.images : ((it && Array.isArray(it.imgs) && it.imgs.length) ? it.imgs : null);
          const imgItems = (p && Array.isArray(p.items)) ? p.items.filter(it => !!imgOf(it)) : [];
          return `
            <div class="wp-row" style="align-items:stretch;gap:12px">
              <div id="wpLogoMiniPv" style="width:180px;aspect-ratio:16/9;background:#101115;border:1px solid #2e3037;border-radius:8px;position:relative;overflow:hidden;flex:none">
                ${buildLogoHTML(true)}
              </div>
              <div style="flex:1;display:flex;flex-direction:column;gap:8px;justify-content:center">
                <div class="wp-row" style="margin:0">
                  <input type="file" id="wpLogoFile" accept="image/*" hidden>
                  <button class="wp-btn pri" id="wpLogoPick">예배 썸네일 이미지 불러오기</button>
                  ${cfg.img ? '<button class="wp-btn" id="wpLogoClr">이미지 지우기</button>' : ''}
                </div>
                ${imgItems.length ? `<div class="wp-row" style="margin:0">
                  <select class="wp-select" id="wpLogoFromPlan" style="max-width:240px">
                    <option value="">예배 순서 이미지에서 가져오기…</option>
                    ${imgItems.map((it, idx) => `<option value="${idx}">${esc(it.title || '이미지')} (${imgOf(it).length}장)</option>`).join('')}
                  </select>
                  <button class="wp-btn" id="wpLogoUsePlan">적용</button>
                </div>` : ''}
                <div class="wp-row" style="margin:0">
                  <label>화면 맞춤
                    <select class="wp-select" id="wpLogoFit" style="padding:4px 8px;font-size:12px">
                      <option value="cover"${cfg.fit !== 'contain' ? ' selected' : ''}>화면 꽉 채우기 (현장 비율)</option>
                      <option value="contain"${cfg.fit === 'contain' ? ' selected' : ''}>원본 비율 유지</option>
                    </select>
                  </label>
                  <label><input type="checkbox" id="wpLogoShowTxt"${cfg.showText ? ' checked' : ''}> 이미지 위 제목·멘트 표시</label>
                </div>
                <div class="wp-row" style="margin:0;gap:6px">
                  <input class="wp-input" id="wpLogoTitleIn" style="flex:1;min-width:140px" placeholder="로고 제목 (비우면 표시 안 함)" value="${esc(cfg.title || '')}">
                  <input class="wp-input" id="wpLogoSubIn" style="flex:1.4;min-width:180px" placeholder="로고 안내 멘트 (비우면 표시 안 함)" value="${esc(typeof cfg.sub === 'string' ? cfg.sub : DEFAULT_LOGO_SUB)}">
                  <button class="wp-btn pri" id="wpLogoTxtSave">적용</button>
                  <button class="wp-btn" id="wpLogoTxtReset" title="기본 멘트로 되돌리기">기본값</button>
                </div>
              </div>
            </div>`;
        })()}
      </div>
      <div class="wp-card">
        <h3>무대 · 사회석 메모 (기존 리모컨·무대 화면·프롬프터와 동일 연동)</h3>
        <div class="wp-row">
          <input class="wp-input" id="wpMemoIn" style="flex:1" placeholder="예: 2절 후렴 한 번 더 반복" value="${esc(pr.msg || '')}">
          <button class="wp-btn warn" id="wpMemoSend">보내기</button>
          <button class="wp-btn" id="wpMemoClr">지우기</button>
        </div>
      </div>
      <div class="wp-card">
        <h3>긴급문자 (실제 성도석 발표 창 · 송출 PC 하단에 송출)</h3>
        <div class="wp-row">
          <input class="wp-input" id="wpEmgIn" style="flex:1" placeholder="예: 흰색 SUV 12가 3456 이동주차 부탁드립니다" value="${esc(pr.urgent || '')}">
          <button class="wp-btn err" id="wpEmgSend">송출</button>
          <button class="wp-btn" id="wpEmgClr">내리기</button>
        </div>
      </div>`;
    if (window.prepApp && typeof window.prepApp.castInfo === 'function') {
      window.prepApp.castInfo().then(ci => {
        const box = $('#wpLanLinks');
        if (!box) return;
        if (ci && ci.on && ci.ips && ci.ips.length) {
          const base = `http://${ci.ips[0].ip}:${ci.port}`;
          box.innerHTML = `태블릿·다른 PC 주소: <code>${esc(base)}/mc</code> (사회석 프롬프터) · <code>${esc(base)}/triple</code> (3분할 미리보기)`;
        } else {
          box.textContent = '※ [다른 PC로 보내기] 또는 [휴대폰 리모컨]을 켜면 태블릿·다른 PC에서도 /mc(사회석 프롬프터)·/triple 주소로 접속할 수 있어요.';
        }
      }).catch(() => {});
    }
    $('#wpLogoBtn').onclick = () => { const p = PR(); if (!p || !p.on) { const a = wb(); if (a && a.toast) a.toast('먼저 [▶ 발표]를 시작해야 로고 화면이 송출됩니다.'); return; } p.logo = !p.logo; if (p.logo) p.black = false; pushStage(); renderLive(body); };
    $('#wpFreezeBtn').onclick = () => { if (PR()) { PR().freeze = !PR().freeze; pushStage(); renderLive(body); } };
    $('#wpRehBtn').onclick = () => { if (PR()) { PR().rehearsal = !PR().rehearsal; pushStage(); renderLive(body); } };
    $('#wpOpenMV').onclick = openMultiview;
    $('#wpOpenMC').onclick = openMC;
    $('#wpOpenTri').onclick = openTriple;
    $('#wpMemoSend').onclick = () => { const a = wb(), p = PR(); if (p) { p.msg = $('#wpMemoIn').value.trim(); const pm = $('#pMsg'); if (pm) pm.value = p.msg; if (a && a.drawMonitors) a.drawMonitors(); if (a && a.msgState) a.msgState(); pushStage(); if (a && a.toast) a.toast(p.msg ? '무대 메모를 보냈어요.' : '무대 메모를 지웠어요.'); } };
    $('#wpMemoClr').onclick = () => { $('#wpMemoIn').value = ''; const a = wb(), p = PR(); if (p) { p.msg = ''; const pm = $('#pMsg'); if (pm) pm.value = ''; if (a && a.drawMonitors) a.drawMonitors(); if (a && a.msgState) a.msgState(); pushStage(); } };
    $('#wpEmgSend').onclick = () => { const a = wb(), p = PR(); if (p) { p.urgent = $('#wpEmgIn').value.trim(); pushStage(); if (a && a.toast) a.toast(p.urgent ? '긴급문자를 송출했어요.' : '긴급문자를 내렸어요.'); } };
    $('#wpEmgClr').onclick = () => { $('#wpEmgIn').value = ''; const p = PR(); if (p) { p.urgent = ''; pushStage(); } };
    const fIn = $('#wpLogoFile');
    if ($('#wpLogoPick') && fIn) {
      $('#wpLogoPick').onclick = () => fIn.click();
      fIn.onchange = () => {
        const f = fIn.files && fIn.files[0]; if (!f) return;
        resizeImgDataURL(f, dataUrl => {
          const c = getLogoCfg(); c.img = dataUrl; c.name = f.name;
          saveLogoCfg(c); pushStage();
          if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
          renderLive(body);
        });
      };
    }
    if ($('#wpLogoClr')) {
      $('#wpLogoClr').onclick = () => {
        const c = getLogoCfg(); c.img = ''; c.name = '';
        saveLogoCfg(c); pushStage();
        if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
        renderLive(body);
      };
    }
    if ($('#wpLogoUsePlan')) {
      $('#wpLogoUsePlan').onclick = () => {
        const idx = $('#wpLogoFromPlan') ? $('#wpLogoFromPlan').value : '';
        if (idx === '') return;
        const p = wb() && wb().plan ? wb().plan() : null;
        const imgOf = it => (it && Array.isArray(it.images) && it.images.length) ? it.images : ((it && Array.isArray(it.imgs) && it.imgs.length) ? it.imgs : null);
        const imgItems = (p && Array.isArray(p.items)) ? p.items.filter(it => !!imgOf(it)) : [];
        const chosen = imgItems[Number(idx)];
        const imgs = imgOf(chosen);
        if (chosen && imgs && imgs[0]) {
          const c = getLogoCfg(); c.img = imgs[0]; c.name = chosen.title || '예배 썸네일';
          saveLogoCfg(c); pushStage();
          if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
          renderLive(body);
          const a = wb(); if (a && a.toast) a.toast(`"${chosen.title || '이미지'}"을(를) 로고 썸네일로 적용했어요.`);
        }
      };
    }
    if ($('#wpLogoFit')) {
      $('#wpLogoFit').onchange = e => {
        const c = getLogoCfg(); c.fit = e.target.value;
        saveLogoCfg(c); pushStage();
        if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
        renderLive(body);
      };
    }
    if ($('#wpLogoShowTxt')) {
      $('#wpLogoShowTxt').onchange = e => {
        const c = getLogoCfg(); c.showText = e.target.checked;
        saveLogoCfg(c); pushStage();
        if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
        renderLive(body);
      };
    }
    const applyLogoText = (rerender) => {
      const c = getLogoCfg();
      const tIn = $('#wpLogoTitleIn'), sIn = $('#wpLogoSubIn');
      if (tIn) c.title = tIn.value;
      if (sIn) c.sub = sIn.value;
      saveLogoCfg(c); pushStage();
      const pv = $('#wpLogoMiniPv');
      if (pv) pv.innerHTML = buildLogoHTML(true);
      if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
      if (rerender) renderLive(body);
    };
    if ($('#wpLogoTxtSave')) {
      $('#wpLogoTxtSave').onclick = () => {
        applyLogoText(false);
        const a = wb(); if (a && a.toast) a.toast('로고 화면 멘트를 적용했어요.');
      };
    }
    if ($('#wpLogoTxtReset')) {
      $('#wpLogoTxtReset').onclick = () => {
        const c = getLogoCfg(); c.title = ''; c.sub = DEFAULT_LOGO_SUB;
        saveLogoCfg(c); pushStage();
        if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
        renderLive(body);
      };
    }
    ['#wpLogoTitleIn', '#wpLogoSubIn'].forEach(sel => {
      const el = $(sel);
      if (!el) return;
      el.oninput = () => applyLogoText(false);
      el.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); applyLogoText(false); } };
    });
  }

  function renderDesign(body) {
    const pr = PR() || {};
    const saved = (() => { try { return JSON.parse(localStorage.getItem(LS_DESIGN) || '[]'); } catch (_) { return []; } })();
    body.innerHTML = `
      <div class="wp-card">
        <h3>보더 · 보케 오버레이 (실제 발표 창 · 송출 PC에 즉시 적용)</h3>
        <div class="wp-row">
          <label><input type="checkbox" id="wpBrdOn" ${fx.borderOn ? 'checked' : ''}> 보더(테두리 빛)</label>
          <input type="range" id="wpBrdOp" min="0.1" max="1" step="0.05" value="${fx.borderOp}">
          <label><input type="checkbox" id="wpBokOn" ${fx.bokehOn ? 'checked' : ''}> 보케(빛망울)</label>
          <input type="range" id="wpBokOp" min="0.1" max="1" step="0.05" value="${fx.bokehOp}">
        </div>
        <div class="wp-row" style="margin-top:8px;align-items:center;flex-wrap:wrap">
          <label>오버레이 템플릿 (${BUILTIN_OVERLAYS.length}종)
            <select class="wp-select" id="wpOvTplSel" style="min-width:210px">
              <option value="">사용 안 함</option>
              ${BUILTIN_OVERLAYS.map(([id, lbl]) => `<option value="${esc(id)}"${fx.ovTpl === id ? ' selected' : ''}>${esc(lbl)}</option>`).join('')}
            </select>
          </label>
          <label>비율
            <select class="wp-select" id="wpOvRatioSel" style="padding:4px 8px;font-size:12px">
              <option value="auto"${fx.ovRatio === 'auto' ? ' selected' : ''}>현장 화면 자동</option>
              <option value="16:10"${fx.ovRatio === '16:10' ? ' selected' : ''}>16:10</option>
              <option value="16:9"${fx.ovRatio === '16:9' ? ' selected' : ''}>16:9</option>
            </select>
          </label>
          <label>투명도 <input type="range" id="wpOvOp" min="0.1" max="1" step="0.05" value="${fx.ovOp}"></label>
          ${fx.ovTpl ? '<button class="wp-btn" id="wpOvTplClr">끄기</button>' : ''}
        </div>
        ${fx.ovTpl ? `<div id="wpOvMiniPv" style="margin-top:8px;width:220px;aspect-ratio:${fx.ovRatio === '16:9' ? '16/9' : '16/10'};background:#10121a;border:1px solid #2e3037;border-radius:8px;position:relative;overflow:hidden"><img src="${resolveOvUrl(fx.ovTpl, fx.ovRatio === '16:9')}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:fill;opacity:${fx.ovOp}"><div style="position:absolute;inset:0;display:grid;place-items:center;font-size:11px;font-weight:700;color:#e5e7eb;pointer-events:none">오버레이 미리보기</div></div>` : ''}
      </div>
      <div class="wp-card">
        <h3>하단 스크롤 티커 & 예배 오버레이 (실제 발표 창 · 송출 PC에 즉시 적용)</h3>
        <div class="wp-row">
          <input class="wp-input" id="wpTickIn" style="flex:1" placeholder="하단에 흐를 교회 소식" value="${esc(pr.ticker || '')}">
          <button class="wp-btn pri" id="wpTickSet">적용</button>
          <button class="wp-btn" id="wpTickClr">끄기</button>
        </div>
        <div class="wp-row">
          <input class="wp-input" id="wpOvT" placeholder="예배 이름" value="${esc(fx.overlay.title)}">
          <input class="wp-input" id="wpOvS" placeholder="설교 제목" value="${esc(fx.overlay.sermon)}">
          <input class="wp-input" id="wpOvP" placeholder="설교자" value="${esc(fx.overlay.preacher)}">
          <button class="wp-btn ${fx.overlay.on ? 'ok' : 'pri'}" id="wpOvTog">${fx.overlay.on ? '오버레이 ON' : '오버레이 켜기'}</button>
        </div>
      </div>
      <div class="wp-card">
        <h3>우리 교회 안내 디자인 저장 · 바로 넣기</h3>
        <div class="wp-row">
          <input class="wp-input" id="wpDsName" placeholder="디자인 이름">
          <input class="wp-input" id="wpDsTitle" placeholder="첫째 줄 (예: 대표기도)">
          <input class="wp-input" id="wpDsSub" placeholder="둘째 줄 (예: 홍길동 장로)">
          <input type="color" id="wpDsBg" value="#1b1c20" title="표시 색">
          <button class="wp-btn pri" id="wpDsSave">저장</button>
        </div>
        <div class="wp-list" id="wpDsList" style="max-height:150px">
          ${saved.length ? saved.map((d, i) => `
            <div class="wp-item">
              <span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${esc(d.bg || '#1b1c20')};border:1px solid #444;flex:none"></span>
              <b>${esc(d.name)}</b>
              <span style="color:#9a9da8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.title || '')}${d.sub ? ' / ' + esc(d.sub) : ''}</span>
              <span style="margin-left:auto;display:inline-flex;gap:4px;flex:none">
                <button class="wp-btn pri" data-ds-add="${i}" style="padding:2px 8px;font-size:11.5px">순서에 넣기</button>
                <button class="wp-btn" data-ds-ov="${i}" style="padding:2px 8px;font-size:11.5px">오버레이</button>
                <button class="wp-btn err" data-ds-del="${i}" style="padding:2px 8px;font-size:11.5px">삭제</button>
              </span>
            </div>`).join('') : '<div style="font-size:12px;color:#9a9da8">저장된 디자인 없음</div>'}
        </div>
      </div>`;
    $('#wpBrdOn').onchange = e => { fx.borderOn = e.target.checked; pushStage(); };
    $('#wpBrdOp').oninput = e => { fx.borderOp = Number(e.target.value); pushStage(); };
    $('#wpBokOn').onchange = e => { fx.bokehOn = e.target.checked; pushStage(); };
    $('#wpBokOp').oninput = e => { fx.bokehOp = Number(e.target.value); pushStage(); };
    if ($('#wpOvTplSel')) $('#wpOvTplSel').onchange = e => { fx.ovTpl = e.target.value; saveOvTpl(); pushStage(); renderDesign(body); const s = $('#wpOvTplSel'); if (s) s.focus(); };
    if ($('#wpOvRatioSel')) $('#wpOvRatioSel').onchange = e => { fx.ovRatio = e.target.value; saveOvTpl(); pushStage(); renderDesign(body); };
    if ($('#wpOvOp')) $('#wpOvOp').oninput = e => { fx.ovOp = Number(e.target.value); saveOvTpl(); pushStage(); const im = $('#wpOvMiniPv img'); if (im) im.style.opacity = fx.ovOp; };
    if ($('#wpOvTplClr')) $('#wpOvTplClr').onclick = () => { fx.ovTpl = ''; saveOvTpl(); pushStage(); renderDesign(body); };
    $('#wpTickSet').onclick = () => { if (PR()) { PR().ticker = $('#wpTickIn').value.trim(); pushStage(); } };
    $('#wpTickClr').onclick = () => { $('#wpTickIn').value = ''; if (PR()) { PR().ticker = ''; pushStage(); } };
    $('#wpOvTog').onclick = () => {
      fx.overlay = { on: !fx.overlay.on, title: $('#wpOvT').value.trim(), sermon: $('#wpOvS').value.trim(), preacher: $('#wpOvP').value.trim() };
      pushStage(); renderDesign(body);
    };
    $('#wpDsSave').onclick = () => {
      const name = $('#wpDsName').value.trim() || $('#wpDsTitle').value.trim() || '새 디자인';
      const arr = (() => { try { return JSON.parse(localStorage.getItem(LS_DESIGN) || '[]'); } catch (_) { return []; } })();
      arr.unshift({ name, title: $('#wpDsTitle').value.trim(), sub: $('#wpDsSub').value.trim(), bg: $('#wpDsBg').value });
      localStorage.setItem(LS_DESIGN, JSON.stringify(arr.slice(0, 30)));
      renderDesign(body);
    };
    const dsList = $('#wpDsList');
    if (dsList) {
      dsList.onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        const arr = (() => { try { return JSON.parse(localStorage.getItem(LS_DESIGN) || '[]'); } catch (_) { return []; } })();
        if (b.dataset.dsDel != null) {
          arr.splice(Number(b.dataset.dsDel), 1);
          localStorage.setItem(LS_DESIGN, JSON.stringify(arr));
          renderDesign(body); return;
        }
        if (b.dataset.dsAdd != null) {
          const d = arr[Number(b.dataset.dsAdd)], api = wb(), p = api && api.plan ? api.plan() : null;
          if (!d || !p || !api.newItem) return;
          const isPrayer = /기도/.test(d.title || d.name || '');
          const it = api.newItem('person', { title: d.title || d.name, line2: d.sub || '', kind: isPrayer ? 'prayer' : 'special' });
          p.items.push(it);
          if (api.save) api.save();
          if (api.selectItem) api.selectItem(it.id);
          else { if (api.renderList) api.renderList(); if (api.renderEdit) api.renderEdit(); }
          if (api.toast) api.toast(`"${d.name}" 항목을 예배 순서에 추가했어요.`);
          return;
        }
        if (b.dataset.dsOv != null) {
          const d = arr[Number(b.dataset.dsOv)]; if (!d) return;
          fx.overlay = { on: true, title: d.name || '', sermon: d.title || '', preacher: d.sub || '' };
          pushStage(); renderDesign(body);
          const api = wb(); if (api && api.toast) api.toast(`"${d.name}" 디자인을 화면 오버레이로 켰어요.`);
        }
      };
    }
  }

  async function cleanLibSongs(expandChorus) {
    const api = wb(); const libObj = api && api.lib ? api.lib() : null;
    if (!libObj || !libObj.lib) return '불러온 찬양곡 목록이 없습니다.';
    let changed = 0, zwsp = 0, expanded = 0;
    const fixes = [['얾매여서','얽매여서'],['함꼐','함께'],['끊어 경배','꿇어 경배'],['죄 용사 하셨네','죄 용서 하셨네'],['올가가서','올라가서'],['결 길로','곁길로'],['힘서 싸워','힘써 싸워'],['호산자','호산나'],['너을 향하여','너를 향하여'],['영과 존귀','영광 존귀'],['알 수없네','알 수 없네']];
    for (const title of Object.keys(libObj.lib)) {
      const s = libObj.lib[title]; if (!s || !Array.isArray(s.slides)) continue;
      const lines = []; let dirty = false;
      for (const sl of s.slides) {
        if (!Array.isArray(sl.lines)) continue;
        sl.lines = sl.lines.map(ln => {
          let cur = String(ln || '');
          if (cur.includes('\u200b')) { cur = cur.replace(/\u200b/g, ''); zwsp++; dirty = true; }
          if (cur.includes('\xa0')) { cur = cur.replace(/\xa0/g, ' '); dirty = true; }
          for (const [o, n] of fixes) if (cur.includes(o)) { cur = cur.replaceAll(o, n); dirty = true; }
          const trimmed = cur.replace(/ +/g, ' ').trim();
          if (trimmed !== cur) dirty = true;
          return trimmed;
        }).filter(ln => ln && ln.toLowerCase() !== 'chorus');
        for (const ln of sl.lines) lines.push(ln);
      }
      if (!lines.length) continue;
      if (expandChorus && lines.some(l => /^후렴\s*:/.test(l))) {
        const verses = []; let cur = []; let chorus = null; let hasAmen = false;
        for (let i = 0; i < lines.length; i++) {
          if (/^후렴\s*:/.test(lines[i])) {
            const cb = [lines[i].replace(/^후렴\s*:\s*/, '')];
            while (i + 1 < lines.length && !/^\d+\./.test(lines[i + 1])) { i++; cb.push(lines[i]); }
            if (cb[cb.length - 1].endsWith(' 아멘')) { hasAmen = true; cb[cb.length - 1] = cb[cb.length - 1].replace(/\s+아멘$/, ''); }
            chorus = cb;
          } else if (/^\d+\./.test(lines[i])) { if (cur.length) verses.push(cur); cur = [lines[i]]; }
          else cur.push(lines[i]);
        }
        if (cur.length) verses.push(cur);
        if (chorus && verses.length >= 2) {
          const out = [];
          verses.forEach((v, idx) => {
            for (let k = 0; k < v.length; k += 2) out.push(v.slice(k, k + 2));
            const cc = chorus.slice();
            if (hasAmen && idx === verses.length - 1) cc[cc.length - 1] += ' 아멘';
            for (let k = 0; k < cc.length; k += 2) out.push(cc.slice(k, k + 2));
          });
          s.slides = out.map(p => ({ type: 'lyric', lines: p, tag: '' }));
          s.src = '# ' + title + '\n' + out.map(p => p.join('\n')).join('\n\n');
          expanded++; dirty = true;
        }
      } else if (dirty) {
        const validSlides = s.slides.filter(sl => sl.lines && sl.lines.length);
        s.slides = validSlides;
        s.src = '# ' + title + '\n' + validSlides.map(sl => sl.lines.join('\n')).join('\n\n');
      }
      if (dirty) changed++;
    }
    if (changed > 0 && api.libSave) {
      await api.libSave();
      if (api.toast) api.toast(`찬양 ${changed}곡을 정리하고 영구 저장했어요.`);
    }
    return `정리 완료 (영구 저장됨): 수정 ${changed}곡 · 숨은 문자 ${zwsp}건 · 후렴 배치 ${expanded}곡`;
  }

  function renderSong(body) {
    const api = wb(); const libObj = api && api.lib ? api.lib() : null;
    const allTitles = libObj && libObj.lib ? Object.keys(libObj.lib) : [];
    const titles = allTitles.slice(0, 800);
    const opts = titles.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
    body.innerHTML = `
      <div class="wp-card">
        <h3>오탈자 · 숨은 문자 · 후렴 · 2줄 배치 자동 정리</h3>
        <div class="wp-row">
          <label><input type="checkbox" id="wpExpChorus" checked> 후렴(:) 각 절 뒤에 배치</label>
          <button class="wp-btn pri" id="wpRunClean">전체 정리 및 저장</button>
        </div>
        <div class="wp-log" id="wpCleanLog">현재 로드된 곡 수: ${allTitles.length}곡 (정리 결과는 앱을 꺼도 유지됩니다)</div>
      </div>
      <div class="wp-card">
        <h3>절 순서 지정 · 실제 곡에 저장</h3>
        <div class="wp-row">
          <select class="wp-select" id="wpSeqSong" style="max-width:260px">${opts}</select>
          <input class="wp-input" id="wpSeqOrder" style="flex:1" value="1, 후렴, 2, 후렴">
          <button class="wp-btn" id="wpSeqGen">미리보기</button>
          <button class="wp-btn pri" id="wpSeqApply">곡에 적용·저장</button>
        </div>
        <div class="wp-log" id="wpSeqOut">곡과 순서를 고른 뒤 미리보기 또는 적용·저장을 눌러주세요.</div>
      </div>
      <div class="wp-card">
        <h3>화면 줄 배분 (28자 이상 긴 줄 단어별 분할 → 실제 슬라이드 반영)</h3>
        <div class="wp-row">
          <select class="wp-select" id="wpLbSong" style="max-width:300px">${opts}</select>
          <button class="wp-btn" id="wpLbLoad">불러오기</button>
        </div>
        <div id="wpLbArea" style="font-size:12px">단어 사이를 클릭하면 실제 곡 슬라이드가 두 줄로 나뉘어 영구 저장됩니다.</div>
      </div>`;
    $('#wpRunClean').onclick = async () => {
      $('#wpCleanLog').textContent = '정리 및 저장 중…';
      $('#wpCleanLog').textContent = await cleanLibSongs($('#wpExpChorus').checked);
    };
    const buildSeqBlocks = (song, orderStr) => {
      const raw = (song.slides && song.slides.length)
        ? song.slides.flatMap(sl => sl.lines || [])
        : String(song.src || '').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
      const map = {}; let cur = '1';
      raw.forEach(ln => {
        const m = ln.match(/^(?:\[)?(\d+)(?:\.|절\])?/);
        if (m && (/^\d+\./.test(ln) || /^\[\d+절\]/.test(ln))) {
          cur = m[1];
          const rest = ln.replace(/^\[\d+절\]\s*/, '').trim();
          if (rest) (map[cur] = map[cur] || []).push(rest);
        } else if (/^(?:\[후렴\]|후렴\s*:?)/.test(ln)) {
          cur = '후렴';
          const rest = ln.replace(/^\[후렴\]\s*/, '').trim();
          if (rest) (map[cur] = map[cur] || []).push(rest);
        } else {
          (map[cur] = map[cur] || []).push(ln);
        }
      });
      const keys = orderStr.split(/[,\s]+/).filter(Boolean);
      const sections = keys.map(k => ({ key: k, lines: map[k] || [] }));
      return sections;
    };
    $('#wpSeqGen').onclick = () => {
      const song = libObj && libObj.lib[$('#wpSeqSong').value]; if (!song) return;
      const secs = buildSeqBlocks(song, $('#wpSeqOrder').value);
      $('#wpSeqOut').textContent = secs.map(x => `[${x.key}]\n${(x.lines.length ? x.lines : ['(해당 절 없음)']).join('\n')}`).join('\n\n');
    };
    $('#wpSeqApply').onclick = async () => {
      const title = $('#wpSeqSong').value;
      const song = libObj && libObj.lib[title]; if (!song) return;
      const secs = buildSeqBlocks(song, $('#wpSeqOrder').value).filter(x => x.lines.length);
      if (!secs.length) { $('#wpSeqOut').textContent = '적용할 절을 찾지 못했습니다. (예: 1, 후렴, 2, 후렴)'; return; }
      const out = [];
      secs.forEach(x => { for (let k = 0; k < x.lines.length; k += 2) out.push(x.lines.slice(k, k + 2)); });
      song.slides = out.map(p => ({ type: 'lyric', lines: p, tag: '' }));
      song.src = '# ' + title + '\n' + out.map(p => p.join('\n')).join('\n\n');
      if (api && api.libSave) await api.libSave();
      $('#wpSeqOut').textContent = `"${title}"에 절 순서를 적용해 영구 저장했습니다. (${out.length}슬라이드)`;
      if (api && api.toast) api.toast(`"${title}" 절 순서를 저장했어요.`);
    };
    $('#wpLbLoad').onclick = () => {
      const t = $('#wpLbSong').value; const song = libObj && libObj.lib[t]; if (!song) return;
      const area = $('#wpLbArea'); const long = [];
      (song.slides || []).forEach((sl, si) => (sl.lines || []).forEach((ln, li) => { if (ln.length >= 28) long.push({ si, li, ln }); }));
      if (!long.length) { area.innerHTML = '<span class="wp-ok">28자 이상 긴 줄이 없습니다.</span>'; return; }
      area.innerHTML = long.map((it, idx) => `<div style="margin-bottom:6px;padding:6px;background:var(--soft);border-radius:6px"><small class="wp-warn">슬라이드 ${it.si + 1} (${it.ln.length}자)</small><div>${it.ln.split(' ').map((w, wi) => `<span class="wp-word" data-i="${idx}" data-w="${wi}">${esc(w)}</span>`).join('')}</div></div>`).join('');
      area.onclick = async e => {
        const sp = e.target.closest('.wp-word'); if (!sp) return;
        const it = long[Number(sp.dataset.i)]; const words = it.ln.split(' '); const wi = Number(sp.dataset.w);
        const a = words.slice(0, wi + 1).join(' '), b = words.slice(wi + 1).join(' '); if (!b) return;
        const sl = song.slides && song.slides[it.si];
        if (sl && Array.isArray(sl.lines)) {
          const pos = sl.lines.indexOf(it.ln);
          if (pos >= 0) {
            sl.lines.splice(pos, 1, a, b);
            song.src = '# ' + t + '\n' + song.slides.map(x => (x.lines || []).join('\n')).join('\n\n');
            if (api && api.libSave) await api.libSave();
          }
        }
        const saved = (() => { try { return JSON.parse(localStorage.getItem(LS_LB) || '{}'); } catch (_) { return {}; } })();
        saved[t + '||' + it.ln] = [a, b]; localStorage.setItem(LS_LB, JSON.stringify(saved));
        sp.parentElement.innerHTML = `<span class="wp-ok">실제 곡에 분할 저장됨:</span> ${esc(a)} <br> ${esc(b)}`;
        if (api && api.toast) api.toast(`"${t}" 줄 배분을 저장했어요.`);
      };
    };
  }

  function parseBulletin(txt) {
    const out = [];
    const lines = String(txt || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    for (const raw of lines) {
      const m = raw.match(/^([^:：\t-]{1,20})\s*[:：]\s*(.+)$/);
      const label = m ? m[1].trim() : '';
      const val = m ? m[2].trim() : raw;
      const low = label.replace(/\s+/g, '');
      if (/찬송/.test(low) || (!label && /^(?:새?찬송가?\s*)?\d{1,3}\s*장/.test(val))) {
        const nm = val.match(/(\d{1,3})/);
        out.push({ kind: 'hymn', label: label || '찬송가', num: nm ? nm[1] : '', val });
      } else if (/교독문/.test(low) || (!label && /^교독문\s*\d{1,3}/.test(val))) {
        const nm = val.match(/(\d{1,3})/);
        out.push({ kind: 'reading', label: label || '교독문', num: nm ? nm[1] : '', val });
      } else if (/성경|본문|말씀봉독/.test(low)) {
        out.push({ kind: 'bible', label: label || '성경봉독', ref: val, val });
      } else if (/기도/.test(low)) {
        out.push({ kind: 'prayer', label: label || '대표기도', name: val, val });
      } else if (/특송|성가대|찬양대|헌금송/.test(low)) {
        const sp = val.split(/\s*[-–—\/|]\s*/);
        out.push({ kind: 'special', label: label || '특송', who: sp[0] || label || '특송', song: sp.slice(1).join(' - '), val });
      } else if (/찬양|경배|복음성가|경배와찬양/.test(low)) {
        val.split(/[,，\/]+/).map(x => x.trim()).filter(Boolean).forEach(s => {
          out.push({ kind: 'song', label: label || '찬양', title: s, val: s });
        });
      } else if (/설교|말씀/.test(low)) {
        const pm = val.match(/^(.*?)\s*[(\[（]\s*([^)\]）]+)\s*[)\]）]\s*$/);
        out.push({ kind: 'sermon', label: label || '설교', title: pm ? pm[1].trim() : val, preacher: pm ? pm[2].trim() : '', val });
      } else if (label) {
        out.push({ kind: 'other', label, val });
      }
    }
    return out;
  }

  function renderImport(body) {
    const api = wb(); const p = api && api.plan ? api.plan() : null;
    const items = p && Array.isArray(p.items) ? p.items : [];
    body.innerHTML = `
      <div class="wp-card">
        <h3>순서 건너뛰기 (실제 presList · Space · 리모컨에 즉시 반영)</h3>
        <div class="wp-list" id="wpExtList">
          ${items.length ? items.map((it, idx) => {
            const nm = api.itemName ? api.itemName(it) : (it.title || '항목 ' + (idx + 1));
            const sk = !!it.skip;
            return `<div class="wp-item ${sk ? 'skip' : ''}"><input type="checkbox" data-idx="${idx}" ${sk ? 'checked' : ''} title="송출 안 함"><span>${idx + 1}. ${esc(nm)}</span><small style="margin-left:auto">${sk ? '송출 안 함' : '송출'}</small></div>`;
          }).join('') : '<div>현재 열린 예배 항목이 없습니다.</div>'}
        </div>
      </div>
      <div class="wp-card">
        <h3>주보 텍스트 붙여넣기 → 예배 순서 자동 채우기</h3>
        <textarea class="wp-textarea" id="wpBullIn" placeholder="예:\n찬양: 은혜, 주님의 사랑\n교독문: 117번\n대표기도: 홍길동 장로\n특송: 성가대 - 내 영혼의 그윽히 깊은 데서\n찬송: 268장\n성경봉독: 요 3:16-18\n설교: 하나님이 세상을 이처럼 사랑하사 (김목사)"></textarea>
        <div class="wp-row" style="margin-top:6px">
          <button class="wp-btn" id="wpBullParse">분석 미리보기</button>
          <button class="wp-btn pri" id="wpBullApply">현재 예배 순서에 자동 반영</button>
        </div>
        <div class="wp-log" id="wpBullOut">주보 내용을 붙여넣고 [분석 미리보기] 또는 [현재 예배 순서에 자동 반영]을 눌러주세요.</div>
      </div>
      <div class="wp-card">
        <h3>ProPresenter / 텍스트 가사 추가 (2줄 자동 정리 · 영구 저장)</h3>
        <div class="wp-row">
          <input class="wp-input" id="wpProTitle" placeholder="곡 제목">
          <button class="wp-btn pri" id="wpProAdd">곡 목록에 저장</button>
          <button class="wp-btn ok" id="wpProAddPlan">저장 + 현재 예배에 넣기</button>
        </div>
        <textarea class="wp-textarea" id="wpProTxt" placeholder="가사를 붙여넣으세요."></textarea>
        <div id="wpProMsg" style="font-size:12px;margin-top:4px"></div>
      </div>`;
    $('#wpExtList').onchange = e => {
      const cb = e.target.closest('input[data-idx]'); if (!cb) return;
      const it = items[Number(cb.dataset.idx)]; if (!it) return;
      it.skip = !!cb.checked;
      if (api.save) api.save();
      if (api.renderList) api.renderList();
      pushStage();
      renderImport(body);
    };
    const kindLabel = { hymn: '찬송가', reading: '교독문', bible: '성경봉독', prayer: '기도', special: '특송', song: '찬양', sermon: '설교', other: '참고' };
    $('#wpBullParse').onclick = () => {
      const parsed = parseBulletin($('#wpBullIn').value);
      if (!parsed.length) { $('#wpBullOut').textContent = '인식된 항목이 없습니다. "항목: 내용" 형식으로 붙여넣어 주세요.'; return; }
      $('#wpBullOut').textContent = parsed.map(x => `[${kindLabel[x.kind] || x.label}] ${x.label} → ${x.val}`).join('\n');
    };
    $('#wpBullApply').onclick = () => {
      const parsed = parseBulletin($('#wpBullIn').value);
      if (!parsed.length) { $('#wpBullOut').textContent = '반영할 항목이 없습니다. 주보 내용을 먼저 붙여넣어 주세요.'; return; }
      if (!p || !Array.isArray(p.items)) { $('#wpBullOut').textContent = '현재 열린 예배가 없습니다.'; return; }
      saveSnapshot('주보 반영 전 자동 백업', true);
      const libObj = api && api.lib ? api.lib() : null;
      const libKeys = libObj && libObj.lib ? Object.keys(libObj.lib) : [];
      const findLibSong = q => {
        const nq = String(q || '').replace(/\s+/g, '').toLowerCase();
        if (!nq) return '';
        return libKeys.find(k => k.replace(/\s+/g, '').toLowerCase() === nq)
          || libKeys.find(k => k.replace(/\s+/g, '').toLowerCase().includes(nq)) || '';
      };
      const used = new Set();
      const pickSlot = pred => {
        const empty = p.items.find(it => !used.has(it.id) && pred(it, true));
        if (empty) { used.add(empty.id); return empty; }
        const any = p.items.find(it => !used.has(it.id) && pred(it, false));
        if (any) { used.add(any.id); return any; }
        return null;
      };
      const log = [];
      for (const row of parsed) {
        if (row.kind === 'hymn') {
          let it = pickSlot((x, e) => x.type === 'hymn' && (!e || !x.num));
          if (!it && api.newItem) { it = api.newItem('hymn'); p.items.push(it); used.add(it.id); }
          if (it) {
            it.num = row.num || '';
            if (row.num && api.findHymn) api.findHymn(it);
            log.push(`✓ 찬송가 ${row.num || row.val}장 반영`);
          }
        } else if (row.kind === 'reading') {
          let it = pickSlot((x, e) => x.type === 'reading' && (!e || !x.num));
          if (!it && api.newItem) { it = api.newItem('reading'); p.items.push(it); used.add(it.id); }
          if (it) {
            it.num = row.num || '';
            const t = row.val.replace(/^\d+\s*(?:번|\.)?\s*/, '').trim();
            if (t) it.title = t;
            log.push(`✓ 교독문 ${row.num || row.val} 반영`);
          }
        } else if (row.kind === 'bible') {
          let it = pickSlot((x, e) => x.type === 'bible' && (!e || !x.ref));
          if (!it && api.newItem) { it = api.newItem('bible'); p.items.push(it); used.add(it.id); }
          if (it) {
            it.ref = row.ref;
            if (api.findBible) api.findBible(it);
            log.push(`✓ 성경봉독 "${row.ref}" 반영`);
          }
        } else if (row.kind === 'prayer') {
          let it = pickSlot((x, e) => x.type === 'person' && (x.kind === 'prayer' || /기도/.test(x.title || '')) && (!e || !x.line2));
          if (!it && api.newItem) { it = api.newItem('person', { title: row.label, kind: 'prayer' }); p.items.push(it); used.add(it.id); }
          if (it) {
            if (row.label) it.title = row.label;
            it.line2 = row.name;
            log.push(`✓ ${it.title}: ${row.name} 반영`);
          }
        } else if (row.kind === 'special') {
          let it = pickSlot((x, e) => x.type === 'person' && x.kind === 'special' && (!e || !x.line2));
          if (!it && api.newItem) { it = api.newItem('person', { title: row.who, kind: 'special' }); p.items.push(it); used.add(it.id); }
          if (it) {
            it.title = row.who || row.label;
            it.line2 = row.song || '';
            const match = row.song ? findLibSong(row.song) : '';
            if (match && api.applySong) api.applySong(it, match);
            log.push(`✓ 특송 "${it.title}${it.line2 ? ' - ' + it.line2 : ''}" 반영${match ? ' (가사 연결됨)' : ''}`);
          }
        } else if (row.kind === 'song') {
          let it = pickSlot((x, e) => x.type === 'song' && x.layout !== 'lower' && (!e || !(x.lyrics || '').trim()));
          if (!it && api.newItem) { it = api.newItem('song'); p.items.push(it); used.add(it.id); }
          if (it) {
            const match = findLibSong(row.title);
            if (match && api.applySong) {
              api.applySong(it, match);
              log.push(`✓ 찬양 "${match}" 가사 자동 연결`);
            } else {
              it.title = row.title;
              log.push(`• 찬양 "${row.title}" 제목만 반영 (곡 목록 미일치)`);
            }
          }
        } else if (row.kind === 'sermon') {
          fx.overlay = { on: fx.overlay.on, title: p.name || '주일예배', sermon: row.title, preacher: row.preacher || fx.overlay.preacher };
          log.push(`✓ 설교 정보("${row.title}"${row.preacher ? ' · ' + row.preacher : ''}) → 예배 오버레이 칸에 입력`);
        }
      }
      if (api.save) api.save();
      if (api.renderList) api.renderList();
      if (api.renderEdit) api.renderEdit();
      if (api.refreshPreview) api.refreshPreview();
      pushStage();
      $('#wpBullOut').textContent = log.join('\n') + '\n(이전 순서가 스냅샷으로 자동 백업되었습니다)';
      if (api.toast) api.toast(`주보 ${log.length}개 항목을 예배 순서에 반영했어요.`);
    };
    const addProSong = async (alsoAddToPlan) => {
      const title = $('#wpProTitle').value.trim();
      const lines = $('#wpProTxt').value.split(/\r?\n/).map(l => l.replace(/\u200b/g, '').trim()).filter(Boolean);
      const libObj = api && api.lib ? api.lib() : null;
      if (!title || !lines.length || !libObj || !libObj.lib) { $('#wpProMsg').textContent = '제목과 가사를 입력해 주세요.'; return; }
      const pairs = []; for (let i = 0; i < lines.length; i += 2) pairs.push(lines.slice(i, i + 2));
      libObj.lib[title] = { src: '# ' + title + '\n' + pairs.map(x => x.join('\n')).join('\n\n'), slides: pairs.map(x => ({ type: 'lyric', lines: x, tag: '' })), info: {} };
      if (api.libSave) await api.libSave();
      if (alsoAddToPlan && p && api.newItem) {
        const it = api.newItem('song');
        if (api.applySong) api.applySong(it, title);
        else { it.title = title; it.src = libObj.lib[title].src; it.lyrics = pairs.map(x => x.join('\n')).join('\n\n'); }
        p.items.push(it);
        if (api.save) api.save();
        if (api.selectItem) api.selectItem(it.id);
        else { if (api.renderList) api.renderList(); if (api.renderEdit) api.renderEdit(); }
      }
      $('#wpProMsg').innerHTML = `<span class="wp-ok">"${esc(title)}" (${pairs.length}슬라이드) 영구 저장 완료${alsoAddToPlan ? ' · 현재 예배에 추가됨' : ''}</span>`;
      if (api.toast) api.toast(`"${title}" 곡을 저장했어요.`);
    };
    $('#wpProAdd').onclick = () => addProSong(false);
    $('#wpProAddPlan').onclick = () => addProSong(true);
  }

  function renderMedia(body) {
    const list = (() => { try { return JSON.parse(localStorage.getItem(LS_MEDIA) || '[]'); } catch (_) { return []; } })();
    body.innerHTML = `
      <div class="wp-card">
        <h3>채널 영상 · 교회 자료 즐겨찾기</h3>
        <div class="wp-row">
          <select class="wp-select" id="wpMdType"><option value="영상">채널 영상</option><option value="자료">교회 자료</option></select>
          <input class="wp-input" id="wpMdName" placeholder="이름">
          <input class="wp-input" id="wpMdUrl" style="flex:1" placeholder="유튜브 주소 또는 메모">
          <button class="wp-btn pri" id="wpMdAdd">추가</button>
        </div>
        <div class="wp-list" id="wpMdList">${list.length ? list.map((m, i) => `
          <div class="wp-item">
            <span class="wp-badge">${esc(m.type)}</span>
            <b>${esc(m.name)}</b>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#9a9da8">${esc(m.url)}</span>
            <span style="margin-left:auto;display:inline-flex;gap:4px;flex:none">
              ${/^https?:\/\//i.test(m.url || '') ? `<button class="wp-btn" data-open="${i}" style="padding:2px 8px;font-size:11.5px">열기</button>` : ''}
              ${m.url ? `<button class="wp-btn" data-copy="${i}" style="padding:2px 8px;font-size:11.5px">복사</button>` : ''}
              <button class="wp-btn err" data-del="${i}" style="padding:2px 8px;font-size:11.5px">삭제</button>
            </span>
          </div>`).join('') : '<div style="font-size:12px;color:#9a9da8">등록된 자료 없음</div>'}</div>
      </div>`;
    $('#wpMdAdd').onclick = () => {
      const arr = (() => { try { return JSON.parse(localStorage.getItem(LS_MEDIA) || '[]'); } catch (_) { return []; } })();
      arr.unshift({ type: $('#wpMdType').value, name: $('#wpMdName').value.trim() || '자료', url: $('#wpMdUrl').value.trim() });
      localStorage.setItem(LS_MEDIA, JSON.stringify(arr.slice(0, 50)));
      renderMedia(body);
    };
    const mdList = $('#wpMdList');
    if (mdList) {
      mdList.onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        const arr = (() => { try { return JSON.parse(localStorage.getItem(LS_MEDIA) || '[]'); } catch (_) { return []; } })();
        if (b.dataset.open != null) {
          const item = arr[Number(b.dataset.open)];
          if (item && /^https?:\/\//i.test(item.url || '')) window.open(item.url, '_blank');
          return;
        }
        if (b.dataset.copy != null) {
          const item = arr[Number(b.dataset.copy)];
          if (item && item.url && navigator.clipboard) {
            navigator.clipboard.writeText(item.url).then(() => { const a = wb(); if (a && a.toast) a.toast('주소를 복사했어요.'); }).catch(() => {});
          }
          return;
        }
        if (b.dataset.del != null) {
          arr.splice(Number(b.dataset.del), 1);
          localStorage.setItem(LS_MEDIA, JSON.stringify(arr));
          renderMedia(body);
        }
      };
    }
  }

  function loadSnapshots() { try { return JSON.parse(localStorage.getItem(LS_SNAP) || '[]'); } catch (e) { return []; } }
  function compactPlanForSnap(p) {
    try {
      const c = JSON.parse(JSON.stringify(p));
      if (Array.isArray(c.items)) {
        c.items.forEach(it => {
          if (it && typeof it.poster === 'string' && it.poster.length > 120000) it.poster = '';
        });
      }
      return c;
    } catch (_) { return null; }
  }
  function saveSnapshot(label, silent) {
    const api = wb(); const p = api && api.plan ? api.plan() : null; if (!p) return;
    const arr = loadSnapshots();
    const snap = {
      id: 's' + Date.now() + Math.random().toString(36).slice(2, 6),
      ts: new Date().toLocaleString('ko-KR'),
      label: label || '수동 저장',
      name: ($('#planName') && $('#planName').value) || p.name || '',
      count: Array.isArray(p.items) ? p.items.length : 0,
      plan: compactPlanForSnap(p)
    };
    arr.unshift(snap);
    let kept = arr.slice(0, 12);
    while (kept.length > 0) {
      try { localStorage.setItem(LS_SNAP, JSON.stringify(kept)); break; }
      catch (_) {
        if (kept.length > 1) kept.pop();
        else { kept[0].plan = null; try { localStorage.setItem(LS_SNAP, JSON.stringify(kept)); } catch (__) {} break; }
      }
    }
    if (!silent) {
      renderTab();
      if (api && api.toast) api.toast('현재 예배 스냅샷을 저장했어요.');
    }
  }

  function renderBackup(body) {
    const snaps = loadSnapshots();
    body.innerHTML = `
      <div class="wp-card">
        <h3>비상 송출 · USB용 예배 세트 저장 및 불러오기</h3>
        <div class="wp-row">
          <button class="wp-btn ${fx.emergency ? 'err' : 'warn'}" id="wpEmgMode">${fx.emergency ? '비상 송출 해제' : '비상 송출 켜기'}</button>
          <button class="wp-btn pri" id="wpExpSet">예배 세트 JSON 저장</button>
          <input type="file" id="wpImpSetFile" accept=".json,application/json" hidden>
          <button class="wp-btn" id="wpImpSet">예배 세트 JSON 불러오기</button>
          <button class="wp-btn" id="wpNextSun">다음 주일 날짜(+7일)</button>
          <button class="wp-btn ok" id="wpSnapNow">스냅샷 저장</button>
        </div>
      </div>
      <div class="wp-card">
        <h3>저장된 스냅샷 (${snaps.length}개 · 클릭해 즉시 복원)</h3>
        <div class="wp-list" id="wpSnapList" style="max-height:220px">
          ${snaps.length ? snaps.map((s, i) => `
            <div class="wp-item">
              <span class="wp-badge">${esc(s.label)}</span>
              <b>${esc(s.name || '이름 없음')}</b>
              <span style="color:#9a9da8;font-size:11.5px">${esc(s.ts)} · ${s.count}항목</span>
              <span style="margin-left:auto;display:inline-flex;gap:4px;flex:none">
                ${s.plan ? `<button class="wp-btn pri" data-snap-res="${i}" style="padding:2px 8px;font-size:11.5px">복원</button>` : '<span style="font-size:11px;color:#64748b">기록 전용</span>'}
                <button class="wp-btn err" data-snap-del="${i}" style="padding:2px 8px;font-size:11.5px">삭제</button>
              </span>
            </div>`).join('') : '<div style="font-size:12px;color:#9a9da8">저장된 스냅샷 없음</div>'}
        </div>
      </div>`;
    $('#wpEmgMode').onclick = () => { fx.emergency = !fx.emergency; pushStage(); renderBackup(body); };
    $('#wpExpSet').onclick = () => {
      const api = wb();
      const payload = { kind: 'worship-emergency-set', version: 1, exportedAt: new Date().toISOString(), plan: api && api.plan ? api.plan() : null, lib: api && api.lib ? api.lib() : null };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `예배세트_비상용_${new Date().toISOString().slice(0, 10)}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    $('#wpImpSet').onclick = () => { const f = $('#wpImpSetFile'); if (f) { f.value = ''; f.click(); } };
    $('#wpImpSetFile').onchange = async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        const api = wb();
        const planData = data && data.plan && Array.isArray(data.plan.items) ? data.plan : (data && Array.isArray(data.items) ? data : null);
        if (!planData) { alert('예배 세트 JSON 형식이 아닙니다.'); return; }
        if (!confirm(`"${planData.name || f.name}" (${planData.items.length}개 항목)을(를) 현재 예배로 불러올까요?\n(현재 예배는 스냅샷으로 자동 백업됩니다)`)) return;
        saveSnapshot('불러오기 전 자동 백업', true);
        if (api && api.replacePlan) api.replacePlan(planData);
        if (data.lib && data.lib.lib && api && api.lib && api.libSave) {
          const curLib = api.lib();
          if (curLib && curLib.lib) {
            let added = 0;
            Object.entries(data.lib.lib).forEach(([k, v]) => { if (!curLib.lib[k]) { curLib.lib[k] = v; added++; } });
            if (added > 0) await api.libSave();
          }
        }
        if (api && api.toast) api.toast(`"${planData.name || f.name}" 예배 세트를 불러왔어요.`);
        renderBackup(body);
      } catch (err) {
        alert('JSON 파일을 읽지 못했습니다: ' + (err && err.message ? err.message : err));
      }
    };
    $('#wpSnapNow').onclick = () => saveSnapshot('수동 저장', false);
    $('#wpNextSun').onclick = () => {
      const el = $('#planName'); if (!el) return;
      const m = el.value.match(/(\d{2,4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
      if (!m) { alert('예배 이름에서 날짜(예: 26.12.20)를 찾지 못했습니다.'); return; }
      const y = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
      const d = new Date(y, Number(m[2]) - 1, Number(m[3]) + 7);
      const yy = m[1].length === 2 ? String(d.getFullYear()).slice(-2) : String(d.getFullYear());
      el.value = el.value.replace(m[0], `${yy}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`);
      el.dispatchEvent(new Event('input', { bubbles: true })); saveSnapshot('다음 주일 복사', false);
    };
    const snapList = $('#wpSnapList');
    if (snapList) {
      snapList.onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        const arr = loadSnapshots();
        if (b.dataset.snapDel != null) {
          arr.splice(Number(b.dataset.snapDel), 1);
          localStorage.setItem(LS_SNAP, JSON.stringify(arr));
          renderBackup(body); return;
        }
        if (b.dataset.snapRes != null) {
          const s = arr[Number(b.dataset.snapRes)], api = wb();
          if (!s || !s.plan || !api || !api.replacePlan) return;
          if (!confirm(`"${s.name}" (${s.ts} 저장본)으로 현재 예배 순서를 복원할까요?`)) return;
          api.replacePlan(s.plan);
          if (api.toast) api.toast(`"${s.name}" 스냅샷으로 복원했어요.`);
          closeModal();
        }
      };
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();

/* WP_V15_CONSOLE */
(function () {
  let liveMode = false;
  function catCls(txt) {
    const t = String(txt || '');
    if (/영상|동영상|video/i.test(t)) return 'wp-cat-video';
    if (/성경|봉독|교독|말씀|설교/.test(t)) return 'wp-cat-bible';
    if (/찬양|찬송|특순|성가|송영|아멘/.test(t)) return 'wp-cat-song';
    return 'wp-cat-prayer';
  }
  function isItemEmpty(it) {
    if (!it || it.skip) return false;
    if (it.type === 'song') return !(it.lyrics || '').trim() && !(it.src || '').trim();
    if (it.type === 'hymn') return !String(it.num || '').trim() && !(it.lyrics || '').trim();
    if (it.type === 'bible') return !String(it.ref || '').trim() && !(it.verses || '').trim();
    if (it.type === 'reading') return !String(it.num || '').trim() && !(it.text || '').trim();
    if (it.type === 'person') return !(it.line2 || '').trim() && !(it.lyrics || '').trim();
    if (it.type === 'images') return !(Array.isArray(it.images) && it.images.length);
    if (it.type === 'video') return !it.vname && !it.vdur;
    return false;
  }
  function paintOrderStripes() {
    const a = window.__wb || null;
    const pr = (a && a.PR) ? a.PR() : {};
    const p = (a && a.plan) ? a.plan() : null;
    const items = (p && Array.isArray(p.items)) ? p.items : [];
    const L = (pr.on && Array.isArray(pr.list)) ? pr.list : [];
    const curE = (pr.on && L[pr.i || 0]) ? L[pr.i || 0] : null;
    const nxtE = (pr.on && L[(pr.i || 0) + 1]) ? L[(pr.i || 0) + 1] : null;

    const listLis = Array.from(document.querySelectorAll('#list > li'));
    let selIdx = listLis.findIndex(li => li.classList.contains('on'));
    const emptyIds = [];
    listLis.forEach((el, idx) => {
      const txt = (el.textContent || '').trim();
      if (txt && txt.length <= 240) {
        el.classList.remove('wp-cat-song', 'wp-cat-bible', 'wp-cat-prayer', 'wp-cat-video');
        el.classList.add(catCls(txt));
      }
      el.querySelectorAll('.wp-ord-badge').forEach(b => b.remove());
      const id = el.dataset && el.dataset.id;
      const it = items.find(x => String(x.id) === String(id)) || items[idx];
      const empty = isItemEmpty(it);
      el.classList.toggle('wp-empty', empty);
      if (empty && it && it.id) emptyIds.push(it.id);
      let badge = null;
      if (pr.on && curE && curE.it === it) {
        badge = '<span class="wp-ord-badge live">LIVE</span>';
      } else if (pr.on && nxtE && nxtE.it === it && !(curE && curE.it === it)) {
        badge = '<span class="wp-ord-badge next">NEXT</span>';
      } else if (!pr.on && selIdx >= 0 && idx === selIdx + 1) {
        badge = '<span class="wp-ord-badge next">NEXT</span>';
      } else if (empty) {
        badge = '<span class="wp-ord-badge empty" title="아직 내용이 비어 있습니다">미입력</span>';
      }
      if (badge) {
        const mvBtn = el.querySelector('.mv');
        if (mvBtn) mvBtn.insertAdjacentHTML('beforebegin', badge);
        else el.insertAdjacentHTML('beforeend', badge);
      }
    });
    const ordH2 = document.querySelector('#order h2');
    if (ordH2) {
      let sum = document.getElementById('wpEmptySummary');
      if (emptyIds.length > 0 && !pr.on) {
        if (!sum) {
          sum = document.createElement('button');
          sum.type = 'button';
          sum.id = 'wpEmptySummary';
          sum.title = '누르면 다음 미입력 순서로 바로 이동합니다';
          ordH2.appendChild(sum);
        }
        sum.textContent = `미입력 ${emptyIds.length}`;
        sum.onclick = () => {
          const curIt = a && a.curItem ? a.curItem() : null;
          const pos = curIt ? emptyIds.indexOf(curIt.id) : -1;
          const nextId = emptyIds[(pos + 1) % emptyIds.length];
          if (nextId && a && a.selectItem) a.selectItem(nextId);
        };
      } else if (sum) {
        sum.remove();
      }
    }
  }
  function slideText(e) {
    if (!e || !e.s) return '';
    if (Array.isArray(e.s.lines) && e.s.lines.length) return e.s.lines.join('\n');
    return String(e.s.t || e.s.text || e.s.head || (e.it && e.it.title) || '').slice(0, 120);
  }
  function verseBadge(txt) {
    const m = String(txt || '').match(/^(\d+)절|^(\d+)\.|^(후렴)/);
    if (m && m[3]) return '<span class="wpl-vb ch">후렴</span>';
    if (m && (m[1] || m[2])) {
      const n = Number(m[1] || m[2]);
      return `<span class="wpl-vb ${n === 1 ? 'v1' : (n === 2 ? 'v2' : '')}">${n}절</span>`;
    }
    return '';
  }
  function renderConsole() {
    if (!liveMode) return;
    const col = document.getElementById('wpLiveConsole'); if (!col) return;
    const a = window.__wb || null;
    const pr = (a && a.PR) ? a.PR() : {};
    const p = (a && a.plan) ? a.plan() : null;
    const items = (p && Array.isArray(p.items)) ? p.items : [];
    const L = (pr.on && Array.isArray(pr.list)) ? pr.list : (a && a.presList ? a.presList() : []);
    const curIdx = pr.on ? (pr.i || 0) : 0;
    const curE = (pr.on && pr.override) ? pr.override : (L[curIdx] || null);
    const nxtE = L[curIdx + 1] || null;
    const nm = it => it ? (a && a.itemName ? a.itemName(it) : it.title || '') : '';

    const listEl = document.getElementById('wplOrd');
    if (listEl) {
      listEl.innerHTML = items.map((it, idx) => {
        const label = nm(it);
        const isLive = curE && curE.it === it;
        const isNext = !isLive && nxtE && nxtE.it === it;
        return `<div class="wpl-it ${catCls(label)} ${isLive ? 'live' : ''} ${isNext ? 'next' : ''} ${it.skip ? 'skip' : ''}" data-ii="${idx}">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${idx + 1}. ${label.replace(/</g,'&lt;')}</span>
          ${isLive ? '<span class="wpl-tag live">LIVE</span>' : (isNext ? '<span class="wpl-tag next">NEXT</span>' : '')}
        </div>`;
      }).join('');
    }
    const pv = document.getElementById('wplPvTxt');
    const lv = document.getElementById('wplLvTxt');
    if (pv) pv.textContent = nxtE ? slideText(nxtE) : '(다음 장 없음)';
    if (lv) lv.textContent = pr.logo ? '로고 화면 송출 중' : (pr.black ? '검은 화면 (BLACK)' : (curE ? slideText(curE) : '대기 중'));

    const grid = document.getElementById('wplGrid');
    if (grid) {
      const sliceStart = Math.max(0, curIdx - 2);
      const sliceEnd = Math.min(L.length, sliceStart + 24);
      grid.innerHTML = L.slice(sliceStart, sliceEnd).map((e, k) => {
        const gi = sliceStart + k;
        const t = slideText(e);
        return `<div class="wpl-card ${gi === curIdx ? 'live' : ''} ${gi === curIdx + 1 ? 'next' : ''}" data-gi="${gi}">
          ${verseBadge(t)}
          <div style="overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical">${t.replace(/</g,'&lt;')}</div>
        </div>`;
      }).join('');
    }
    const tm = window.__wpTimers ? window.__wpTimers() : { svcSec: 0, sldSec: 0 };
    const f = s => { s = Math.max(0, Math.floor(s || 0)); const m = Math.floor(s / 60), r = s % 60; return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0'); };
    const tb = document.getElementById('wplTime'); if (tb) tb.textContent = f(tm.svcSec);
    const bB = document.getElementById('wplBlk'), bL = document.getElementById('wplLogo'), bF = document.getElementById('wplFrz');
    if (bB) bB.classList.toggle('on', !!pr.black);
    if (bL) bL.classList.toggle('on', !!pr.logo);
    if (bF) bF.classList.toggle('on', !!pr.freeze);
  }

  function initV15() {
    if (document.getElementById('wpShortcutBar')) return;

    const bar = document.createElement('div');
    bar.id = 'wpShortcutBar';
    bar.innerHTML =
      '<span class="wp-sb-keys"><b>Space</b>다음 <b>←</b>이전 <b>B</b>블랙 <b>L</b>자막숨김 <b>G</b>로고 <b>F</b>멈춤 <b>Esc</b>종료</span>' +
      '<span id="wpBottomActive" class="wp-sb-active" aria-live="polite"></span>' +
      '<span id="wpNetStat">WorshipPrep v1.9.52</span>';
    document.body.appendChild(bar);

    const a = () => window.__wb || null;
    const upd = () => {
      const w = a();
      if (w && w.drawStage) w.drawStage();
      if (w && w.remPush) w.remPush(true);
      if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
    };

    // Keyboard shortcuts: G (로고, 한글 ㅎ) and F (멈춤, 한글 ㄹ) — L stays 방송 자막 숨김 in index.html
    document.addEventListener('keydown', e => {
      if (e.target && typeof e.target.closest === 'function' && e.target.closest('input,textarea,select,[contenteditable]')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const w = a(); if (!w || !w.PR) return;
      const pr = w.PR();
      if (!pr || !pr.on) return;
      const k = e.key || '';
      const c = e.code || '';
      if (c === 'KeyG' || /^[gGㅎ]$/.test(k)) {
        pr.logo = !pr.logo;
        if (pr.logo) pr.black = false;
        upd();
      } else if (c === 'KeyF' || /^[fFㄹ]$/.test(k)) {
        pr.freeze = !pr.freeze;
        upd();
      }
    });

    const _listEl = document.getElementById('list');
    if (_listEl && !_listEl.dataset.wpStripeObs) {
      _listEl.dataset.wpStripeObs = '1';
      let _stRaf = 0;
      new MutationObserver(() => { if (_stRaf) return; _stRaf = requestAnimationFrame(() => { _stRaf = 0; paintOrderStripes(); }); }).observe(_listEl, { childList: true });
    }
    paintOrderStripes();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initV15);
  else initV15();

  /* WP_V16_UX_JS */
  let wpLastFormTab = 'text';
  let wpApplyingTabs = false;

  function classifyFormNode(el) {
    if (!el || el.id === 'wpFormTabs') return 'keep';
    const txt = (el.textContent || '');
    if (el.querySelector && (el.querySelector('.bgs, [data-bgk], [data-a="bgup"], [data-a="bgvup"]') || (el.tagName === 'LABEL' && /배경/.test(txt)))) {
      return 'bg';
    }
    if (el.querySelector && el.querySelector('.pll, .pend, [data-a="vidpick"], [data-a="vidclr"], [data-a="plup"], [data-a="pladd"], [data-syo]')) {
      return 'video';
    }
    if (/영상 파일 고르기|재생 목록 \(영상|재생 시각|음원 시작 시간/.test(txt)) {
      return 'video';
    }
    return 'text';
  }

  function applyFormTabs() {
    if (wpApplyingTabs) return;
    const form = document.querySelector('#edit .eform');
    if (!form) return;
    if (form.dataset.wpTabbed === '1') return;

    wpApplyingTabs = true;
    try {
      const children = Array.from(form.children).filter(el => el.id !== 'wpFormTabs');
      if (children.length < 2) return;

      const counts = { text: 0, bg: 0, video: 0 };
      children.forEach(el => {
        const cat = classifyFormNode(el);
        el.dataset.wpTabCat = cat;
        if (counts[cat] != null) counts[cat]++;
      });

      const tabBar = document.createElement('div');
      tabBar.id = 'wpFormTabs';
      tabBar.innerHTML = [
        ['text', '글자'],
        ['bg', '배경'],
        ['video', '영상'],
        ['all', '전체']
      ].map(([k, lbl]) => {
        const empty = (k !== 'all' && counts[k] === 0);
        return `<button type="button" data-wt="${k}" class="${empty ? 'dim' : ''}">${lbl}${k !== 'all' && counts[k] > 0 ? ` (${counts[k]})` : ''}</button>`;
      }).join('');
      form.insertBefore(tabBar, form.firstChild);
      form.dataset.wpTabbed = '1';

      const setTab = (k) => {
        if (k !== 'all' && counts[k] === 0) k = 'text';
        wpLastFormTab = k;
        tabBar.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.wt === k));
        children.forEach(el => {
          const cat = el.dataset.wpTabCat || 'text';
          const show = (k === 'all' || cat === 'keep' || cat === k);
          el.classList.toggle('wp-tab-hidden', !show);
        });
      };

      tabBar.addEventListener('click', e => {
        const b = e.target.closest('button[data-wt]');
        if (!b) return;
        setTab(b.dataset.wt);
      });

      setTab(wpLastFormTab);
    } finally {
      wpApplyingTabs = false;
    }
  }

  function initHeaderMenuDropdown() {
    if (document.getElementById('wpHeaderMenuWrap')) return;
    const acts = document.querySelector('header .acts');
    if (!acts) return;

    const wrap = document.createElement('div');
    wrap.id = 'wpHeaderMenuWrap';
    wrap.className = 'wp-hdr-menu-wrap';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'wpHeaderMenuBtn';
    btn.textContent = '메뉴 ▾';

    const drop = document.createElement('div');
    drop.id = 'wpHeaderMenuDrop';

    const moveIds = ['bNew', 'bList', 'bData', 'bCheck', 'bAll'];
    moveIds.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('click', () => {
          drop.classList.remove('on');
          btn.classList.remove('on');
        });
        drop.appendChild(el);
      }
    });

    if (!drop.children.length) return;
    wrap.appendChild(btn);
    wrap.appendChild(drop);

    const anchor = document.getElementById('bPres') || document.getElementById('bExport') || null;
    if (anchor && anchor.parentNode === acts) acts.insertBefore(wrap, anchor);
    else acts.appendChild(wrap);

    btn.addEventListener('click', e => {
      e.stopPropagation();
      const open = drop.classList.toggle('on');
      btn.classList.toggle('on', open);
    });
    document.addEventListener('click', e => {
      if (!wrap.contains(e.target)) {
        drop.classList.remove('on');
        btn.classList.remove('on');
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        drop.classList.remove('on');
        btn.classList.remove('on');
      }
    });
  }

  function initPrepQuickDock() {
    if (document.getElementById('wpPrepQuickDock')) return;
    const dock = document.createElement('div');
    dock.id = 'wpPrepQuickDock';
    dock.innerHTML =
      '<span class="wp-qd-time" id="wpQdTime">00:00</span>' +
      '<button type="button" data-qd="black" title="검은 화면 (B)">BLACK</button>' +
      '<button type="button" data-qd="logo" title="로고 화면 (L)">LOGO</button>' +
      '<button type="button" data-qd="freeze" title="화면 멈춤 (F)">FREEZE</button>';
    document.body.appendChild(dock);

    const syncDock = () => {
      const w = window.__wb || null;
      const pr = (w && w.PR) ? w.PR() : {};
      const tm = window.__wpTimers ? window.__wpTimers() : { svcSec: 0 };
      const s = Math.max(0, Math.floor(tm.svcSec || 0));
      const m = Math.floor(s / 60), r = s % 60;
      const tEl = document.getElementById('wpQdTime');
      if (tEl) tEl.textContent = String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
      dock.querySelector('[data-qd="black"]').classList.toggle('on', !!pr.black);
      dock.querySelector('[data-qd="logo"]').classList.toggle('on', !!pr.logo);
      dock.querySelector('[data-qd="freeze"]').classList.toggle('on', !!pr.freeze);
    };

    dock.addEventListener('click', e => {
      const b = e.target.closest('button[data-qd]');
      if (!b) return;
      const w = window.__wb || null;
      if (!w || !w.PR) return;
      const k = b.dataset.qd;
      w.PR()[k] = !w.PR()[k];
      if (w.drawStage) w.drawStage();
      if (w.remPush) w.remPush(true);
      syncDock();
    });

    setInterval(syncDock, 1000);
    syncDock();
  }

  function initV16SplitDrag() {
    let dragging = false, startX = 0, startW = 460;
    document.addEventListener('pointerdown', e => {
      if (document.body.classList.contains('wp-live-mode')) return;
      const sp = e.target.closest && e.target.closest('.ebody.side > .vsplit[data-sp="pv"]');
      if (!sp) return;
      const form = document.querySelector('.ebody.side > .eform');
      if (!form) return;
      dragging = true;
      startX = e.clientX;
      startW = form.getBoundingClientRect().width || 460;
      sp.classList.add('on');
      e.preventDefault();
      e.stopPropagation();
    }, true);

    window.addEventListener('pointermove', e => {
      if (!dragging) return;
      // Right panel grows when dragging divider left, shrinks when dragging right
      const w = Math.max(320, Math.min(760, Math.round(startW - (e.clientX - startX))));
      document.documentElement.style.setProperty('--wp-epw', w + 'px');
    });

    window.addEventListener('pointerup', () => {
      if (!dragging) return;
      dragging = false;
      document.querySelectorAll('.vsplit.on').forEach(el => el.classList.remove('on'));
    });

    document.addEventListener('dblclick', e => {
      const sp = e.target.closest && e.target.closest('.ebody.side > .vsplit[data-sp="pv"]');
      if (!sp) return;
      document.documentElement.style.setProperty('--wp-epw', '460px');
    }, true);
  }

  function initV16() {
    initHeaderMenuDropdown();
    // #wpPrepQuickDock removed to prevent overlap with #pmini
    initV16SplitDrag();
    applyFormTabs();
    const editEl = document.getElementById('edit');
    if (editEl && !editEl.dataset.wpObs) {
      editEl.dataset.wpObs = '1';
      let _ftRaf = 0;
      new MutationObserver(() => { if (_ftRaf) return; _ftRaf = requestAnimationFrame(() => { _ftRaf = 0; applyFormTabs(); }); }).observe(editEl, { childList: true });
    }
    const netEl = document.getElementById('wpNetStat');
    if (netEl) netEl.textContent = 'WorshipPrep v1.9.52';
    const hd = document.querySelector('header');
    if (hd) document.documentElement.style.setProperty('--wp-hdr-h', Math.ceil(hd.getBoundingClientRect().bottom) + 'px');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initV16);
  else initV16();


  /* WP_V163_JS */
  let wpPvMonOpen = true;
  let wpPvMonH = Number(localStorage.getItem('wp.pvMonH') || 165) || 165;
  function setPvMonH(h) {
    wpPvMonH = Math.max(90, Math.min(420, Math.round(h)));
    try { localStorage.setItem('wp.pvMonH', String(wpPvMonH)); } catch (e) {}
    const m = document.getElementById('wpPvMiniMon');
    if (m) m.style.setProperty('--wp-mon-h', wpPvMonH + 'px');
    const sl = document.getElementById('wpPvMonRange');
    if (sl && String(sl.value) !== String(wpPvMonH)) sl.value = String(wpPvMonH);
    const pct = document.getElementById('wpPvMonPct');
    if (pct) pct.textContent = Math.round((wpPvMonH / 420) * 100) + '%';
  }
  let wpPvSrc = 'stage'; // 'stage' | 'obs' | 'mon:<id>'

  function isAnyBlockingPopupOpen() {
    const ov = document.getElementById('wpUpOverlay');
    if (ov && ov.classList.contains('on')) return true;
    const pres = document.getElementById('pres');
    if (pres && !pres.hidden) return true;
    if (document.querySelector('dialog[open]')) return true;
    return false;
  }

  function syncModalScrollLock() {
    const lock = isAnyBlockingPopupOpen();
    document.documentElement.classList.toggle('wp-modal-lock', lock);
    document.body.classList.toggle('wp-modal-lock', lock);
  }

  function renderSlideBox(el, w, entry, nextEntry, idx, total, pr, modeText, isBlack, src) {
    if (!el) return;
    let key = '';
    let html = '';
    let isObs = false;
    const nm = it => it ? (w && w.itemName ? w.itemName(it) : (it.title || '')) : '';
    // 화면별 내용: 이 화면에 따로 고정한 순서가 있으면 그것을 보여 줌
    if (w && w.outEntry && entry) {
      const k = (src === 'cast' || src === 'obs') ? 'lower' : src;
      const oe = w.outEntry(k, entry);
      if (oe && oe.pin) { entry = oe; if (src.startsWith('mon:') && (oe.s.vid || oe.it.type === 'images')) src = 'pin'; }
    }

    if (isBlack) {
      key = 'BLACK:' + src;
      html = '<div class="wp-pmon-empty" style="width:100%;height:100%;background:#000;display:flex;align-items:center;justify-content:center;color:#555">BLACK</div>';
    } else if (modeText === '__LOGO__') {
      const cfg = (typeof window.__wpGetLogoCfg === 'function') ? window.__wpGetLogoCfg() : {};
      key = 'LOGO:' + (cfg.img ? cfg.img.length + ':' + cfg.img.slice(0, 60) : 'TXT') + ':' + (cfg.fit || '') + ':' + (cfg.showText ? 1 : 0) + ':' + (cfg.title || '') + ':' + (cfg.sub || '');
      html = (typeof window.__wpBuildLogoHTML === 'function') ? window.__wpBuildLogoHTML(true) : '<div class="wp-pmon-empty">로고 화면</div>';
    } else if (modeText) {
      key = 'MODE:' + src + ':' + modeText;
      html = `<div class="wp-pmon-empty">${modeText}</div>`;
    } else if ((src === 'obs' || src === 'cast') && entry && w && w.lowerHTML) {
      isObs = true;
      if (pr && pr.on && pr.lowHide) {
        key = src.toUpperCase() + ':LOWHIDE';
        html = '<div class="wp-pmon-empty">방송 자막 숨김 중 (L)</div>';
      } else {
        let lh = '';
        try {
          const d = (src === 'cast' && w.casts && w.casts().lower) ? w.casts().lower : (w.lowOfCam ? w.lowOfCam() : {});
          lh = w.lowerHTML(d, entry, false) || '';
        } catch (e) { lh = ''; }
        if (lh) {
          key = src.toUpperCase() + ':' + lh.length + ':' + lh.slice(0, 140) + ':' + lh.slice(-60);
          html = `<div class="obs-wrap">${lh}</div>`;
        } else {
          key = src.toUpperCase() + ':EMPTY';
          html = '<div class="wp-pmon-empty">이 슬라이드는 하단 자막이 꺼져 있습니다</div>';
        }
      }
    } else if (src === '__disabled_obs__') {
      isObs = true;
      let lh = '';
      try {
        const d = w.lowOfCam ? w.lowOfCam() : {};
        lh = w.lowerHTML(d, entry, false) || '';
      } catch (e) { lh = ''; }
      if (lh) {
        key = 'OBS:' + lh.length + ':' + lh.slice(0, 140) + ':' + lh.slice(-60);
        html = `<div class="obs-wrap">${lh}</div>`;
      } else {
        key = 'OBS:EMPTY';
        html = '<div class="wp-pmon-empty">이 슬라이드는 하단 자막이 꺼져 있습니다</div>';
      }
    } else if (src.startsWith('mon:') && entry && w && w.monHTML) {
      const mid = src.slice(4);
      const msList = (w.ms && w.ms()) || [];
      const m = msList.find(x => String(x.id) === String(mid));
      if (m && m.d) {
        try {
          const ctx = {
            cur: entry,
            next: nextEntry || null,
            black: false,
            msg: (pr && pr.msg) || '',
            i: idx || 0,
            n: total || 1,
            nsec: nextEntry ? nm(nextEntry.it) : ''
          };
          const mh = w.monHTML(m.d, ctx, m.id) || '';
          key = 'MON:' + mid + ':' + mh.length + ':' + mh.slice(0, 140);
          html = mh;
        } catch (e) {
          key = 'MON:ERR:' + mid;
          html = '<div class="wp-pmon-empty">모니터 미리보기를 그릴 수 없습니다</div>';
        }
      } else {
        key = 'MON:NONE';
        html = '<div class="wp-pmon-empty">모니터 정보를 찾을 수 없습니다</div>';
      }
    } else if (src === 'stage' && entry && w && w.stCam && w.stCam() && !(entry.s && entry.s.vid)) {
      let lh = '';
      if (!(pr && pr.on && pr.lowHide)) {
        try {
          const d = w.stCamD ? w.stCamD() : (w.lowOfCam ? w.lowOfCam() : {});
          lh = (w.lowerHTML && w.lowerHTML(d, entry, false)) || '';
        } catch (e) { lh = ''; }
      }
      const camId = w.plCamId ? w.plCamId() : null;
      key = 'STCAM:' + String(camId) + ':' + lh.length + ':' + lh.slice(0, 140);
      html = `<div class="wp-pmon-cam-ph">카메라 연결 대기 중 (DSK)</div><video class="wp-pmon-cam" autoplay muted playsinline></video><div class="obs-wrap dsk">${lh}</div>`;
    } else if (entry && entry.s && w && w.slideHTML) {
      const raw = w.slideHTML(entry.s, null);
      key = 'SL:' + (entry.k ? entry.k + ':' : '') + raw.length + ':' + raw.slice(0, 140) + ':' + raw.slice(-80);
      html = raw;
    } else {
      key = 'EMPTY:' + src;
      html = '<div class="wp-pmon-empty">미리 볼 슬라이드 없음</div>';
    }

    el.classList.toggle('obs-bg', isObs);
    const freezeHold = (src === 'stage' && pr && pr.on && pr.freeze && !isBlack && modeText !== '__LOGO__' && el.dataset.wpBaseKey);
    if (!freezeHold && el.dataset.wpBaseKey !== key) {
      el.dataset.wpBaseKey = key;
      el.innerHTML = html;
      el.dataset.wpOvKey = '';
    }
    // Apply live overlays (보더/보케/교회오버레이/티커/긴급문자/카운트다운) on top of preview
    const ovRes = (typeof window.__wpBuildMiniStageOverlays === 'function')
      ? window.__wpBuildMiniStageOverlays(w, pr, src)
      : { key: '', html: '' };
    if (el.dataset.wpOvKey !== ovRes.key) {
      el.dataset.wpOvKey = ovRes.key;
      const oldOv = el.querySelector(':scope > .wp-mini-ov');
      if (oldOv) oldOv.remove();
      if (ovRes.html) el.insertAdjacentHTML('beforeend', ovRes.html);
    }
    // Attach live camera MediaStream when STCAM+DSK is shown inside 현장 preview
    const camVid = el.querySelector && el.querySelector('video.wp-pmon-cam');
    if (camVid && w && w.camGet && w.plCamId) {
      const cid = w.plCamId();
      if (cid !== null && navigator.mediaDevices) {
        const curSt = camVid.srcObject;
        if (!(camVid.dataset.wpCid === String(cid) && curSt && curSt.getVideoTracks && curSt.getVideoTracks().some(t => t.readyState === 'live'))) {
          camVid.dataset.wpCid = String(cid);
          Promise.resolve(w.camGet(window, cid)).then(st => {
            if (camVid.isConnected && st) {
              camVid.srcObject = st;
              camVid.play().catch(() => {});
              const ph = el.querySelector('.wp-pmon-cam-ph');
              if (ph) ph.style.display = 'none';
            }
          }).catch(() => {});
        }
      }
    }
  }

  function syncBottomActiveBadges() {
    try {
      const w = window.__wb || null;
      const pr = (w && w.PR) ? w.PR() : {};
      const _obsc = (w && w.obsc) ? w.obsc() : {};
      const _obs = (w && w.obs) ? w.obs() : {};
      const _lvs = (w && w.lvs) ? w.lvs() : {};
      const _casts = (w && w.casts) ? w.casts() : {};
      const _rems = (w && w.rems) ? w.rems() : {};
      const _ms = (w && w.ms) ? (w.ms() || []) : [];
      const _openMs = _ms.filter(m => pr.mw && pr.mw[m.id] && !pr.mw[m.id].closed);
      const _stCam = !!(w && w.stCam && w.stCam());

      const pills = [];
      if (pr.on) {
        pills.push('<span class="wp-sb-pill live"><i></i>발표 중</span>');
      }
      if (_stCam) {
        pills.push(`<span class="wp-sb-pill cam"><i></i>${pr.on ? '현장 카메라+DSK' : '카메라+DSK 준비'}</span>`);
      }
      if (pr.on && pr.black) pills.push('<span class="wp-sb-pill warn"><i></i>검은 화면</span>');
      if (pr.on && pr.logo) pills.push('<span class="wp-sb-pill warn"><i></i>로고 화면</span>');
      if (pr.on && pr.freeze) pills.push('<span class="wp-sb-pill warn"><i></i>화면 멈춤</span>');
      if (pr.on && pr.override) pills.push('<span class="wp-sb-pill blue"><i></i>⚡ 즉석 송출</span>');
      if (pr.on && pr.lowHide) pills.push('<span class="wp-sb-pill warn"><i></i>자막 숨김</span>');
      if (_obsc.on) {
        const isLive = !!(_obs.stream || _obs.rec);
        const lbl = _obs.stream ? 'OBS 송출중' : (_obs.rec ? 'OBS 녹화중' : (_obs.st === 'on' ? 'OBS 연결' : 'OBS 대기'));
        pills.push(`<span class="wp-sb-pill ${isLive ? 'live' : (_obs.st === 'on' ? 'on' : 'idle')}"><i></i>${lbl}</span>`);
      }
      if (_casts.on) pills.push('<span class="wp-sb-pill blue"><i></i>다른 PC</span>');
      if (_lvs.on) pills.push('<span class="wp-sb-pill live"><i></i>바로 방송</span>');
      if (_openMs.length) pills.push(`<span class="wp-sb-pill on"><i></i>모니터 ${_openMs.length}</span>`);
      if (_rems.on) pills.push('<span class="wp-sb-pill on"><i></i>리모컨</span>');

      const html = pills.join('');
      const bEl = document.getElementById('wpBottomActive');
      if (bEl && bEl.dataset.wpH !== html) {
        bEl.dataset.wpH = html;
        bEl.innerHTML = html;
      }

      // Also mirror active badges onto floating #pmini bar during presentation
      const pmini = document.getElementById('pmini');
      if (pmini) {
        let pmAct = document.getElementById('wpPminiActive');
        if (!pmAct) {
          pmAct = document.createElement('span');
          pmAct.id = 'wpPminiActive';
          pmAct.className = 'wp-sb-active';
          const pmT = pmini.querySelector('#pmT');
          if (pmT && pmT.nextSibling) pmini.insertBefore(pmAct, pmT.nextSibling);
          else pmini.insertBefore(pmAct, pmini.firstChild);
        }
        if (pmAct.dataset.wpH !== html) {
          pmAct.dataset.wpH = html;
          pmAct.innerHTML = html;
        }
      }
    } catch (_) {}
  }

  function ensurePvTopPreview() {
    syncBottomActiveBadges();
    try {
      const pvWin = document.getElementById('pvWin');
      if (!pvWin || pvWin.hidden) return;
      const pvTop = pvWin.querySelector('.pvtop');
      if (!pvTop) return;

      const w = window.__wb || null;
      const pr = (w && w.PR) ? w.PR() : {};
      const _obsc = (w && w.obsc) ? w.obsc() : {};
      const _obs = (w && w.obs) ? w.obs() : {};
      const _lvs = (w && w.lvs) ? w.lvs() : {};
      const _casts = (w && w.casts) ? w.casts() : {};
      const _rems = (w && w.rems) ? w.rems() : {};
      const _ms = (w && w.ms) ? (w.ms() || []) : [];
      const _openMs = _ms.filter(m => pr.mw && pr.mw[m.id] && !pr.mw[m.id].closed);
      const _enMs = _ms.filter(m => m && m.on);

      let L;
      if (pr.on && Array.isArray(pr.list)) { L = pr.list; }
      else if (w && w.presList) {
        const _pl = w.plan ? w.plan() : null;
        const _pk = _pl ? `${_pl.id}|${_pl.updated}|${(_pl.items||[]).length}` : '';
        if (window.__wpCachedPresKey !== _pk || !Array.isArray(window.__wpCachedPresList)) {
          window.__wpCachedPresKey = _pk;
          window.__wpCachedPresList = w.presList();
        }
        L = window.__wpCachedPresList;
      } else { L = []; }
      const nm = it => it ? (w && w.itemName ? w.itemName(it) : (it.title || '')) : '';
      let curIdx = pr.on ? (pr.i || 0) : 0;
      if (!pr.on) {
        const liveCard = document.querySelector('#pvAll .sl.live');
        if (liveCard && liveCard.dataset && liveCard.dataset.g != null) {
          const g = +liveCard.dataset.g - 1;
          if (g >= 0 && g < L.length) curIdx = g;
        }
      }
      const isOverride = !!(pr.on && pr.override && pr.override.s);
      const curE = isOverride ? pr.override : (L[curIdx] || null);
      const nxtE = isOverride
        ? ((typeof wpQuickSlides !== 'undefined' && wpQuickSlides[wpQuickIdx + 1]) || L[curIdx + 1] || null)
        : (L[curIdx + 1] || null);

      // 1. Row 1: Top Status Bar (#wpPvOutputs)
      let outBar = document.getElementById('wpPvOutputs');
      if (!outBar) {
        outBar = document.createElement('div');
        outBar.id = 'wpPvOutputs';
        pvTop.insertBefore(outBar, pvTop.firstChild);
      }
      const chips = [];
      let activeCnt = 0;
      if (pr.on) {
        activeCnt++;
        const mMap = { here: '전체화면', mon: '모니터', win: '별도창', cast: '다른PC', off: '화면없음' };
        const st = pr.black ? 'BLACK' : (pr.logo ? 'LOGO' : (pr.freeze ? 'FREEZE' : (isOverride ? '즉석 송출' : ((w && w.stCam && w.stCam()) ? '카메라+DSK' : (mMap[pr.mode] || '송출')))));
        chips.push(`<span class="wp-out-chip live"><i></i>현장 · ${st}</span>`);
      } else {
        chips.push('<span class="wp-out-chip"><i></i>현장 · 대기</span>');
      }
      if (_obsc.on) {
        activeCnt++;
        const cls = (_obs.stream || _obs.rec) ? 'live' : (_obs.st === 'on' ? 'on' : 'warn');
        const txt = _obs.stream ? '송출중' : (_obs.rec ? '녹화중' : (_obs.st === 'on' ? '연결됨' : '연결대기'));
        chips.push(`<span class="wp-out-chip ${cls}"><i></i>OBS · ${txt}${_obs.cur ? ' (' + String(_obs.cur).replace(/</g,'&lt;') + ')' : ''}</span>`);
      }
      if (_casts.on) { activeCnt++; chips.push('<span class="wp-out-chip on"><i></i>다른 PC · ON</span>'); }
      _openMs.forEach(m => { activeCnt++; chips.push(`<span class="wp-out-chip on"><i></i>${String(m.name || '모니터').replace(/</g,'&lt;')}</span>`); });
      if (_lvs.on) { activeCnt++; chips.push('<span class="wp-out-chip live"><i></i>바로 방송 · ON</span>'); }
      if (_rems.on) chips.push('<span class="wp-out-chip on"><i></i>리모컨 · ON</span>');

      const rightStat = pr.on
        ? `송출 중 · ${curIdx + 1}/${L.length}장 · 활성 출력 ${activeCnt}개`
        : `대기 중 · 전체 ${L.length}장`;
      const outHtml = `<span class="wp-out-lbl">활성 화면:</span><span class="wp-out-chips">${chips.join('')}</span><span class="wp-out-right">${rightStat}</span>`;
      if (outBar.dataset.wpOut !== outHtml) {
        outBar.dataset.wpOut = outHtml;
        outBar.innerHTML = outHtml;
      }

      // 1b. FREEZE active warning banner inside #pvWin and #pres
      let frzPv = document.getElementById('wpFrzBannerPv');
      if (pr.on && pr.freeze) {
        if (!frzPv) {
          frzPv = document.createElement('div');
          frzPv.id = 'wpFrzBannerPv';
          frzPv.className = 'wp-frz-banner';
          frzPv.innerHTML = '<span>⏸ 화면 멈춤(FREEZE) 유지 중 — 성도석·송출 화면이 고정되어 있습니다</span><button type="button">멈춤 풀기 (F)</button>';
          frzPv.querySelector('button').onclick = () => { if (w && w.PR) { w.PR().freeze = false; if (w.drawStage) w.drawStage(); if (w.remPush) w.remPush(true); ensurePvTopPreview(); } };
          outBar.insertAdjacentElement('afterend', frzPv);
        }
      } else if (frzPv) {
        frzPv.remove();
      }
      const presEl = document.getElementById('pres');
      let frzPres = document.getElementById('wpFrzBannerPres');
      if (presEl && !presEl.hidden && pr.on && pr.freeze) {
        if (!frzPres) {
          frzPres = document.createElement('div');
          frzPres.id = 'wpFrzBannerPres';
          frzPres.className = 'wp-frz-banner';
          frzPres.style.margin = '8px 14px 0';
          frzPres.innerHTML = '<span>⏸ 화면 멈춤(FREEZE) 유지 중 — 성도석·송출 화면이 고정되어 있습니다</span><button type="button">멈춤 풀기 (F)</button>';
          frzPres.querySelector('button').onclick = () => { if (w && w.PR) { w.PR().freeze = false; if (w.drawStage) w.drawStage(); if (w.remPush) w.remPush(true); ensurePvTopPreview(); } };
          presEl.insertBefore(frzPres, presEl.firstChild);
        }
      } else if (frzPres) {
        frzPres.remove();
      }

      // 2. Row 2: Live Controls (.pvlive .pb2): add LOGO (G), FREEZE (F), ⚡ 즉석 송출
      const pb2 = pvTop.querySelector('.pvlive .pb2');
      if (pb2 && !pb2.querySelector('#wpPvQuickBtn')) {
        const bQ = document.createElement('button');
        bQ.type = 'button';
        bQ.id = 'wpPvQuickBtn';
        bQ.textContent = '⚡ 즉석 송출';
        bQ.title = '예배 중 성경 구절·찬양 즉시 송출 (Ctrl+J)';
        bQ.onclick = () => { if (typeof openQuickCall === 'function') openQuickCall(); };
        pb2.appendChild(bQ);
      }
      if (pb2 && !pb2.querySelector('#wpPvLogoBtn')) {
        const blkBtn = pb2.querySelector('[data-p="black"]');
        const bLogo = document.createElement('button');
        bLogo.type = 'button';
        bLogo.id = 'wpPvLogoBtn';
        bLogo.textContent = '로고 (G)';
        bLogo.onclick = () => { if (w && w.PR) { const pr = w.PR(); pr.logo = !pr.logo; if (pr.logo) pr.black = false; if (w.drawStage) w.drawStage(); if (w.remPush) w.remPush(true); ensurePvTopPreview(); } };
        const bFrz = document.createElement('button');
        bFrz.type = 'button';
        bFrz.id = 'wpPvFrzBtn';
        bFrz.textContent = '멈춤 (F)';
        bFrz.onclick = () => { if (w && w.PR) { w.PR().freeze = !w.PR().freeze; if (w.drawStage) w.drawStage(); if (w.remPush) w.remPush(true); ensurePvTopPreview(); } };
        if (blkBtn && blkBtn.nextSibling) {
          pb2.insertBefore(bLogo, blkBtn.nextSibling);
          pb2.insertBefore(bFrz, bLogo.nextSibling);
        } else {
          pb2.appendChild(bLogo);
          pb2.appendChild(bFrz);
        }
      }
      document.querySelectorAll('[data-p="black"]').forEach(el => el.classList.toggle('on', !!pr.black));
      document.querySelectorAll('[data-p="logo"], #wpPvLogoBtn').forEach(el => el.classList.toggle('on', !!pr.logo));
      document.querySelectorAll('[data-p="freeze"], #wpPvFrzBtn').forEach(el => el.classList.toggle('on', !!pr.freeze));

      // 3. Row 3: Active Output Monitors Strip (#wpPvMiniMon) + Drag Resizer (#wpPvMonResizer)
      const screens = [];
      if (pr.on) {
        screens.push({
          key: 'stage', cls: 'stage',
          badge: pr.black ? 'BLACK' : (pr.logo ? 'LOGO' : (pr.freeze ? 'FREEZE' : (isOverride ? '즉석' : 'LIVE'))),
          label: pr.black ? '현장 · BLACK' : (pr.logo ? '현장 · LOGO' : (pr.freeze ? '현장 · FREEZE' : (isOverride ? '현장 · 즉석 송출' : ((w && w.stCam && w.stCam()) ? '현장 · 카메라+DSK' : '현장 · 송출')))),
          meta: ''
        });
      }
      if (_obsc.on) {
        const oLive = !!(_obs.stream || _obs.rec);
        screens.push({
          key: 'obs', cls: 'obs' + (oLive ? ' live' : ''), badge: 'OBS',
          label: oLive ? (_obs.stream ? 'OBS · 송출' : 'OBS · 녹화') : 'OBS',
          meta: _obs.cur || ''
        });
      }
      if (_casts.on) {
        screens.push({ key: 'cast', cls: 'cast', badge: 'PC2', label: '다른 PC', meta: '방송용 자막' });
      }
      const activeMs = _openMs.length ? _openMs : _enMs;
      activeMs.forEach(m => {
        screens.push({ key: 'mon:' + m.id, cls: 'mon', badge: 'MON', label: String(m.name || '모니터'), meta: '' });
      });
      if (!screens.length) {
        screens.push({ key: 'stage', cls: 'stage idle', badge: '대기', label: '현장 (대기)', meta: '' });
      }

      const pvBar = pvTop.querySelector('.pvbar');
      let mon = document.getElementById('wpPvMiniMon');
      if (!mon) {
        mon = document.createElement('div');
        mon.id = 'wpPvMiniMon';
        if (pvBar) pvTop.insertBefore(mon, pvBar);
        else pvTop.appendChild(mon);
      }
      mon.classList.toggle('collapsed', !wpPvMonOpen);
      mon.style.setProperty('--wp-mon-cols', String(Math.min(screens.length, 4)));
      mon.style.setProperty('--wp-mon-h', wpPvMonH + 'px');

      let rz = document.getElementById('wpPvMonResizer');
      if (!rz) {
        rz = document.createElement('div');
        rz.id = 'wpPvMonResizer';
        rz.innerHTML = '<span class="wp-rz-dots" aria-hidden="true"></span>';
        rz.title = '위아래로 끌어 상단 미리보기 크기 조절 (두 번 클릭 시 기본 크기)';
        mon.insertAdjacentElement('afterend', rz);
        let drag = false, sy = 0, sh = wpPvMonH;
        rz.addEventListener('pointerdown', e => {
          drag = true; sy = e.clientY; sh = wpPvMonH;
          rz.classList.add('on');
          e.preventDefault();
        });
        window.addEventListener('pointermove', e => {
          if (!drag) return;
          setPvMonH(sh + (e.clientY - sy));
        });
        window.addEventListener('pointerup', () => {
          if (!drag) return;
          drag = false;
          rz.classList.remove('on');
        });
        rz.addEventListener('dblclick', () => setPvMonH(165));
      }
      rz.classList.toggle('collapsed', !wpPvMonOpen);

      const sig = screens.map(s => s.key).join('|');
      if (mon.dataset.wpSig !== sig) {
        mon.dataset.wpSig = sig;
        mon.innerHTML = screens.map(s =>
          `<div class="wp-pmon ${s.cls}" data-wp-card="${s.key}">` +
            `<div class="wp-pmon-head"><span class="wp-pmon-badge"></span><span class="wp-pmon-lbl"></span></div>` +
            `<div class="wp-pmon-body"><div class="wp-pmon-stage"></div></div>` +
          `</div>`
        ).join('');
      }

      // 4. Row 4: Instant Override Banner & Verse Jump Bar (between resizer and .pvbar)
      if (typeof syncPvConvenience === 'function') syncPvConvenience(pvTop, w, pr, L, curIdx);

      // 5. Row 5: Toolbar (.pvbar): 상단 크기 slider + 미리보기 접기 button
      if (pvBar && !document.getElementById('wpPvMonRange')) {
        const sz = document.createElement('span');
        sz.className = 'wp-pmon-sz';
        sz.innerHTML =
          '<label for="wpPvMonRange">상단 크기</label>' +
          `<input id="wpPvMonRange" type="range" min="90" max="420" step="5" value="${wpPvMonH}">` +
          `<span id="wpPvMonPct">${Math.round((wpPvMonH / 420) * 100)}%</span>`;
        pvBar.insertBefore(sz, pvBar.firstChild);
        const sl = sz.querySelector('#wpPvMonRange');
        sl.addEventListener('input', () => setPvMonH(+sl.value));
      }
      if (pvBar && !document.getElementById('wpPvMonToggle')) {
        const tb = document.createElement('button');
        tb.type = 'button';
        tb.id = 'wpPvMonToggle';
        tb.textContent = wpPvMonOpen ? '∧ 미리보기 접기' : '∨ 미리보기 펼치기';
        tb.onclick = () => {
          wpPvMonOpen = !wpPvMonOpen;
          mon.classList.toggle('collapsed', !wpPvMonOpen);
          const _rz = document.getElementById('wpPvMonResizer');
          if (_rz) _rz.classList.toggle('collapsed', !wpPvMonOpen);
          tb.textContent = wpPvMonOpen ? '∧ 미리보기 접기' : '∨ 미리보기 펼치기';
        };
        const chk = pvBar.querySelector('label.chk');
        if (chk) pvBar.insertBefore(tb, chk);
        else pvBar.appendChild(tb);
      }

      screens.forEach(s => {
        const card = mon.querySelector(`.wp-pmon[data-wp-card="${s.key}"]`);
        if (!card) return;
        card.className = `wp-pmon ${s.cls}`;
        const lbl = card.querySelector('.wp-pmon-lbl');
        const bdg = card.querySelector('.wp-pmon-badge');
        const stage = card.querySelector('.wp-pmon-stage');
        if (lbl) lbl.textContent = s.label;
        if (bdg) bdg.textContent = s.badge || '';
        const isStageLogo = (pr.on && pr.logo && (s.key === 'stage' || s.key === 'cast' || s.key === 'obs' || s.key.startsWith('mon:')));
        const isBlack = (pr.on && pr.black && (s.key === 'stage' || s.key === 'cast' || s.key === 'obs'));
        renderSlideBox(stage, w, curE, nxtE, curIdx, L.length, pr, isStageLogo ? '__LOGO__' : '', !!isBlack, s.key);
      });
      // Also mirror active overlays (보더/보케/오버레이/티커/긴급문자/카운트다운) onto #pNow in 발표자 화면
      const pNow = document.getElementById('pNow');
      if (pNow && typeof window.__wpBuildMiniStageOverlays === 'function') {
        const pSl = pNow.querySelector('.sl') || pNow;
        if (getComputedStyle(pSl).position === 'static') pSl.style.position = 'relative';
        const ovRes = window.__wpBuildMiniStageOverlays(w, pr, 'pnow');
        if (pSl.dataset.wpOvKey !== ovRes.key) {
          pSl.dataset.wpOvKey = ovRes.key;
          const oldOv = pSl.querySelector(':scope > .wp-mini-ov');
          if (oldOv) oldOv.remove();
          if (ovRes.html) pSl.insertAdjacentHTML('beforeend', ovRes.html);
        }
      }
    } catch (err) {
      try { console.error('[WP] ensurePvTopPreview', err); } catch (_) {}
    }
  }
  window.__wpSyncPvImpl = ensurePvTopPreview;
  window.__wpSyncPv = ensurePvTopPreview;
  window.__wpSyncBadges = syncBottomActiveBadges;

  function initV163() {
    // 1. Convert vertical mouse wheel to smooth horizontal scroll on horizontal-only strips (#pStrip, #pmini)
    document.addEventListener('wheel', e => {
      const target = e.target && e.target.nodeType === 1 ? e.target : (e.target && e.target.parentElement);
      if (!target || !target.closest) return;
      const hStrip = target.closest('#pStrip, #pres .pstrip');
      if (hStrip && Math.abs(e.deltaY) > Math.abs(e.deltaX) && hStrip.scrollWidth > hStrip.clientWidth + 2 && hStrip.scrollHeight <= hStrip.clientHeight + 2) {
        hStrip.scrollLeft += e.deltaY;
        e.preventDefault();
        return;
      }
      // 2. When a true blocking modal is open, allow scrolling inside ANY scrollable popup/modal/font-picker element,
      //    and only block wheel events on the dead backdrop so the background page never scrolls behind a modal.
      if (!isAnyBlockingPopupOpen()) return;
      const box = target.closest('.fpop, #wpUpModal, #wpQuickOverlay .wp-qbox, #wpSunOverlay .wp-qbox, dialog[open], #pres, #pvWin, #chk, #ask');
      if (!box) {
        e.preventDefault();
        return;
      }
      let cur = target;
      while (cur && cur !== document.documentElement) {
        const cs = getComputedStyle(cur);
        const canY = (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight + 1;
        const canX = (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && cur.scrollWidth > cur.clientWidth + 1;
        if (canY || canX) return;
        if (cur === box) break;
        cur = cur.parentElement;
      }
      e.preventDefault();
    }, { passive: false });

    const obsTargets = [
      document.getElementById('wpUpOverlay'),
      document.getElementById('pvWin'),
      document.getElementById('pres'),
      document.getElementById('dlg'),
      document.getElementById('chk')
    ].filter(Boolean);
    let _v163Raf = 0;
    const schedV163 = () => {
      if (_v163Raf) return;
      _v163Raf = requestAnimationFrame(() => { _v163Raf = 0; syncModalScrollLock(); ensurePvTopPreview(); });
    };
    const mo = new MutationObserver(schedV163);
    obsTargets.forEach(t => mo.observe(t, { attributes: true, attributeFilter: ['hidden', 'class', 'open'] }));

    setInterval(() => {
      const pv = document.getElementById('pvWin');
      if (pv && !pv.hidden) ensurePvTopPreview();
      else syncBottomActiveBadges();
    }, 1500);
    syncModalScrollLock();
    ensurePvTopPreview();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initV163);
  else initV163();


  /* WP_V190_JS */
  const LS_SUNDAY = 'wp_sunday_preset_v1';
  const LS_QUICK_STYLE = 'wp_quick_song_style_v1';
  const LS_QUICK_REC = 'wp_quick_recent_v1';
  let wpQuickSlides = [];
  let wpQuickTitle = '';
  let wpQuickIdx = -1;
  let wpQuickKind = '';
  let wpQuickSel = 0;
  function loadQuickRecent() {
    try { const a = JSON.parse(localStorage.getItem(LS_QUICK_REC) || '[]'); return Array.isArray(a) ? a : []; } catch (_) { return []; }
  }
  function pushQuickRecent(kind, q, label) {
    if (!q) return;
    const arr = loadQuickRecent().filter(x => !(x.kind === kind && x.q === q));
    arr.unshift({ kind, q, label: label || q });
    try { localStorage.setItem(LS_QUICK_REC, JSON.stringify(arr.slice(0, 6))); } catch (_) {}
    renderQuickRecentBar();
  }
  function renderQuickRecentBar() {
    const bar = document.getElementById('wpQuickRec');
    if (!bar) return;
    const arr = loadQuickRecent();
    if (!arr.length) { bar.innerHTML = ''; bar.style.display = 'none'; return; }
    bar.style.display = 'flex';
    bar.innerHTML = '<span class="wp-qrec-lbl">최근:</span>' + arr.map((x, i) =>
      `<button type="button" data-qrec="${i}">${x.kind === 'bible' ? '📖 ' : '♪ '}${String(x.label).replace(/</g, '&lt;')}</button>`
    ).join('');
    bar.querySelectorAll('button[data-qrec]').forEach(b => {
      b.onclick = () => {
        const it = arr[+b.dataset.qrec]; if (!it) return;
        const inp = document.getElementById('wpQuickIn');
        if (inp) inp.value = it.q;
        if (it.kind === 'song') {
          const slides = buildQuickSongSlides(it.q);
          if (slides.length) { wpQuickTitle = it.q; wpQuickKind = 'song'; wpQuickIdx = -1; wpQuickSel = 0; wpQuickSlides = slides; renderQuickSlidesUI(); return; }
        }
        runQuickSearch();
      };
    });
  }
  let wpLyMan = [];  // 내장 가사 템플릿의 한글 이름·분류
  function getQuickSongStyle() {
    try {
      const o = JSON.parse(localStorage.getItem(LS_QUICK_STYLE) || 'null');
      if (o && typeof o === 'object') return { tpl: typeof o.tpl === 'string' ? o.tpl : '', layout: typeof o.layout === 'string' ? o.layout : '' };
    } catch (_) {}
    return { tpl: '', layout: '' };
  }
  function saveQuickSongStyle(st) {
    try { localStorage.setItem(LS_QUICK_STYLE, JSON.stringify(st)); } catch (_) {}
  }
  function syncQuickStyleBar() {
    const tSel = document.getElementById('wpQuickTpl');
    const lSel = document.getElementById('wpQuickLayout');
    if (!tSel || !lSel) return;
    const w = window.__wb || null;
    const st = getQuickSongStyle();
    const lyt = (w && w.lyt) ? (w.lyt() || []) : [];
    const sets = (w && w.settings) ? (w.settings() || {}) : {};
    const defName = st.layout === 'lower' ? (sets.lyTplLow || '기본 디자인') : (sets.lyTpl || '기본 디자인');
    const opts = [
      ['', `기본 설정 따름 (${defName})`],
      ['-', '기본 디자인 (템플릿 없음)']
    ];
    lyt.forEach(t => { if (t && t.name) opts.push([t.name, t.name]); });
    if (st.tpl && st.tpl !== '-' && !lyt.some(t => t && t.name === st.tpl)) {
      opts.push([st.tpl, st.tpl + ' (없음)']);
    }
    const esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const opt = ([v, lbl]) => `<option value="${esc(v)}"${st.tpl === v ? ' selected' : ''}>${esc(lbl)}</option>`;
    // 성구 목록처럼 분류별로 묶고 한글 이름으로 보여줌
    const man = new Map(wpLyMan.map(x => [x.id || x.file.replace(/\.pptx$/i, ''), x]));
    const groups = new Map();
    const head = [];
    opts.forEach(([v, lbl]) => {
      if (v === '' || v === '-') { head.push([v, lbl]); return; }
      const m = man.get(v);
      const cat = m ? (m.cat || '기타') : '직접 넣은 템플릿';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push([v, m && m.label ? m.label : lbl]);
    });
    tSel.innerHTML = head.map(opt).join('') +
      [...groups].map(([cat, list]) => `<optgroup label="${esc(cat)}">${list.map(opt).join('')}</optgroup>`).join('');
    lSel.value = st.layout || '';
    filterQuickTpl('wpQuickTpl');
  }
  // 즉석 송출 템플릿 검색: 검색어에 맞는 항목만 목록으로 펼치고 ↑↓로 고르면 바로 적용
  function quickTplParts(selId) {
    const sel = document.getElementById(selId);
    const q = document.querySelector(`#wpQuickOverlay input[data-tplsel="${selId}"]`);
    return { sel, q };
  }
  function quickTplVisible(sel) {
    return Array.from(sel.options).filter(o => !o.hidden && !o.disabled);
  }
  function filterQuickTpl(selId) {
    const { sel, q } = quickTplParts(selId);
    if (!sel || !q) return;
    const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    Array.from(sel.options).forEach(o => {
      const grp = o.parentElement && o.parentElement.tagName === 'OPTGROUP' ? o.parentElement.label : '';
      const text = `${o.textContent} ${o.value} ${grp}`.toLowerCase();
      o.hidden = words.length > 0 && (o.value === '' || o.value === '-' || !words.every(x => text.includes(x)));
    });
    Array.from(sel.querySelectorAll('optgroup')).forEach(g => {
      g.hidden = Array.from(g.children).every(o => o.hidden);
    });
    const n = quickTplVisible(sel).length;
    q.style.borderColor = words.length && !n ? '#ef4444' : '';
  }
  // 검색·방향키로 고를 때 펼치는 목록. 마우스로 누르는 드롭다운과 같은 모양(분류 제목 + 이름)
  let wpQuickTplOpen = '';
  function quickTplPanel() {
    const ov = document.getElementById('wpQuickOverlay');
    if (!ov) return null;
    let p = document.getElementById('wpQuickTplList');
    if (p) return p;
    p = document.createElement('div');
    p.id = 'wpQuickTplList';
    p.setAttribute('role', 'listbox');
    p.style.cssText = 'position:fixed;z-index:100001;display:none;overflow-y:auto;box-sizing:border-box;width:340px;background:#202124;border:1px solid #5f6368;border-radius:6px;padding:4px 0;color:#e8eaed;font-size:13px;box-shadow:0 10px 30px rgba(0,0,0,.6);text-align:left';
    p.onmousedown = e => e.preventDefault();  // 누르는 동안 검색칸이 닫히지 않게
    p.onclick = e => {
      e.stopPropagation();
      const row = e.target.closest('[data-v]');
      const { sel } = quickTplParts(wpQuickTplOpen);
      if (!row || !sel) return;
      sel.value = row.dataset.v;
      sel.dispatchEvent(new Event('change'));
      closeQuickTpl(sel.id);
    };
    ov.appendChild(p);
    return p;
  }
  function renderQuickTplPanel() {
    const p = document.getElementById('wpQuickTplList');
    const { sel, q } = quickTplParts(wpQuickTplOpen);
    if (!p || !sel || !q || p.style.display === 'none') return;
    const esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const row = (o, indent) => {
      const on = o.value === sel.value;
      return `<div role="option" data-v="${esc(o.value)}" aria-selected="${on}" style="padding:5px 12px 5px ${indent}px;cursor:pointer;${on ? 'background:#99c8ff;color:#111' : ''}">${esc(o.textContent)}</div>`;
    };
    p.innerHTML = Array.from(sel.children).filter(c => !c.hidden).map(c => c.tagName === 'OPTGROUP'
      ? `<div style="padding:6px 10px;font-weight:700">${esc(c.label)}</div>` + Array.from(c.children).filter(o => !o.hidden).map(o => row(o, 28)).join('')
      : row(c, 12)).join('') || '<div style="padding:8px 12px;color:#9aa0a6">검색 결과가 없어요</div>';
    placeQuickTplPanel();
    const cur = p.querySelector('[aria-selected="true"]');
    if (cur) {
      if (cur.offsetTop < p.scrollTop) p.scrollTop = cur.offsetTop;
      else if (cur.offsetTop + cur.offsetHeight > p.scrollTop + p.clientHeight) p.scrollTop = cur.offsetTop + cur.offsetHeight - p.clientHeight;
    }
  }
  // 목록을 검색칸 바로 아래(자리가 없으면 위)에 붙임.
  // 화면 글자 크기(body zoom)를 바꾼 상태에서도 맞도록, 목록을 0,0에 두고 실제 배율·원점을 재서 계산
  function placeQuickTplPanel() {
    const p = document.getElementById('wpQuickTplList');
    const { q } = quickTplParts(wpQuickTplOpen);
    if (!p || !q || p.style.display === 'none') return;
    const keep = p.scrollTop;
    p.style.left = '0px';
    p.style.top = '0px';
    const o = p.getBoundingClientRect();
    const k = p.offsetWidth ? o.width / p.offsetWidth : 1;  // 화면 px ÷ CSS px
    const r = q.getBoundingClientRect();
    const W = window.innerWidth, H = window.innerHeight;
    const below = H - r.bottom - 12, above = r.top - 12;
    const up = below < 240 && above > below;
    p.style.maxHeight = Math.max(120, (up ? above : below) / k) + 'px';
    const h = p.getBoundingClientRect().height;
    const x = Math.max(8, Math.min(r.left, W - o.width - 8));
    const y = up ? r.top - 4 - h : r.bottom + 4;
    p.style.left = (x - o.left) / k + 'px';
    p.style.top = (y - o.top) / k + 'px';
    p.scrollTop = keep;
  }
  // 창 내용이 바뀌면 가운데 정렬된 창이 움직이므로, 열려 있는 동안 따라감
  let wpQuickTplRaf = 0, wpQuickTplPos = '';
  function followQuickTplPanel() {
    const { q } = quickTplParts(wpQuickTplOpen);
    if (!q) { wpQuickTplRaf = 0; return; }
    const r = q.getBoundingClientRect();
    const pos = [r.left, r.top, window.innerWidth, window.innerHeight].join(',');
    if (pos !== wpQuickTplPos) { wpQuickTplPos = pos; placeQuickTplPanel(); }
    wpQuickTplRaf = requestAnimationFrame(followQuickTplPanel);
  }
  function openQuickTplList(selId, open) {
    const p = quickTplPanel();
    if (!p) return;
    if (open) {
      wpQuickTplOpen = selId;
      p.style.display = 'block';
      renderQuickTplPanel();
      wpQuickTplPos = '';
      if (!wpQuickTplRaf) wpQuickTplRaf = requestAnimationFrame(followQuickTplPanel);
    } else if (wpQuickTplOpen === selId) {
      wpQuickTplOpen = '';
      p.style.display = 'none';
    }
  }
  function closeQuickTpl(selId) {
    const { q } = quickTplParts(selId);
    if (q) q.value = '';
    filterQuickTpl(selId);
    openQuickTplList(selId, false);
    const box = document.querySelector('#wpQuickOverlay .wp-qbox');
    if (box) { box.tabIndex = -1; box.focus({ preventScroll: true }); }  // 이어서 ↑↓로 장 넘기기
  }
  // 템플릿 검색칸·목록에서 누른 키면 처리하고 true
  function handleQuickTplKey(e) {
    const t = e.target;
    const selId = t && (t.dataset && t.dataset.tplsel ? t.dataset.tplsel : (t.id === 'wpQuickTpl' || t.id === 'wpQuickBibleTpl' ? t.id : ''));
    if (!selId) return false;
    e.stopPropagation();  // 발표 화면 단축키로 넘어가지 않게
    const { sel } = quickTplParts(selId);
    const vis = quickTplVisible(sel);
    const cur = vis.indexOf(sel.options[sel.selectedIndex]);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!vis.length) return true;
      const next = cur < 0 ? 0 : Math.max(0, Math.min(vis.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)));
      if (next !== cur) {
        sel.value = vis[next].value;
        sel.dispatchEvent(new Event('change'));
      }
      openQuickTplList(selId, true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (cur < 0 && vis.length) {
        sel.value = vis[0].value;
        sel.dispatchEvent(new Event('change'));
      }
      closeQuickTpl(selId);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeQuickTpl(selId);
    }
    return true;
  }
  function buildQuickSongSlides(title) {
    const w = window.__wb || null;
    if (!w) return [];
    const libObj = w.lib ? w.lib() : null;
    const lib = (libObj && libObj.lib) ? libObj.lib : {};
    const ent = lib[title];
    if (!ent) return [];
    const st = getQuickSongStyle();
    const tmpIt = { id: 'wp_quick_song', type: 'song', title, src: '', lyrics: '', bg: 'black' };
    if (st.tpl) tmpIt.tpl = st.tpl;
    if (st.layout) tmpIt.layout = st.layout;
    if (w.applySong) {
      w.applySong(tmpIt, title);
    } else {
      const rawSrc = typeof ent === 'string' ? ent : (ent.src || '');
      tmpIt.src = rawSrc;
      tmpIt.lyrics = Array.isArray(ent.slides)
        ? ent.slides.filter(sl => !sl.type || sl.type === 'lyric').map(sl => (sl.lines || []).join('\n')).join('\n\n')
        : rawSrc.replace(/^#.*\n?/, '').trim();
    }
    if (st.tpl) tmpIt.tpl = st.tpl;
    if (st.layout) tmpIt.layout = st.layout;
    const built = w.build ? w.build(tmpIt).filter(s => !s.hidden) : [];
    return built.map(s => ({ it: tmpIt, s }));
  }

  function getEscGuard() {
    return localStorage.getItem('wp.escGuard') !== '0';
  }
  function setEscGuard(v) {
    localStorage.setItem('wp.escGuard', v ? '1' : '0');
    const b = document.getElementById('wpEscGuardBtn');
    if (b) {
      b.classList.toggle('on', v);
      b.textContent = v ? 'Esc 보호 ON' : 'Esc 보호 OFF';
    }
  }

  function clearInstantOverride() {
    const w = window.__wb || null;
    const pr = (w && w.PR) ? w.PR() : null;
    if (pr && pr.override) {
      pr.override = null;
      wpQuickIdx = -1;
      if (w.drawStage) w.drawStage();
      if (w.remPush) w.remPush(true);
      if (w.toast) w.toast('원래 순서로 돌아왔어요.');
      if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
      if (typeof window.__wpSyncPv === 'function') window.__wpSyncPv();
    }
  }

  // Feature 2: Verse Jump Bar + Instant Override Banner inside #pvWin .pvtop
  function syncPvConvenience(pvTop, w, pr, L, curIdx) {
    // 2a. Instant override banner
    let ovB = document.getElementById('wpOvBanner');
    if (!ovB) {
      ovB = document.createElement('div');
      ovB.id = 'wpOvBanner';
      ovB.innerHTML = '<span id="wpOvText">⚡ 즉석 송출 중</span><div style="display:flex;gap:6px"><button type="button" id="wpOvPrev">◀</button><button type="button" id="wpOvNext">▶</button><button type="button" id="wpOvBack">원래 순서 복귀 (Esc)</button></div>';
      const outBar = document.getElementById('wpPvOutputs');
      if (outBar && outBar.nextSibling) pvTop.insertBefore(ovB, outBar.nextSibling);
      else pvTop.insertBefore(ovB, pvTop.firstChild);
      ovB.querySelector('#wpOvBack').onclick = clearInstantOverride;
      ovB.querySelector('#wpOvPrev').onclick = () => stepInstantSlide(-1);
      ovB.querySelector('#wpOvNext').onclick = () => stepInstantSlide(1);
    }
    const isOv = !!(pr && pr.on && pr.override);
    ovB.classList.toggle('on', isOv);
    if (isOv) {
      const t = document.getElementById('wpOvText');
      if (t) t.textContent = `⚡ 즉석 송출 중${pr.override.to === 'cast' ? ' (방송에만)' : pr.override.to === 'stage' ? ' (현장에만)' : ''}: ${wpQuickTitle || (pr.override.it && pr.override.it.title) || ''}${wpQuickSlides.length > 1 ? ` (${wpQuickIdx + 1}/${wpQuickSlides.length})` : ''}`;
    }

    // 2b. Verse / Section Jump Bar for the current item
    let vj = document.getElementById('wpVerseJump');
    if (!vj) {
      vj = document.createElement('div');
      vj.id = 'wpVerseJump';
      const pvBar = pvTop.querySelector('.pvbar');
      if (pvBar) pvTop.insertBefore(vj, pvBar);
      else pvTop.appendChild(vj);
      vj.addEventListener('click', e => {
        const b = e.target.closest('button[data-vji]');
        if (!b) return;
        const idx = +b.dataset.vji;
        const api = window.__wb || null;
        if (api && api.PR && api.PR().on && api.go) {
          api.go(idx);
          if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
        } else {
          const g = +b.dataset.vjg;
          const card = document.querySelector(`#pvAll .sl[data-g="${g}"]`);
          if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
    }

    const curEntry = L[curIdx];
    if (!curEntry || !curEntry.it) {
      vj.classList.remove('on');
      return;
    }
    const itemSlides = [];
    L.forEach((e, idx) => {
      if (e.it === curEntry.it) itemSlides.push({ e, idx });
    });
    if (itemSlides.length < 2) {
      vj.classList.remove('on');
      return;
    }

    // Detect verse/chorus anchors from slide elements (e.s.els) AND original item.src (works even when 절 번호 지우기 is ON)
    const normKey = s => String(s || '')
      .replace(/^(?:\[?\s*\d{1,2}\s*절\s*\]?\s*[:：.)]?\s*|\(?\d{1,2}\s*[.)．]\s*(?!\d)|[①②③④⑤⑥⑦⑧⑨⑩]\s*|후렴\s*[:：]?\s*)/, '')
      .replace(/[^\p{L}\p{N}]/gu, '')
      .slice(0, 14);

    // Build section anchors from curEntry.it.src if available
    const srcAnchors = [];
    if (curEntry.it && typeof curEntry.it.src === 'string' && curEntry.it.src.trim()) {
      const rawLines = curEntry.it.src.replace(/\r/g, '').split('\n');
      let pendingTag = '';
      let needFirstLine = false;
      const CIRC = '①②③④⑤⑥⑦⑧⑨⑩';
      for (let r = 0; r < rawLines.length; r++) {
        const ln = rawLines[r].trim();
        if (!ln) { needFirstLine = true; continue; }
        if (/^#|^순서\s*[:：]|^(-{3,}|={3,})$/.test(ln)) continue;
        const lbl = ln.match(/^[\[\(\{<]?\s*(\d{1,2}\s*절|후렴|코러스|브릿지|프리\s?코러스|엔딩|간주|전주|후주|아멘|verse\s*\d*|chorus|bridge|ending)\s*[\]\)\}>]?\s*[:：]?$/i);
        if (lbl) {
          pendingTag = lbl[1].replace(/\s+/g, '');
          needFirstLine = true;
          continue;
        }
        const vm = ln.match(/^(?:\[?\s*(\d{1,2})\s*절\s*\]?\s*[:：.)]?\s*|\(?(\d{1,2})\s*[.)．]\s*(?!\d)|([①②③④⑤⑥⑦⑧⑨⑩])\s*)/);
        const cm = ln.match(/^(후렴|코러스|브릿지|엔딩)\s*[:：]\s*/);
        let tag = '';
        if (vm) {
          const vn = vm[1] ? +vm[1] : (vm[2] ? +vm[2] : (CIRC.indexOf(vm[3]) + 1));
          tag = vn + '절';
        } else if (cm) {
          tag = cm[1];
        } else if (pendingTag) {
          tag = pendingTag;
        }
        if (tag) {
          const nk = normKey(ln);
          if (nk) srcAnchors.push({ tag, nk, used: false });
          pendingTag = '';
          needFirstLine = false;
        } else if (needFirstLine) {
          needFirstLine = false;
        }
      }
    }

    const pills = [];
    const seenExplicit = [];
    let anchorPtr = 0;
    itemSlides.forEach(({ e, idx }, k) => {
      let txt = '';
      if (e.s && Array.isArray(e.s.els)) {
        txt = e.s.els.map(el => (el && !el.lg && (el.text || el.t)) ? String(el.text || el.t) : '').filter(Boolean).join('\n').trim();
      } else if (e.s && Array.isArray(e.s.lines)) {
        txt = e.s.lines.join('\n').trim();
      } else {
        txt = String((e.s && (e.s.t || e.s.text)) || '').trim();
      }
      const firstLine = (txt.split('\n')[0] || '').trim();
      let tag = '';
      const CIRC = '①②③④⑤⑥⑦⑧⑨⑩';
      const m = firstLine.match(/^(?:\[)?(\d{1,2}\s*절|후렴|브릿지|코러스|엔딩|간주|아멘|Bridge|Chorus|Ending)(?:\])?/i)
        || firstLine.match(/^\(?(\d{1,2})\s*[.)．]\s*(?!\d)/)
        || firstLine.match(/^([①②③④⑤⑥⑦⑧⑨⑩])/);
      if (m) {
        if (/^\d+$/.test(m[1])) tag = m[1] + '절';
        else if (CIRC.indexOf(m[1]) >= 0) tag = (CIRC.indexOf(m[1]) + 1) + '절';
        else tag = m[1].replace(/\s+/g, '');
      } else if (srcAnchors.length) {
        const nk = normKey(firstLine);
        if (nk.length >= 3) {
          for (let a = anchorPtr; a < srcAnchors.length; a++) {
            const sa = srcAnchors[a];
            if (!sa.used && (nk.startsWith(sa.nk.slice(0, 6)) || sa.nk.startsWith(nk.slice(0, 6)))) {
              tag = sa.tag;
              sa.used = true;
              anchorPtr = a + 1;
              break;
            }
          }
        }
      }
      if (tag) {
        seenExplicit.push({ tag, idx, g: e.g, k });
      }
      pills.push({ tag, firstLine: firstLine.slice(0, 7), idx, g: e.g, k });
    });

    const useList = seenExplicit.length >= 2
      ? seenExplicit.map(x => ({ label: x.tag, idx: x.idx, g: x.g }))
      : pills.slice(0, 14).map((x, k) => ({ label: x.tag || `${k + 1}장${x.firstLine ? ' · ' + x.firstLine : ''}`, idx: x.idx, g: x.g }));

    const activeIdx = pr.on ? (pr.i || 0) : curIdx;
    const html = '<span class="wp-vj-lbl">빠른 점프</span>' + useList.map((p, i) => {
      const nextStart = useList[i + 1] ? useList[i + 1].idx : 999999;
      const isActive = seenExplicit.length >= 2
        ? (activeIdx >= p.idx && activeIdx < nextStart)
        : (activeIdx === p.idx);
      return `<button type="button" class="${isActive ? 'on' : ''}" data-vji="${p.idx}" data-vjg="${p.g}">${String(p.label).replace(/</g, '&lt;')}</button>`;
    }).join('');
    vj.classList.add('on');
    if (vj.dataset.wpVj !== html) {
      vj.dataset.wpVj = html;
      vj.innerHTML = html;
    }
  }

  // Feature 1: Instant Bible / Song Quick Call (Ctrl+J)
  function extractQuickSlideText(entry, idx) {
    const s = entry && entry.s;
    if (!s) return '(슬라이드 ' + (idx + 1) + ')';
    if (Array.isArray(s.els)) {
      const parts = [];
      for (const el of s.els) {
        if (el && el.k === 't' && typeof el.text === 'string') {
          const t = el.text.trim();
          if (t && (!parts.length || parts[parts.length - 1] !== t)) parts.push(t);
        }
      }
      if (parts.length) return parts.join('\n');
      return '(빈 화면)';
    }
    if (Array.isArray(s.lines) && s.lines.length) return s.lines.join('\n');
    if (s.t || s.text) return String(s.t || s.text);
    return '(슬라이드 ' + (idx + 1) + ')';
  }

  function projectInstantSlide(idx) {
    const w = window.__wb || null;
    if (!w || !wpQuickSlides[idx]) return;
    wpQuickIdx = idx;
    const entry = wpQuickSlides[idx];
    const pr = w.PR ? w.PR() : null;
    if (!pr || !pr.on) {
      if (w.toast) w.toast('먼저 [발표]를 시작하면 즉석 화면이 바로 송출됩니다.');
      return;
    }
    if (wpQuickTo !== 'cast') {
      pr.black = false;
      pr.logo = false;
      pr.freeze = false;
    } else if (pr.black || pr.logo) {  // 방송에만 보낼 때는 현장 상태를 건드리지 않음
      if (w.toast) w.toast('검은 화면·로고가 켜져 있어 방송에도 안 나가요. 먼저 꺼 주세요.');
    }
    const qit = wpQuickFull ? Object.assign({}, entry.it, { qcast: 'fullk' }) : entry.it;
    pr.override = { it: qit, s: entry.s, g: 0, k: idx + ':' + wpQuickTitle, to: wpQuickTo };
    pushQuickRecent(wpQuickKind || 'song', wpQuickTitle, wpQuickTitle);
    if (w.drawStage) w.drawStage();
    if (w.remPush) w.remPush(true);
    if (typeof window.__wpSyncPvImpl === 'function') window.__wpSyncPvImpl();
    if (typeof window.__wpSyncPv === 'function') window.__wpSyncPv();
    renderQuickSlidesUI();
  }

  function stepInstantSlide(d) {
    if (!wpQuickSlides.length) return;
    const next = Math.max(0, Math.min(wpQuickSlides.length - 1, wpQuickIdx + d));
    if (next !== wpQuickIdx) projectInstantSlide(next);
  }

  function renderQuickSlidesUI() {
    const box = document.getElementById('wpQuickRes');
    if (!box || !wpQuickSlides.length) return;
    wpQuickSel = Math.max(0, Math.min(wpQuickSlides.length - 1, wpQuickIdx >= 0 ? wpQuickIdx : wpQuickSel));
    box.innerHTML =
      `<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px;flex-wrap:wrap">` +
        `<b style="font-size:13px;color:#60a5fa">${String(wpQuickTitle).replace(/</g, '&lt;')} (${wpQuickSlides.length}장)</b>` +
        `<div style="display:flex;gap:6px">` +
          `<button type="button" class="wp-btn" id="wpQBackList">검색 목록으로</button>` +
          `<button type="button" class="wp-btn err" id="wpQRestore">원래 순서 복귀 (Esc)</button>` +
        `</div>` +
      `</div>` +
      `<div class="wp-qslides">${wpQuickSlides.map((e, i) => {
        const raw = extractQuickSlideText(e, i);
        const clipped = raw.length > 220 ? raw.slice(0, 220) + '…' : raw;
        const isBibleCover = e.it && e.it.type === 'bible' && i === 0 && e.it.tslide !== false;
        const kindTag = e.it && e.it.type === 'bible' ? (isBibleCover ? '표지 · ' : '본문 · ') : '';
        return `<button type="button" class="wp-qslide ${i === wpQuickIdx ? 'live' : ''} ${i === wpQuickSel ? 'sel' : ''}" data-qi="${i}"><div style="font-size:10.5px;color:${i === wpQuickIdx ? '#fca5a5' : '#9a9da8'};font-weight:700;margin-bottom:5px">${kindTag}${i + 1}장${i === wpQuickIdx ? ' · LIVE' : ''}</div><div style="font-size:12.5px;line-height:1.45;color:#eef0f4;white-space:pre-wrap;word-break:keep-all">${clipped.replace(/</g, '&lt;')}</div></button>`;
      }).join('')}</div>`;
    box.querySelectorAll('.wp-qslide').forEach(b => {
      b.onclick = () => { wpQuickSel = +b.dataset.qi; projectInstantSlide(+b.dataset.qi); };
    });
    const selEl = box.querySelector('.wp-qslide.sel');
    if (selEl) selEl.scrollIntoView({ block: 'nearest' });
    const back = document.getElementById('wpQBackList');
    if (back) back.onclick = () => { wpQuickSlides = []; wpQuickSel = 0; runQuickSearch(); };
    const rst = document.getElementById('wpQRestore');
    if (rst) rst.onclick = () => { clearInstantOverride(); closeQuickCall(); };
  }

  // 즉석 송출 전용 성구 템플릿 ('' = 성구 화면 디자인 설정 따름, '-' = 기본 디자인, 그 밖 = 내장 템플릿 id)
  const LS_QUICK_BT = 'wp.quickBibleTpl';
  let wpQuickBt = { id: '', model: null };
  function getQuickBibleTpl() {
    try { return localStorage.getItem(LS_QUICK_BT) || ''; } catch (_) { return ''; }
  }
  async function loadQuickBibleTpl() {
    const w = window.__wb || null;
    const id = getQuickBibleTpl();
    if (!w || !w.btModel || !id || id === '-') return;
    try {
      const model = await w.btModel(id);
      if (getQuickBibleTpl() !== id) return;  // 방향키로 빠르게 넘기면 마지막에 고른 것만 적용
      wpQuickBt = { id, model };
    } catch (e) {
      wpQuickBt = { id: '', model: null };
      if (w.toast) w.toast('성구 템플릿을 불러오지 못했어요: ' + e.message);
    }
  }
  async function syncQuickBibleSelect() {
    const sel = document.getElementById('wpQuickBibleTpl');
    const w = window.__wb || null;
    if (!sel || !w || !w.btList) return;
    const list = await w.btList();
    const cur = getQuickBibleTpl();
    const esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const opt = (v, l) => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(l)}</option>`;
    const cats = [...new Set(list.map(x => x.cat || '기타'))];
    sel.innerHTML = opt('', '성구 화면 디자인 설정 따름') + opt('-', '기본 디자인 (템플릿 없음)') +
      cats.map(c => `<optgroup label="${esc(c)}">${list.filter(x => (x.cat || '기타') === c).map(x => opt(x.id, x.label)).join('')}</optgroup>`).join('');
  }
  function buildQuickBibleSlides(q) {
    const w = window.__wb || null;
    if (!w || !w.parseRef || !w.build) return [];
    const prRef = w.parseRef(q);
    const bData = w.bible ? w.bible() : null;
    const books = w.BOOKS ? w.BOOKS() : [];
    if (prRef.err || !prRef.list || !prRef.list.length || !bData) return [];
    const lines = [];
    for (const r of prRef.list) {
      const bk = bData[r.b]; if (!bk) continue;
      for (let c = r.c1; c <= r.c2; c++) {
        const ch = bk[c]; if (!ch) continue;
        const vs = Object.keys(ch).map(Number).sort((a, b) => a - b);
        for (const v of vs) {
          if ((c === r.c1 && v < r.v1) || (c === r.c2 && v > r.v2)) continue;
          const prefix = prRef.list.length > 1 ? ((books[r.b] ? books[r.b][1] : '') + c + ':') : (r.c1 !== r.c2 ? c + ':' : '');
          lines.push(prefix + v + ' ' + ch[v]);
        }
      }
    }
    if (!lines.length) return [];
    const tmpIt = { id: 'wp_quick_bible', type: 'bible', ref: q, verses: lines.join('\n'), per: 1, label: '성경봉독' };
    const sel = getQuickBibleTpl();
    if (sel === '-') tmpIt.tm = null;
    else if (sel && wpQuickBt.id === sel && wpQuickBt.model) tmpIt.tm = wpQuickBt.model;
    return w.build(tmpIt).filter(s => !s.hidden).map(s => ({ it: tmpIt, s }));
  }

  function runQuickSearch() {
    const inp = document.getElementById('wpQuickIn');
    const box = document.getElementById('wpQuickRes');
    if (!inp || !box) return;
    const q = inp.value.trim();
    const w = window.__wb || null;
    if (!w) return;
    if (!q) {
      box.innerHTML = '<div style="color:#8e929f;font-size:12px;padding:8px">성경 구절(예: <b>요 3:16</b>, <b>시 23:1-3</b>)이나 찬양 제목/가사를 입력하면 즉시 송출할 수 있습니다.</div>';
      return;
    }

    // 1) Try Bible reference first
    const prRef = w.parseRef ? w.parseRef(q) : { err: 1 };
    const bData = w.bible ? w.bible() : null;
    const books = w.BOOKS ? w.BOOKS() : [];
    if (!prRef.err && prRef.list && prRef.list.length) {
      if (!bData) {
        box.innerHTML = '<div style="color:#fbbf24;font-size:12px;padding:8px">성경 파일이 아직 불러와지지 않았습니다. [메뉴 ▾ → 자료·설정]에서 개역개정 XML을 불러오면 즉석 성경 송출이 가능합니다.</div>';
        return;
      }
      const built = buildQuickBibleSlides(q);
      if (built.length) {
        wpQuickTitle = q;
        wpQuickKind = 'bible';
        wpQuickIdx = -1;
        wpQuickSlides = built;
        renderQuickSlidesUI();
        return;
      }
    }

    // 2) Search worship song library (759 songs)
    const libObj = w.lib ? w.lib() : null;
    const lib = (libObj && libObj.lib) ? libObj.lib : {};
    const ql = q.toLowerCase();
    const hits = Object.keys(lib).filter(t => {
      if (t.toLowerCase().includes(ql)) return true;
      const ent = lib[t];
      const rawSrc = typeof ent === 'string' ? ent : (ent && typeof ent.src === 'string' ? ent.src : '');
      return rawSrc.toLowerCase().includes(ql);
    }).slice(0, 30);

    if (!hits.length) {
      box.innerHTML = '<div style="color:#8e929f;font-size:12px;padding:8px">일치하는 성경 구절이나 찬양곡이 없습니다.</div>';
      return;
    }
    wpQuickSlides = [];
    wpQuickSel = 0;
    box.innerHTML = hits.map((t, i) => {
      const ent = lib[t];
      const n = (ent && Array.isArray(ent.slides)) ? ent.slides.length : '';
      return `<button type="button" class="wp-qitem${i === 0 ? ' sel' : ''}" data-qt="${t.replace(/"/g, '&quot;')}"><span>${t.replace(/</g, '&lt;')}</span><small>${n ? n + '장' : '선택'}</small></button>`;
    }).join('');
    box.querySelectorAll('.wp-qitem').forEach(b => {
      b.onclick = () => {
        const title = b.dataset.qt;
        const slides = buildQuickSongSlides(title);
        if (!slides.length) return;
        wpQuickTitle = title;
        wpQuickKind = 'song';
        wpQuickIdx = -1;
        wpQuickSel = 0;
        wpQuickSlides = slides;
        renderQuickSlidesUI();
      };
    });
  }

  // 골라 둔 곡·성구의 장을 지금 템플릿·배치로 다시 만들고, 그것이 송출 중이면 화면도 바꿈
  function refreshQuickSlides() {
    if (!wpQuickKind || !wpQuickTitle || !wpQuickSlides.length) return;
    const rebuilt = wpQuickKind === 'bible' ? buildQuickBibleSlides(wpQuickTitle) : buildQuickSongSlides(wpQuickTitle);
    if (!rebuilt.length) return;
    wpQuickSlides = rebuilt;
    if (wpQuickIdx >= rebuilt.length) wpQuickIdx = rebuilt.length - 1;
    renderQuickSlidesUI();
    const w = window.__wb || null;
    const pr = (w && w.PR) ? w.PR() : null;
    const live = pr && pr.on && pr.override && String(pr.override.k || '').replace(/^\d+:/, '') === wpQuickTitle;
    if (wpQuickIdx >= 0 && live) projectInstantSlide(wpQuickIdx);
  }

  // 즉석 송출 창: 제목줄을 끌어 옮기기 (위치 기억, 제목줄 두 번 누르면 가운데로)
  const LS_QUICK_POS = 'wp.quickPos';
  function placeQuickBox(pos) {
    const box = document.querySelector('#wpQuickOverlay .wp-qbox');
    if (!box) return;
    Object.assign(box.style, { position: '', left: '', top: '', margin: '' });
    if (!pos) return;
    Object.assign(box.style, { position: 'absolute', left: '0px', top: '0px', margin: '0' });
    const o = box.getBoundingClientRect();
    const k = box.offsetWidth ? o.width / box.offsetWidth : 1;  // 화면 글자 크기(zoom) 배율
    // 제목줄은 항상 화면 안에 남게
    const x = Math.max(120 - o.width, Math.min(window.innerWidth - 120, pos.x));
    const y = Math.max(0, Math.min(window.innerHeight - 56, pos.y));
    box.style.left = (x - o.left) / k + 'px';
    box.style.top = (y - o.top) / k + 'px';
  }
  function loadQuickPos() {
    try {
      const p = JSON.parse(localStorage.getItem(LS_QUICK_POS) || 'null');
      return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
    } catch (_) { return null; }
  }
  function initQuickDrag() {
    const box = document.querySelector('#wpQuickOverlay .wp-qbox');
    const head = box && box.querySelector('.wp-qbox-h');
    if (!head) return;
    head.style.cursor = 'move';
    head.style.userSelect = 'none';
    head.style.touchAction = 'none';
    head.title = '끌어서 옮기기 · 두 번 누르면 가운데로';
    let drag = null;
    head.onpointerdown = e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const r = box.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, x: e.clientX, y: e.clientY, pos: null };
      head.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    head.onpointermove = e => {
      if (!drag || (!drag.pos && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 4)) return;
      drag.pos = { x: e.clientX - drag.dx, y: e.clientY - drag.dy };
      placeQuickBox(drag.pos);
    };
    head.onpointerup = head.onpointercancel = () => {
      if (drag && drag.pos) {
        const r = box.getBoundingClientRect();
        try { localStorage.setItem(LS_QUICK_POS, JSON.stringify({ x: r.left, y: r.top })); } catch (_) {}
      }
      drag = null;
    };
    head.ondblclick = e => {
      if (e.target.closest('button')) return;
      try { localStorage.removeItem(LS_QUICK_POS); } catch (_) {}
      placeQuickBox(null);
    };
  }

  // 송출 대상·전체 화면은 켜 있는 동안만 기억 (다음 주에 '방송에만'이 남아 있지 않게 저장하지 않음)
  let wpQuickTo = '';
  let wpQuickFull = false;

  function openQuickCall() {
    let ov = document.getElementById('wpQuickOverlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'wpQuickOverlay';
      ov.innerHTML =
        '<div class="wp-qbox" role="dialog" aria-label="즉석 성경·찬양 빠른 송출">' +
          '<div class="wp-qbox-h"><h3>⚡ 즉석 성경 · 찬양 빠른 송출 (Ctrl+J)</h3><button type="button" id="wpQuickClose" class="wp-btn">닫기 (Esc)</button></div>' +
          '<div class="wp-qbox-b">' +
            '<div class="wp-qsearch"><input id="wpQuickIn" placeholder="예: 요 3:16, 시 23:1-3 또는 찬양 제목/가사 입력"><button type="button" id="wpQuickGo" class="wp-btn pri">찾기</button></div>' +
            '<div class="wp-qopts">' +
              '<label>찬양 템플릿 <input id="wpQuickTplQ" data-tplsel="wpQuickTpl" placeholder="검색 · ↑↓" autocomplete="off" style="width:110px"> <select id="wpQuickTpl"></select></label>' +
              '<label>성구 템플릿 <input id="wpQuickBibleTplQ" data-tplsel="wpQuickBibleTpl" placeholder="검색 · ↑↓" autocomplete="off" style="width:110px"> <select id="wpQuickBibleTpl" style="max-width:240px"></select></label>' +
              '<label>배치 <select id="wpQuickLayout"><option value="">전체 화면 (가운데)</option><option value="lower">하단 자막 띠</option><option value="b">하단 정렬</option></select></label>' +
              '<label>송출 대상 <select id="wpQuickTo"><option value="">현장 + 방송</option><option value="cast">방송에만 (/lower·/cam)</option><option value="stage">현장에만</option></select></label>' +
              '<label>방송·카메라 화면 <select id="wpQuickFull"><option value="">설정 따름</option><option value="1">전체 화면</option></select></label>' +
              '<button type="button" id="wpQuickTplMgr" class="wp-btn">템플릿 편집</button>' +
            '</div>' +
            '<div class="wp-qrec" id="wpQuickRec" style="display:none"></div>' +
            '<div class="wp-qres" id="wpQuickRes"></div>' +
            '<div class="wp-qhint"><span>↑↓ 선택 · Enter 열기/즉시 송출 · ←→ 장 넘기기</span><span>Esc 닫기</span></div>' +
          '</div>' +
        '</div>';
      document.body.appendChild(ov);
      ov.onclick = e => { if (e.target === ov) closeQuickCall(); };
      document.getElementById('wpQuickClose').onclick = closeQuickCall;
      initQuickDrag();
      document.getElementById('wpQuickGo').onclick = runQuickSearch;
      document.getElementById('wpQuickIn').addEventListener('input', runQuickSearch);
      const handleQuickNav = e => {
        if (e.isComposing) return;
        if (handleQuickTplKey(e)) return;
        const box = document.getElementById('wpQuickRes');
        if (!box) return;
        if (wpQuickSlides.length > 0) {
          if (e.key === 'ArrowDown' || (e.key === 'ArrowRight' && document.activeElement?.id !== 'wpQuickIn')) {
            e.preventDefault();
            wpQuickSel = Math.min(wpQuickSlides.length - 1, wpQuickSel + 1);
            if (wpQuickIdx >= 0) projectInstantSlide(wpQuickSel); else renderQuickSlidesUI();
            return;
          }
          if (e.key === 'ArrowUp' || (e.key === 'ArrowLeft' && document.activeElement?.id !== 'wpQuickIn')) {
            e.preventDefault();
            wpQuickSel = Math.max(0, wpQuickSel - 1);
            if (wpQuickIdx >= 0) projectInstantSlide(wpQuickSel); else renderQuickSlidesUI();
            return;
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            const target = wpQuickIdx >= 0 ? Math.min(wpQuickSlides.length - 1, wpQuickSel) : wpQuickSel;
            projectInstantSlide(target);
            return;
          }
        } else {
          const items = Array.from(box.querySelectorAll('.wp-qitem'));
          if (items.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            wpQuickSel = Math.max(0, Math.min(items.length - 1, wpQuickSel + (e.key === 'ArrowDown' ? 1 : -1)));
            items.forEach((el, i) => el.classList.toggle('sel', i === wpQuickSel));
            items[wpQuickSel].scrollIntoView({ block: 'nearest' });
            return;
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            if (items[wpQuickSel]) items[wpQuickSel].click();
            else runQuickSearch();
            return;
          }
        }
        if (e.key === 'Escape') { e.preventDefault(); closeQuickCall(); }
      };
      ov.addEventListener('keydown', handleQuickNav);
      const onStyleChange = () => {
        const tSel = document.getElementById('wpQuickTpl');
        const lSel = document.getElementById('wpQuickLayout');
        saveQuickSongStyle({ tpl: tSel ? tSel.value : '', layout: lSel ? lSel.value : '' });
        syncQuickStyleBar();
        refreshQuickSlides();
      };
      document.getElementById('wpQuickTpl').onchange = onStyleChange;
      document.getElementById('wpQuickLayout').onchange = onStyleChange;
      document.getElementById('wpQuickTo').onchange = e => { wpQuickTo = e.target.value; refreshQuickSlides(); };
      document.getElementById('wpQuickFull').onchange = e => { wpQuickFull = !!e.target.value; refreshQuickSlides(); };
      document.getElementById('wpQuickBibleTpl').onchange = async e => {
        try { localStorage.setItem(LS_QUICK_BT, e.target.value); } catch (_) {}
        await loadQuickBibleTpl();
        refreshQuickSlides();
      };
      ['wpQuickTpl', 'wpQuickBibleTpl'].forEach(selId => {
        const { sel, q } = quickTplParts(selId);
        q.oninput = () => { filterQuickTpl(selId); openQuickTplList(selId, true); };
        q.onfocus = () => openQuickTplList(selId, true);
        sel.onmousedown = () => openQuickTplList(wpQuickTplOpen, false);
        const leave = () => setTimeout(() => {
          const a = document.activeElement;
          if (a !== sel && a !== q) { q.value = ''; filterQuickTpl(selId); openQuickTplList(selId, false); }
        }, 150);
        q.onblur = leave;
        sel.onblur = leave;
      });
      document.getElementById('wpQuickTplMgr').onclick = () => {
        const w = window.__wb || null;
        if (!w || !w.lyTplEdit) return;
        closeQuickCall();
        w.lyTplEdit(() => {
          const d = document.getElementById('dlg');
          if (d && d.open) d.close();
          openQuickCall();
        });
      };
    }
    syncQuickStyleBar();
    renderQuickRecentBar();
    ov.classList.add('on');
    placeQuickBox(loadQuickPos());
    if (typeof syncModalScrollLock === 'function') syncModalScrollLock();
    const inp = document.getElementById('wpQuickIn');
    if (inp) { inp.focus(); inp.select(); }
    if (!wpQuickSlides.length) runQuickSearch();
    else refreshQuickSlides();  // 닫았다 다시 열면 그 사이 바꾼 템플릿을 반영
    syncQuickBibleSelect();
    const wm = window.__wb;
    if (wm && wm.lyList && !wpLyMan.length) wm.lyList().then(l => { wpLyMan = l; syncQuickStyleBar(); });
    if (getQuickBibleTpl()) loadQuickBibleTpl().then(() => { if (wpQuickKind === 'bible') refreshQuickSlides(); });
  }

  function closeQuickCall() {
    openQuickTplList(wpQuickTplOpen, false);
    const ov = document.getElementById('wpQuickOverlay');
    if (ov) ov.classList.remove('on');
    if (typeof syncModalScrollLock === 'function') syncModalScrollLock();
  }

  // Feature 4: One-Click Sunday Service Start Preset
  function loadSundayPreset() {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_SUNDAY) || 'null');
      if (saved && typeof saved === 'object') return saved;
    } catch (e) {}
    return { stCam: false, obs: false, cast: false, rem: true, openAll: true };
  }
  function saveSundayPreset(p) {
    localStorage.setItem(LS_SUNDAY, JSON.stringify(p));
  }

  async function runSundayPreset() {
    const w = window.__wb || null;
    if (!w) return;
    const p = loadSundayPreset();
    try {
      if (w.setStCam) w.setStCam(!!p.stCam);
      if (w.setObs) w.setObs(!!p.obs);
      if (w.setCast) await w.setCast(!!p.cast);
      if (w.setRem) await w.setRem(!!p.rem);
      if (w.PR && !w.PR().on && w.startPresent) {
        await w.startPresent(0);
      }
      if (p.openAll) {
        const bAll = document.getElementById('bAll');
        if (bAll) setTimeout(() => bAll.click(), 180);
      }
      if (w.toast) w.toast('주일 예배 시작 프리셋을 적용했어요.');
    } catch (err) {
      if (w.toast) w.toast('프리셋 실행 중 일부 설정을 확인해 주세요.');
    }
  }

  function openSundayPresetModal() {
    let ov = document.getElementById('wpSunOverlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'wpSunOverlay';
      ov.innerHTML =
        '<div class="wp-qbox" style="width:min(460px,94vw)" role="dialog" aria-label="주일 예배 시작 프리셋">' +
          '<div class="wp-qbox-h"><h3>⚙ 주일 예배 시작 프리셋</h3><button type="button" id="wpSunClose" class="wp-btn">닫기 (Esc)</button></div>' +
          '<div class="wp-qbox-b" id="wpSunBody"></div>' +
        '</div>';
      document.body.appendChild(ov);
      ov.onclick = e => { if (e.target === ov) { ov.classList.remove('on'); syncModalScrollLock(); } };
      document.getElementById('wpSunClose').onclick = () => { ov.classList.remove('on'); syncModalScrollLock(); };
    }
    const p = loadSundayPreset();
    const body = document.getElementById('wpSunBody');
    body.innerHTML =
      '<div style="font-size:12px;color:#9a9da8;margin-bottom:4px">상단의 <b>▶ 주일 시작</b> 버튼을 누르면 아래 항목을 한꺼번에 켜고 발표를 시작합니다.</div>' +
      `<label class="chk"><input type="checkbox" id="spStCam"${p.stCam ? ' checked' : ''}> 현장 카메라 + DSK 켜기</label>` +
      `<label class="chk"><input type="checkbox" id="spObs"${p.obs ? ' checked' : ''}> OBS 자동 연결 켜기</label>` +
      `<label class="chk"><input type="checkbox" id="spCast"${p.cast ? ' checked' : ''}> 다른 PC 전송 켜기</label>` +
      `<label class="chk"><input type="checkbox" id="spRem"${p.rem ? ' checked' : ''}> 휴대폰 리모컨 켜기</label>` +
      `<label class="chk"><input type="checkbox" id="spAll"${p.openAll !== false ? ' checked' : ''}> 전체 미리보기 창 자동 열기</label>` +
      '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">' +
        '<button type="button" class="wp-btn" id="spSnap" style="flex:1">현재 상태 그대로 저장</button>' +
        '<button type="button" class="wp-btn pri" id="spSave">저장</button>' +
        '<button type="button" class="wp-btn ok" id="spRun">저장 후 바로 시작</button>' +
      '</div>';

    const readForm = () => ({
      stCam: !!document.getElementById('spStCam').checked,
      obs: !!document.getElementById('spObs').checked,
      cast: !!document.getElementById('spCast').checked,
      rem: !!document.getElementById('spRem').checked,
      openAll: !!document.getElementById('spAll').checked
    });
    document.getElementById('spSnap').onclick = () => {
      const w = window.__wb || null;
      const cur = {
        stCam: !!(w && w.stCam && w.stCam()),
        obs: !!(w && w.obsc && w.obsc().on),
        cast: !!(w && w.casts && w.casts().on),
        rem: !!(w && w.rems && w.rems().on),
        openAll: true
      };
      saveSundayPreset(cur);
      openSundayPresetModal();
      if (w && w.toast) w.toast('현재 출력 상태를 프리셋으로 저장했어요.');
    };
    document.getElementById('spSave').onclick = () => {
      saveSundayPreset(readForm());
      ov.classList.remove('on'); syncModalScrollLock();
      const w = window.__wb || null;
      if (w && w.toast) w.toast('주일 예배 시작 프리셋을 저장했어요.');
    };
    document.getElementById('spRun').onclick = () => {
      saveSundayPreset(readForm());
      ov.classList.remove('on'); syncModalScrollLock();
      runSundayPreset();
    };

    ov.classList.add('on');
    if (typeof syncModalScrollLock === 'function') syncModalScrollLock();
  }

  function initV190() {
    // 1. Add ▶ 주일 시작 + ⚙ button next to #bPres in header
    const acts = document.querySelector('header .acts');
    if (acts && !document.getElementById('wpSunWrap')) {
      const wrap = document.createElement('span');
      wrap.id = 'wpSunWrap';
      wrap.className = 'wp-sun-wrap';
      const svgPlay = '<svg class="wp-hic" viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M4 2.8v10.4L13 8 4 2.8z"/></svg>';
      const svgGear = '<svg class="wp-hic" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="2.4"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"/></svg>';
      const svgSearch = '<svg class="wp-hic" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14" stroke-linecap="round"/></svg>';
      wrap.innerHTML =
        '<button type="button" id="wpSunGo" title="저장된 출력 조합(카메라/DSK·OBS·다른PC·리모컨)으로 한 번에 발표 시작">' + svgPlay + '<span>주일 시작</span></button>' +
        '<button type="button" id="wpSunCfg" title="주일 예배 시작 프리셋 설정">' + svgGear + '</button>';
      const bf = document.getElementById('bFind');
      if (bf && !bf.querySelector('.wp-hic')) bf.innerHTML = svgSearch + '<span>기능 찾기</span>';
      const bp = document.getElementById('bPres');
      if (bp && !bp.querySelector('.wp-hic')) bp.innerHTML = svgPlay + '<span>발표</span>';
      const bPres = document.getElementById('bPres');
      if (bPres && bPres.parentNode === acts) acts.insertBefore(wrap, bPres);
      else acts.appendChild(wrap);
      document.getElementById('wpSunGo').onclick = runSundayPreset;
      document.getElementById('wpSunCfg').onclick = openSundayPresetModal;
    }

    // 2. Add Esc 보호 toggle chip into #wpShortcutBar
    const sbar = document.getElementById('wpShortcutBar');
    const netStat = document.getElementById('wpNetStat');
    if (sbar && netStat && !document.getElementById('wpEscGuardBtn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'wpEscGuardBtn';
      btn.title = '켜짐: 발표 중 Esc를 2초 안에 2번 눌러야 종료됩니다';
      btn.onclick = () => setEscGuard(!getEscGuard());
      netStat.parentNode.insertBefore(btn, netStat);
      setEscGuard(getEscGuard());
    }

    // 3. Global Ctrl+J (⌘J) shortcut for instant Bible/Song quick call
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.code === 'KeyJ' || (e.key || '').toLowerCase() === 'j')) {
        e.preventDefault();
        openQuickCall();
      }
    });

    // 4. Unified capture-phase Escape handler for all popups/modals/overlays
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.isComposing) return;
      // Topmost custom overlays first
      const qOv = document.getElementById('wpQuickOverlay');
      if (qOv && qOv.classList.contains('on')) {
        const t = e.target;  // 템플릿 검색칸·목록의 Esc는 목록만 닫음
        if (t && t.closest && t.closest('#wpQuickOverlay') && (t.id === 'wpQuickTpl' || t.id === 'wpQuickBibleTpl' || (t.dataset && t.dataset.tplsel))) return;
        e.preventDefault(); e.stopImmediatePropagation();
        closeQuickCall();
        return;
      }
      const sOv = document.getElementById('wpSunOverlay');
      if (sOv && sOv.classList.contains('on')) {
        e.preventDefault(); e.stopImmediatePropagation();
        sOv.classList.remove('on');
        if (typeof syncModalScrollLock === 'function') syncModalScrollLock();
        return;
      }
      const ctxM = document.getElementById('wpCtxMenu');
      if (ctxM && ctxM.classList.contains('on')) {
        e.preventDefault(); e.stopImmediatePropagation();
        ctxM.classList.remove('on');
        return;
      }
      const upOv = document.getElementById('wpUpOverlay');
      if (upOv && upOv.classList.contains('on')) {
        e.preventDefault(); e.stopImmediatePropagation();
        upOv.classList.remove('on');
        if (typeof syncModalScrollLock === 'function') syncModalScrollLock();
        return;
      }
      const hdrDrop = document.getElementById('wpHeaderMenuDrop');
      if (hdrDrop && hdrDrop.classList.contains('on')) {
        e.preventDefault(); e.stopImmediatePropagation();
        hdrDrop.classList.remove('on');
        const hdrBtn = document.getElementById('wpHeaderMenuBtn');
        if (hdrBtn) hdrBtn.classList.remove('on');
        return;
      }
      const askEl = document.getElementById('ask');
      if (askEl && !askEl.hidden) {
        e.preventDefault(); e.stopImmediatePropagation();
        askEl.hidden = true;
        return;
      }
      // If a native <dialog open> is active, let the browser's native cancel event close it
      if (document.querySelector('dialog[open]')) return;
      // Close 전체 미리보기 (#pvWin) with Esc when not actively presenting
      const pr = (window.__wb && window.__wb.PR) ? window.__wb.PR() : null;
      const pvWin = document.getElementById('pvWin');
      if (pvWin && !pvWin.hidden && !(pr && pr.on)) {
        const closeBtn = pvWin.querySelector('[data-w="x"]');
        if (closeBtn) {
          e.preventDefault(); e.stopImmediatePropagation();
          closeBtn.click();
        }
      }
    }, true);

    // Expose UI helpers for 기능 찾기 (Ctrl+K) and native buttons
    window.__wpUI = {
      openQuickCall,
      runSundayPreset,
      openSundayPresetModal,
      openTools: () => { const b = document.getElementById('wpUpBtn'); if (b) b.click(); },
      openLogoThumbSettings: () => {
        const b = document.getElementById('wpUpBtn');
        if (b) b.click();
        setTimeout(() => {
          const tab = document.querySelector('#wpTabs button[data-t="live"]');
          if (tab) tab.click();
          setTimeout(() => {
            const box = document.getElementById('wpLogoMiniPv') || document.getElementById('wpLogoPick');
            if (box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 80);
        }, 60);
      },
      toggleLogo: () => {
        const w = window.__wb || null;
        if (!w || !w.PR) return;
        const pr = w.PR();
        if (!pr.on) { if (w.toast) w.toast('발표 중일 때 로고 화면을 켜고 끌 수 있어요.'); return; }
        pr.logo = !pr.logo;
        if (pr.logo) pr.black = false;
        if (w.drawStage) w.drawStage();
        if (w.remPush) w.remPush(true);
        ensurePvTopPreview();
      },
      toggleFreeze: () => {
        const w = window.__wb || null;
        if (!w || !w.PR) return;
        const pr = w.PR();
        if (!pr.on) { if (w.toast) w.toast('발표 중일 때 화면 멈춤을 켜고 끌 수 있어요.'); return; }
        pr.freeze = !pr.freeze;
        if (w.drawStage) w.drawStage();
        if (w.remPush) w.remPush(true);
        ensurePvTopPreview();
      },
      toggleEscGuard: () => {
        const next = !getEscGuard();
        setEscGuard(next);
        const w = window.__wb || null;
        if (w && w.toast) w.toast(next ? 'Esc 두 번 눌러 종료 보호를 켰어요.' : 'Esc 보호를 껐어요.');
      },
      togglePvMon: () => {
        const pv = document.getElementById('pvWin');
        if (pv && pv.hidden) { const bAll = document.getElementById('bAll'); if (bAll) bAll.click(); }
        setTimeout(() => {
          const tb = document.getElementById('wpPvMonToggle');
          if (tb) tb.click();
        }, 60);
      }
    };

    window.__wpSyncScrollLock = syncModalScrollLock;
    // Include #wpQuickOverlay, #wpSunOverlay, and #wpUpdateOverlay in modal scroll lock
    const origBlocking = isAnyBlockingPopupOpen;
    isAnyBlockingPopupOpen = function() {
      const q = document.getElementById('wpQuickOverlay');
      if (q && q.classList.contains('on')) return true;
      const s = document.getElementById('wpSunOverlay');
      if (s && s.classList.contains('on')) return true;
      const u = document.getElementById('wpUpdateOverlay');
      if (u && u.classList.contains('on')) return true;
      return origBlocking();
    };

    initAutoUpdateUI();
  }

  /* ---------- 자동 + 수동 프로그램 업데이트 UI (GitHub Releases) ---------- */
  function initAutoUpdateUI() {
    if (window.__wpUpdInited) return;
    window.__wpUpdInited = true;

    let lastState = { state: 'idle', version: '1.9.52', latest: '', notes: '', percent: 0, bps: 0, packaged: false, portable: false, manual: false, error: '' };

    const isPresenting = () => {
      try { const w = window.__wb; return !!(w && w.PR && w.PR().on); } catch (_) { return false; }
    };

    function ensureModal() {
      let ov = document.getElementById('wpUpdateOverlay');
      if (ov) return ov;
      ov = document.createElement('div');
      ov.id = 'wpUpdateOverlay';
      ov.style.cssText = 'position:fixed;inset:0;z-index:100020;display:none;align-items:center;justify-content:center;background:rgba(8,10,16,.72);backdrop-filter:blur(4px);padding:16px';
      ov.innerHTML = `
        <div id="wpUpdateBox" role="dialog" aria-modal="true" style="width:min(460px,94vw);background:#1b1d26;color:#eef0f4;border:1.5px solid #353949;border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,.55);padding:20px 22px;font-family:inherit">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px">
            <strong id="wpUpdTitle" style="font-size:17px">프로그램 업데이트</strong>
            <button type="button" id="wpUpdClose" style="background:#2a2d3a;color:#cbd5e1;border:1px solid #3f4456;border-radius:8px;padding:4px 10px;cursor:pointer;font-size:13px">닫기</button>
          </div>
          <div id="wpUpdVerRow" style="font-size:13px;color:#94a3b8;margin-bottom:10px"></div>
          <div id="wpUpdMsg" style="font-size:14px;line-height:1.55;color:#e2e8f0;margin-bottom:12px;white-space:pre-line"></div>
          <div id="wpUpdNotes" style="display:none;max-height:140px;overflow:auto;background:#12141b;border:1px solid #2c3040;border-radius:8px;padding:10px 12px;font-size:12.5px;line-height:1.5;color:#cbd5e1;white-space:pre-line;margin-bottom:12px"></div>
          <div id="wpUpdProgWrap" style="display:none;margin-bottom:14px">
            <div style="height:10px;background:#11131a;border-radius:999px;overflow:hidden;border:1px solid #2f3446">
              <div id="wpUpdBar" style="height:100%;width:0%;background:linear-gradient(90deg,#22c55e,#16a34a);transition:width .2s ease"></div>
            </div>
            <div id="wpUpdProgTxt" style="margin-top:6px;font-size:12.5px;color:#94a3b8;display:flex;justify-content:space-between"></div>
          </div>
          <div id="wpUpdBtns" style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"></div>
        </div>`;
      document.body.appendChild(ov);
      ov.addEventListener('click', e => { if (e.target === ov) closeUpd(); });
      ov.querySelector('#wpUpdClose').onclick = closeUpd;
      document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && ov.classList.contains('on')) {
          e.preventDefault(); e.stopPropagation(); closeUpd();
        }
      }, true);
      return ov;
    }

    function openUpd() {
      const ov = ensureModal();
      ov.style.display = 'flex';
      ov.classList.add('on');
      if (typeof window.__wpSyncScrollLock === 'function') window.__wpSyncScrollLock();
    }
    function closeUpd() {
      const ov = document.getElementById('wpUpdateOverlay');
      if (!ov) return;
      ov.style.display = 'none';
      ov.classList.remove('on');
      if (typeof window.__wpSyncScrollLock === 'function') window.__wpSyncScrollLock();
    }

    function updateBadges(st) {
      const net = document.getElementById('wpNetStat');
      const mBtn = document.getElementById('wpHeaderMenuBtn');
      const vStr = st.version || '1.9.52';
      if (net) {
        net.style.cursor = 'pointer';
        net.title = '클릭하여 프로그램 업데이트 확인';
        if (st.state === 'available' || st.state === 'downloaded') {
          net.textContent = `WorshipPrep v${vStr} · 새 버전 v${st.latest}`;
          net.style.color = '#4ade80';
          net.style.fontWeight = '700';
        } else if (st.state === 'downloading') {
          net.textContent = `업데이트 받는 중… ${st.percent || 0}%`;
          net.style.color = '#38bdf8';
          net.style.fontWeight = '700';
        } else {
          net.textContent = `WorshipPrep v${vStr}`;
          net.style.color = '';
          net.style.fontWeight = '';
        }
      }
      if (mBtn) {
        const hasNew = st.state === 'available' || st.state === 'downloaded';
        mBtn.textContent = hasNew ? '메뉴 ● ▾' : '메뉴 ▾';
      }
    }

    function renderUpdModal(st) {
      const ov = ensureModal();
      const title = ov.querySelector('#wpUpdTitle');
      const verRow = ov.querySelector('#wpUpdVerRow');
      const msg = ov.querySelector('#wpUpdMsg');
      const notes = ov.querySelector('#wpUpdNotes');
      const pWrap = ov.querySelector('#wpUpdProgWrap');
      const bar = ov.querySelector('#wpUpdBar');
      const pTxt = ov.querySelector('#wpUpdProgTxt');
      const btns = ov.querySelector('#wpUpdBtns');

      const curV = st.version || '1.9.52';
      const canAutoInstall = !!(st.packaged && !st.portable);
      verRow.textContent = `현재 버전: v${curV}` + (st.latest && st.latest !== curV ? `  →  최신 버전: v${st.latest}` : '');
      notes.style.display = 'none';
      pWrap.style.display = 'none';
      btns.innerHTML = '';

      const mkBtn = (label, primary, onClick) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.style.cssText = primary
          ? 'background:#16a34a;color:#fff;border:1px solid #22c55e;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer;font-size:13.5px'
          : 'background:#2a2d3a;color:#e2e8f0;border:1px solid #3f4456;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:13.5px';
        b.onclick = onClick;
        btns.appendChild(b);
      };

      if (st.state === 'checking') {
        title.textContent = '업데이트 확인 중…';
        msg.textContent = 'GitHub 배포 저장소에서 새 버전이 있는지 확인하고 있습니다.';
        mkBtn('닫기', false, closeUpd);
      } else if (st.state === 'available') {
        title.textContent = `새 버전(v${st.latest})이 있습니다`;
        msg.textContent = canAutoInstall
          ? '지금 내려받으면 설치 완료 후 재시작 한 번으로 바로 업데이트할 수 있습니다.'
          : (st.portable
            ? '현재 무설치(포터블) 버전으로 실행 중입니다. GitHub 배포 페이지에서 새 설치 파일을 받아 실행해 주세요.'
            : '현재 개발 실행 모드입니다. 설치형(.exe)으로 설치된 PC에서는 이 버튼으로 바로 자동 업데이트됩니다.');
        if (st.notes) { notes.textContent = st.notes; notes.style.display = 'block'; }
        mkBtn('나중에', false, closeUpd);
        if (canAutoInstall) {
          mkBtn('지금 내려받기', true, () => {
            if (window.prepApp && prepApp.updateDownload) prepApp.updateDownload();
          });
        } else {
          mkBtn('배포 페이지 열기', true, () => {
            if (window.prepApp && prepApp.updateOpenReleases) prepApp.updateOpenReleases();
            closeUpd();
          });
        }
      } else if (st.state === 'downloading') {
        title.textContent = `업데이트 내려받는 중 (v${st.latest || ''})`;
        msg.textContent = '예배 준비 작업은 계속하셔도 됩니다. 완료되면 재시작 안내를 띄워 드립니다.';
        pWrap.style.display = 'block';
        const pct = Math.max(0, Math.min(100, st.percent || 0));
        bar.style.width = pct + '%';
        const mbps = st.bps ? (st.bps / 1048576).toFixed(1) + ' MB/s' : '';
        pTxt.innerHTML = `<span>진행률 ${pct}%</span><span>${mbps}</span>`;
        mkBtn('백그라운드에서 받기', false, closeUpd);
      } else if (st.state === 'downloaded') {
        title.textContent = `업데이트 준비 완료 (v${st.latest || ''})`;
        msg.textContent = '새 버전 다운로드를 마쳤습니다. 지금 재시작하면 자동으로 설치되고 다시 열립니다.';
        pWrap.style.display = 'block';
        bar.style.width = '100%';
        pTxt.innerHTML = '<span>다운로드 완료 (100%)</span><span>재시작 대기</span>';
        mkBtn('종료 시 설치 (나중에)', false, closeUpd);
        mkBtn('지금 재시작하여 업데이트', true, () => {
          if (window.prepApp && prepApp.updateInstall) prepApp.updateInstall();
        });
      } else if (st.state === 'up-to-date') {
        title.textContent = '최신 버전입니다';
        msg.textContent = st.notes || `현재 설치된 WorshipPrep v${curV}이(가) 최신 버전입니다.`;
        mkBtn('배포 페이지 보기', false, () => { if (window.prepApp && prepApp.updateOpenReleases) prepApp.updateOpenReleases(); });
        mkBtn('확인', true, closeUpd);
      } else if (st.state === 'error') {
        title.textContent = '업데이트 확인 실패';
        msg.textContent = st.error || '업데이트 정보를 불러오지 못했습니다.';
        mkBtn('배포 페이지 열기', false, () => { if (window.prepApp && prepApp.updateOpenReleases) prepApp.updateOpenReleases(); });
        mkBtn('다시 시도', true, () => triggerCheck(true));
      } else {
        title.textContent = '프로그램 업데이트';
        msg.textContent = '새 버전이 있는지 확인해 보세요.';
        mkBtn('지금 확인', true, () => triggerCheck(true));
      }
    }

    function handleStatus(st) {
      if (!st || typeof st !== 'object') return;
      lastState = Object.assign({}, lastState, st);
      updateBadges(lastState);

      const ov = document.getElementById('wpUpdateOverlay');
      const isOpen = !!(ov && ov.classList.contains('on'));

      // 발표(송출) 중에는 자동 팝업을 띄우지 않고 배지만 표시
      if (!lastState.manual && isPresenting()) {
        if (isOpen) renderUpdModal(lastState);
        return;
      }

      if (lastState.manual || isOpen || lastState.state === 'available' || lastState.state === 'downloaded') {
        if (lastState.state === 'available' || lastState.state === 'downloaded' || lastState.manual || isOpen) {
          renderUpdModal(lastState);
          openUpd();
        }
      }
    }

    function triggerCheck(manual) {
      if (!window.prepApp || typeof prepApp.updateCheck !== 'function') {
        handleStatus({ ...lastState, state: 'error', manual: true, error: '데스크톱 앱 환경에서만 업데이트를 확인할 수 있습니다.' });
        return;
      }
      if (manual) {
        if (lastState.state === 'downloaded' || lastState.state === 'downloading') {
          renderUpdModal(lastState);
          openUpd();
          return;
        }
        handleStatus({ ...lastState, state: 'checking', manual: true, error: '' });
      }
      prepApp.updateCheck({ manual: !!manual }).then(res => {
        if (res && manual) handleStatus({ ...res, manual: true });
      }).catch(err => {
        if (manual) handleStatus({ ...lastState, state: 'error', manual: true, error: String((err && err.message) || err) });
      });
    }

    // 1) 상단 '메뉴 ▾' 드롭다운에 '프로그램 업데이트 확인' 항목 추가
    function attachMenuEntry() {
      const drop = document.getElementById('wpHeaderMenuDrop');
      if (drop && !document.getElementById('wpMenuUpdateBtn')) {
        const sep = document.createElement('div');
        sep.style.cssText = 'height:1px;background:rgba(255,255,255,.10);margin:4px 2px';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'wpMenuUpdateBtn';
        btn.textContent = '프로그램 업데이트 확인';
        btn.onclick = () => {
          drop.classList.remove('on');
          const mb = document.getElementById('wpHeaderMenuBtn');
          if (mb) mb.classList.remove('on');
          triggerCheck(true);
        };
        drop.appendChild(sep);
        drop.appendChild(btn);
      }
      const net = document.getElementById('wpNetStat');
      if (net && !net.dataset.wpUpdClick) {
        net.dataset.wpUpdClick = '1';
        net.style.cursor = 'pointer';
        net.title = '클릭하여 프로그램 업데이트 확인';
        net.addEventListener('click', () => triggerCheck(true));
      }
    }

    attachMenuEntry();
    setTimeout(attachMenuEntry, 400);
    setTimeout(attachMenuEntry, 1200);

    if (window.prepApp) {
      if (typeof prepApp.appVersion === 'function') {
        prepApp.appVersion().then(info => {
          if (info && info.version) {
            lastState.version = info.version;
            lastState.packaged = !!info.packaged;
            lastState.portable = !!info.portable;
            updateBadges(lastState);
          }
        }).catch(() => {});
      }
      if (typeof prepApp.onUpdateStatus === 'function') {
        prepApp.onUpdateStatus(handleStatus);
      }
    }

    window.__wpCheckUpdate = triggerCheck;
    window.__wpSimulateUpdate = st => handleStatus(st);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initV190);
  else initV190();

})();
