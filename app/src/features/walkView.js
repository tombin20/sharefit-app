// GPS Live Walk View & Workout Summary — Real Vietnamese Google Maps + Map Mode Switcher
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { walkEngine, formatDuration, formatPace, formatKm } from '../services/walkEngine.js';
import { store } from '../services/sync.js';

const MAP_STYLES = {
  street: {
    label: 'Đường phố',
    url: 'https://mt{s}.google.com/vt/lyrs=m&hl=vi&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    darkFilter: false,
  },
  satellite: {
    label: 'Vệ tinh',
    url: 'https://mt{s}.google.com/vt/lyrs=y&hl=vi&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    darkFilter: false,
  },
  dark: {
    label: 'Chế độ tối',
    url: 'https://mt{s}.google.com/vt/lyrs=m&hl=vi&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    darkFilter: true,
  },
};

const ACTIVITIES = [
  { id: 'Walk', label: 'Walk', vi: 'Đi bộ' },
  { id: 'Run', label: 'Run', vi: 'Chạy bộ' },
  { id: 'Hike', label: 'Hike', vi: 'Leo núi / Dã ngoại' },
  { id: 'Cycle', label: 'Cycle', vi: 'Đạp xe' },
];

let currentMapMode = localStorage.getItem('sf_map_mode') || 'street';
let liveMap = null;
let liveTileLayer = null;
let liveMarker = null;
let livePolyline = null;
let liveGlowLine = null;
let liveUnsub = null;
let followUser = true;
let showExpandedStats = false;

export function parseRoute(route) {
  if (Array.isArray(route)) return route;
  try {
    const a = JSON.parse(route || '[]');
    return Array.isArray(a) ? a : [];
  } catch (e) {
    return [];
  }
}

export function formatWalkDateVN(ts) {
  const d = new Date(ts || Date.now());
  const days = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${days[d.getDay()]}, thg ${d.getMonth() + 1} ${d.getDate()} lúc ${hh}:${mm}`;
}

function applyTileLayer(map, containerEl, mode) {
  const cfg = MAP_STYLES[mode] || MAP_STYLES.street;
  if (containerEl) containerEl.classList.toggle('map-dark-filter', !!cfg.darkFilter);
  return L.tileLayer(cfg.url, {
    subdomains: cfg.subdomains,
    maxZoom: 20,
    attribution: '&copy; Google Maps',
  }).addTo(map);
}

function makeUserPuckIcon(heading = 0) {
  return L.divIcon({
    className: 'sf-gps-puck',
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    html: `<div style="position:relative;width:30px;height:30px;display:flex;align-items:center;justify-content:center;">
      <div style="position:absolute;inset:-4px;border-radius:50%;background:rgba(16,185,129,0.24);"></div>
      <div style="width:16px;height:16px;border-radius:50%;background:#059669;border:3px solid #fff;box-shadow:0 2px 10px rgba(5,150,105,0.55);"></div>
      <div style="position:absolute;top:-5px;width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-bottom:8px solid #059669;transform-origin:5px 20px;transform:rotate(${Math.round(heading)}deg);"></div>
    </div>`,
  });
}

function makePinIcon(color) {
  return L.divIcon({
    className: 'sf-pin',
    iconSize: [16, 16],
    iconAnchor: [8, 8],
    html: `<div style="width:14px;height:14px;border-radius:50%;background:${color};border:2.5px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.35);"></div>`,
  });
}

export function renderWalkScreenHtml(snap) {
  const acc = snap.accuracy ?? 999;
  const gpsCls = acc <= 15 ? 'strong' : acc <= 35 ? 'good' : '';
  const act = ACTIVITIES.find((a) => a.id === snap.activity) || ACTIVITIES[0];
  const isIdle = snap.status === 'idle';
  const isPaused = snap.status === 'paused';

  return `
    <div class="walk-screen" id="walk-screen">
      <div class="walk-top">
        <button class="walk-act-btn" id="walk-act-pick" ${!isIdle ? 'disabled' : ''}>
          <b>${act.label} ▾</b>
          <small>${isIdle ? act.vi + ' · Bấm đổi bộ môn' : act.vi + (isPaused ? ' · Đang tạm dừng' : ' · Đang ghi GPS liên tục')}</small>
        </button>
        <button id="walk-hist-btn" class="btn-soft" style="padding:8px 13px;font-size:12.5px;border-radius:12px">Lịch sử</button>
      </div>

      <div class="walk-map-wrap">
        <div id="live-walk-map"></div>
        <div class="gps-badge ${gpsCls}" id="walk-gps-badge">
          <div class="gps-bars"><span></span><span></span><span></span></div>
          <span>GPS</span>
        </div>
        <div class="map-tools-right">
          <button class="map-fab" id="walk-recenter" title="Về vị trí hiện tại">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/></svg>
          </button>
          <button class="map-fab" id="walk-layer-btn" title="Đổi kiểu bản đồ">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
          </button>
        </div>
      </div>

      <div class="walk-sheet">
        <div class="sheet-handle" id="walk-sheet-toggle" title="Mở rộng chỉ số"></div>
        <div class="walk-primary-stats">
          <div>
            <b id="wk-dist">${formatKm(snap.distanceKm, 2)}</b>
            <small>Distance (km)</small>
          </div>
          <div>
            <b id="wk-dur">${formatDuration(snap.elapsedSec)}</b>
            <small>Duration</small>
          </div>
        </div>

        <div class="walk-extra-stats" id="wk-extra" style="${showExpandedStats || !isIdle ? '' : 'display:none'}">
          <div><b id="wk-pace">${formatPace(snap.avgPace)}</b><small>Avg Pace</small></div>
          <div><b id="wk-steps">${snap.steps}</b><small>Steps</small></div>
          <div><b id="wk-cal">${snap.calories}</b><small>Calories</small></div>
          <div><b id="wk-elev">${snap.elevGain}m</b><small>El. Gain</small></div>
        </div>

        <div id="wk-actions">
          ${
            isIdle
              ? `<button class="start-btn" id="wk-start">START WORKOUT</button>`
              : `<div class="walk-ctrl-row">
                   <button class="pause-btn" id="wk-pause">${isPaused ? 'RESUME' : 'PAUSE'}</button>
                   <button class="stop-btn" id="wk-finish">FINISH</button>
                 </div>`
          }
        </div>
      </div>
    </div>
  `;
}

export function mountLiveWalkMap(ctx) {
  unmountLiveWalkMap();
  const el = document.getElementById('live-walk-map');
  if (!el) return;

  const snap = walkEngine.getSnapshot();
  const center = snap.currentPos ? [snap.currentPos.lat, snap.currentPos.lng] : [21.0285, 105.8542];

  liveMap = L.map(el, {
    center,
    zoom: 16,
    zoomControl: false,
    attributionControl: true,
  });

  liveTileLayer = applyTileLayer(liveMap, el, currentMapMode);

  liveGlowLine = L.polyline(snap.route || [], {
    color: '#10b981',
    weight: 10,
    opacity: 0.25,
    lineCap: 'round',
    lineJoin: 'round',
  }).addTo(liveMap);

  livePolyline = L.polyline(snap.route || [], {
    color: '#059669',
    weight: 4.5,
    opacity: 0.98,
    lineCap: 'round',
    lineJoin: 'round',
  }).addTo(liveMap);

  if (snap.currentPos) {
    liveMarker = L.marker([snap.currentPos.lat, snap.currentPos.lng], {
      icon: makeUserPuckIcon(snap.heading),
    }).addTo(liveMap);
  }

  liveMap.on('dragstart', () => {
    followUser = false;
  });

  document.getElementById('walk-recenter')?.addEventListener('click', () => {
    followUser = true;
    const s = walkEngine.getSnapshot();
    if (s.currentPos && liveMap) liveMap.setView([s.currentPos.lat, s.currentPos.lng], Math.max(liveMap.getZoom(), 16), { animate: true });
    else walkEngine.startPreviewGps();
  });

  document.getElementById('walk-layer-btn')?.addEventListener('click', () => {
    const order = ['street', 'satellite', 'dark'];
    currentMapMode = order[(order.indexOf(currentMapMode) + 1) % order.length];
    localStorage.setItem('sf_map_mode', currentMapMode);
    if (liveTileLayer && liveMap) liveMap.removeLayer(liveTileLayer);
    liveTileLayer = applyTileLayer(liveMap, el, currentMapMode);
    ctx.toast('Bản đồ: ' + MAP_STYLES[currentMapMode].label);
  });

  document.getElementById('walk-sheet-toggle')?.addEventListener('click', () => {
    showExpandedStats = !showExpandedStats;
    const ex = document.getElementById('wk-extra');
    if (ex) ex.style.display = showExpandedStats ? '' : 'none';
    setTimeout(() => liveMap?.invalidateSize(), 60);
  });

  document.getElementById('walk-act-pick')?.addEventListener('click', () => {
    if (walkEngine.status !== 'idle') return;
    const o = document.createElement('div');
    o.className = 'ov';
    o.innerHTML = `<div class="cb">
      <h3 style="margin:0 0 12px">Chọn bộ môn tập luyện</h3>
      ${ACTIVITIES.map(
        (a) => `<button class="btn-full ${walkEngine.activity === a.id ? 'btn-primary' : ''}" style="margin-bottom:8px;text-align:left" data-act="${a.id}"><b>${a.label}</b> · <span style="opacity:.85;font-weight:500">${a.vi}</span></button>`
      ).join('')}
      <button class="btn-full btn-ghost" id="act-x">Đóng</button>
    </div>`;
    o.onclick = (e) => {
      if (e.target === o || e.target.id === 'act-x') o.remove();
      const btn = e.target.closest('[data-act]');
      if (btn) {
        walkEngine.setActivity(btn.dataset.act);
        o.remove();
        ctx.render(true);
      }
    };
    document.body.appendChild(o);
  });

  document.getElementById('walk-hist-btn')?.addEventListener('click', () => ctx.openWalkHistory());
  bindWalkActionButtons(ctx);
  walkEngine.startPreviewGps();

  const recov = walkEngine.getRecoverableSession();
  if (recov && walkEngine.status === 'idle') {
    walkEngine.clearRecoverable();
    if (confirm(`Phát hiện buổi ${recov.activity} chưa lưu (${formatKm(recov.distanceKm)} km · ${formatDuration(recov.elapsedSec)}). Bạn muốn lưu lại không?`)) {
      store
        .addWalk({
          activity: recov.activity,
          started: recov.startedAt,
          duration: Math.max(1, Math.round(recov.elapsedSec)),
          distance: Math.round(recov.distanceKm * 1000) / 1000,
          steps: Math.round(recov.hwStepsDelta || recov.estSteps || 0),
          calories: Math.round(recov.calories || 0),
          elev_gain: Math.round(recov.elevGain || 0),
          avg_pace: recov.distanceKm > 0.01 ? Math.round(recov.elapsedSec / recov.distanceKm) : 0,
          route: recov.route || [],
        })
        .then((saved) => {
          ctx.toast('Đã khôi phục buổi đi bộ!');
          if (saved) openWalkSummary(saved, ctx);
        })
        .catch(() => {});
    }
  }

  let prevStatus = snap.status;
  liveUnsub = walkEngine.subscribe((s) => {
    if (!document.getElementById('live-walk-map')) return;
    if (s.status !== prevStatus) {
      prevStatus = s.status;
      const actWrap = document.getElementById('wk-actions');
      if (actWrap) {
        actWrap.innerHTML =
          s.status === 'idle'
            ? `<button class="start-btn" id="wk-start">START WORKOUT</button>`
            : `<div class="walk-ctrl-row">
                 <button class="pause-btn" id="wk-pause">${s.status === 'paused' ? 'RESUME' : 'PAUSE'}</button>
                 <button class="stop-btn" id="wk-finish">FINISH</button>
               </div>`;
        bindWalkActionButtons(ctx);
      }
      const ex = document.getElementById('wk-extra');
      if (ex && s.status !== 'idle') ex.style.display = '';
      setTimeout(() => liveMap?.invalidateSize(), 60);
    }

    const dEl = document.getElementById('wk-dist');
    const tEl = document.getElementById('wk-dur');
    const pEl = document.getElementById('wk-pace');
    const stEl = document.getElementById('wk-steps');
    const cEl = document.getElementById('wk-cal');
    const eEl = document.getElementById('wk-elev');
    if (dEl) dEl.textContent = formatKm(s.distanceKm, 2);
    if (tEl) tEl.textContent = formatDuration(s.elapsedSec);
    if (pEl) pEl.textContent = formatPace(s.avgPace);
    if (stEl) stEl.textContent = String(s.steps);
    if (cEl) cEl.textContent = String(s.calories);
    if (eEl) eEl.textContent = s.elevGain + 'm';

    const badge = document.getElementById('walk-gps-badge');
    if (badge) badge.className = 'gps-badge ' + (s.accuracy <= 15 ? 'strong' : s.accuracy <= 35 ? 'good' : '');

    if (liveMap && s.currentPos) {
      const ll = [s.currentPos.lat, s.currentPos.lng];
      if (!liveMarker) {
        liveMarker = L.marker(ll, { icon: makeUserPuckIcon(s.heading) }).addTo(liveMap);
        liveMap.setView(ll, 17, { animate: true });
      } else {
        liveMarker.setLatLng(ll);
        liveMarker.setIcon(makeUserPuckIcon(s.heading));
      }
      if (followUser) liveMap.panTo(ll, { animate: true, duration: 0.4 });
    }
    if (livePolyline && s.route) {
      livePolyline.setLatLngs(s.route);
      liveGlowLine?.setLatLngs(s.route);
    }
  });

  setTimeout(() => liveMap?.invalidateSize(), 120);
}

function bindWalkActionButtons(ctx) {
  document.getElementById('wk-start')?.addEventListener('click', async () => {
    const latest = ctx.getMyLatestBody();
    followUser = true;
    await walkEngine.start(latest?.weight || 65, latest?.height || 168);
    ctx.toast('Đã bắt đầu ghi GPS liên tục!');
  });

  document.getElementById('wk-pause')?.addEventListener('click', () => {
    if (walkEngine.status === 'running') walkEngine.pause();
    else if (walkEngine.status === 'paused') walkEngine.resume();
  });

  document.getElementById('wk-finish')?.addEventListener('click', async () => {
    const snap = walkEngine.getSnapshot();
    if (snap.elapsedSec < 5 && snap.distanceKm < 0.01) {
      if (confirm('Buổi tập còn quá ngắn. Bạn muốn huỷ bỏ?')) await walkEngine.discard();
      return;
    }
    if (!confirm(`Kết thúc và lưu buổi ${snap.activity} (${formatKm(snap.distanceKm)} km · ${formatDuration(snap.elapsedSec)})?`)) return;
    try {
      const payload = await walkEngine.finish();
      const saved = await store.addWalk(payload);
      ctx.toast('Đã lưu buổi đi bộ vào lịch & Google Drive!');
      ctx.render(true);
      if (saved) openWalkSummary(saved, ctx);
    } catch (e) {
      alert('Không lưu được buổi đi bộ: ' + (e.message || e));
    }
  });
}

export function unmountLiveWalkMap() {
  if (liveUnsub) {
    liveUnsub();
    liveUnsub = null;
  }
  walkEngine.stopPreviewGps();
  if (liveMap) {
    liveMap.remove();
    liveMap = null;
    liveTileLayer = null;
    liveMarker = null;
    livePolyline = null;
    liveGlowLine = null;
  }
}

/* ===== WORKOUT SUMMARY MODAL ===== */
let activeSummaryEl = null;
let activeSummaryMap = null;

export function closeWalkSummary() {
  if (activeSummaryMap) {
    activeSummaryMap.remove();
    activeSummaryMap = null;
  }
  if (activeSummaryEl) {
    activeSummaryEl.remove();
    activeSummaryEl = null;
    document.body.style.overflow = '';
  }
}

export function openWalkSummary(walk, ctx) {
  closeWalkSummary();
  const route = parseRoute(walk.route);
  const owner = ctx.getUser(walk.user_id);
  const isMe = walk.user_id === store.data.me;
  const ov = document.createElement('div');
  ov.className = 'ws-ov';
  activeSummaryEl = ov;
  document.body.style.overflow = 'hidden';

  const drawSocial = () => {
    const d = store.data;
    const likes = (d.walk_likes || []).filter((l) => l.walk_id === walk.id);
    const liked = likes.some((l) => l.user_id === d.me);
    const cmts = (d.walk_comments || []).filter((c) => c.walk_id === walk.id);
    const wrap = ov.querySelector('#ws-social');
    if (!wrap) return;
    wrap.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
        <div class="act-bar" style="margin:0">
          <button class="${liked ? 'liked' : ''}" id="ws-like-btn">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="${liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 21s-7-4.6-9.3-9A5.3 5.3 0 0 1 12 6a5.3 5.3 0 0 1 9.3 6c-2.3 4.4-9.3 9-9.3 9z"/></svg>
            ${likes.length}
          </button>
          <button id="ws-cmt-focus">💬 ${cmts.length}</button>
        </div>
        <span class="t-muted t-xs">${likes.length} Thích · ${cmts.length} Bình luận</span>
      </div>
      <div class="cmt-list">
        ${cmts
          .map((c) => {
            const cu = ctx.getUser(c.user_id);
            return `<div class="cmt-row">${ctx.avatarHtml(cu, 30)}<div class="cmt-bubble"><b>${ctx.esc(cu.name)}</b><br>${ctx.esc(c.text)}</div>${
              c.user_id === d.me || isMe ? `<button data-dwc="${c.id}" style="padding:4px 10px">×</button>` : ''
            }</div>`;
          })
          .join('')}
        <div class="sf-row" style="margin-top:10px">
          <input id="ws-ci" maxlength="300" placeholder="Viết bình luận buổi đi bộ..." style="margin:0">
          <button class="btn-primary" id="ws-csend">Gửi</button>
        </div>
      </div>
    `;
    wrap.querySelector('#ws-like-btn')?.addEventListener('click', async () => {
      await store.toggleWalkLike(walk.id);
      drawSocial();
      ctx.render(true);
    });
    wrap.querySelector('#ws-cmt-focus')?.addEventListener('click', () => wrap.querySelector('#ws-ci')?.focus());
    const sendCmt = async () => {
      const inp = wrap.querySelector('#ws-ci');
      if (!inp?.value.trim()) return;
      await store.addWalkComment(walk.id, inp.value.trim());
      drawSocial();
      ctx.render(true);
    };
    wrap.querySelector('#ws-csend')?.addEventListener('click', sendCmt);
    wrap.querySelector('#ws-ci')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendCmt();
    });
    wrap.querySelectorAll('[data-dwc]').forEach((b) =>
      b.addEventListener('click', async () => {
        await store.deleteWalkComment(+b.dataset.dwc);
        drawSocial();
        ctx.render(true);
      })
    );
  };

  const avgPace = walk.avg_pace || (walk.distance > 0.01 ? Math.round(walk.duration / walk.distance) : 0);

  ov.innerHTML = `
    <div class="ws-head">
      <button id="ws-back" title="Quay lại">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
      </button>
      <div style="display:flex;align-items:center;gap:8px">
        ${ctx.avatarHtml(owner, 28)}
        <span style="font-weight:800;font-size:14px">${ctx.esc(owner.name || 'Bạn')}</span>
      </div>
      <div style="display:flex;gap:6px">
        <button id="ws-share" title="Lưu ảnh tóm tắt">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
        </button>
        ${
          isMe
            ? `<button id="ws-del" title="Xoá buổi tập" style="color:var(--rose)">
                 <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
               </button>`
            : ''
        }
      </div>
    </div>

    <div class="ws-map" id="ws-map"></div>

    <div class="ws-body">
      <div class="ws-title">${formatKm(walk.distance, 2)}km ${ctx.esc(walk.activity || 'Walk')}</div>
      <div class="ws-date">${formatWalkDateVN(walk.started || walk.created)}</div>

      <div class="ws-sec-title">THỐNG KÊ BUỔI TẬP (SUMMARY)</div>
      <div class="ws-grid">
        <div class="ws-stat"><b>${formatKm(walk.distance, 2)}</b><small>Distance (km)</small></div>
        <div class="ws-stat"><b>${formatDuration(walk.duration)}</b><small>Duration</small></div>
        <div class="ws-stat"><b>${formatPace(avgPace)}</b><small>Avg Pace (min/km)</small></div>
        <div class="ws-stat"><b>${walk.steps || 0}</b><small>Steps</small></div>
        <div class="ws-stat"><b>${walk.calories || 0}</b><small>Calories</small></div>
        <div class="ws-stat"><b>${Math.round(walk.elev_gain || 0)} m</b><small>El. Gain</small></div>
      </div>

      <div class="ws-social" id="ws-social"></div>
    </div>
  `;

  document.body.appendChild(ov);
  drawSocial();

  ov.querySelector('#ws-back')?.addEventListener('click', () => ctx.backOverlay('ws'));
  ov.querySelector('#ws-del')?.addEventListener('click', async () => {
    if (!confirm('Xoá buổi đi bộ này vĩnh viễn?')) return;
    await store.deleteWalk(walk.id);
    ctx.backOverlay('ws');
    ctx.render(true);
    ctx.toast('Đã xoá buổi đi bộ');
  });
  ov.querySelector('#ws-share')?.addEventListener('click', () => exportWalkCardPng(walk, owner, route));

  ctx.pushOverlay('ws', closeWalkSummary);

  setTimeout(() => {
    const mapEl = ov.querySelector('#ws-map');
    if (!mapEl) return;
    const center = route.length ? route[0] : [21.0285, 105.8542];
    activeSummaryMap = L.map(mapEl, {
      center,
      zoom: 15,
      zoomControl: false,
      attributionControl: true,
    });
    applyTileLayer(activeSummaryMap, mapEl, currentMapMode);

    if (route.length >= 2) {
      L.polyline(route, { color: '#10b981', weight: 10, opacity: 0.28, lineCap: 'round', lineJoin: 'round' }).addTo(activeSummaryMap);
      const line = L.polyline(route, { color: '#059669', weight: 4.5, opacity: 0.98, lineCap: 'round', lineJoin: 'round' }).addTo(activeSummaryMap);
      L.marker(route[0], { icon: makePinIcon('#22c55e') }).addTo(activeSummaryMap);
      L.marker(route[route.length - 1], { icon: makePinIcon('#e11d48') }).addTo(activeSummaryMap);
      activeSummaryMap.fitBounds(line.getBounds(), { padding: [34, 34], maxZoom: 17 });
    } else if (route.length === 1) {
      L.marker(route[0], { icon: makePinIcon('#22c55e') }).addTo(activeSummaryMap);
    }
    activeSummaryMap.invalidateSize();
  }, 60);
}

function exportWalkCardPng(walk, owner, route) {
  const W = 1080,
    H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  const F = '"Be Vietnam Pro",system-ui,sans-serif';

  g.fillStyle = '#f1f6f3';
  g.fillRect(0, 0, W, H);
  const gr = g.createLinearGradient(0, 0, W, 620);
  gr.addColorStop(0, '#10b981');
  gr.addColorStop(1, '#047857');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, 620);

  if (route.length >= 2) {
    const lats = route.map((p) => p[0]),
      lngs = route.map((p) => p[1]);
    const minLa = Math.min(...lats),
      maxLa = Math.max(...lats),
      minLn = Math.min(...lngs),
      maxLn = Math.max(...lngs);
    const span = Math.max(maxLa - minLa, maxLn - minLn, 0.0005);
    const cx = W / 2,
      cy = 310,
      scale = 430 / span;
    const midLa = (minLa + maxLa) / 2,
      midLn = (minLn + maxLn) / 2;
    const pts = route.map(([la, ln]) => [cx + (ln - midLn) * scale, cy - (la - midLa) * scale]);
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 22;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.stroke();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 10;
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.stroke();
  }

  g.fillStyle = '#0f231a';
  g.font = '900 48px ' + F;
  g.fillText(`${formatKm(walk.distance, 2)}km ${walk.activity || 'Walk'}`, 60, 700);
  g.fillStyle = '#5b7065';
  g.font = '600 28px ' + F;
  g.fillText(`${owner?.name || 'ShareFit'} · ${formatWalkDateVN(walk.started || walk.created)}`, 60, 748);

  const avgPace = walk.avg_pace || (walk.distance > 0.01 ? Math.round(walk.duration / walk.distance) : 0);
  const items = [
    [formatKm(walk.distance, 2), 'Distance (km)'],
    [formatDuration(walk.duration), 'Duration'],
    [formatPace(avgPace), 'Avg Pace (min/km)'],
    [String(walk.steps || 0), 'Steps'],
    [String(walk.calories || 0), 'Calories'],
    [String(Math.round(walk.elev_gain || 0)) + ' m', 'El. Gain'],
  ];
  items.forEach(([val, lbl], idx) => {
    const col = idx % 2,
      row = Math.floor(idx / 2);
    const x = 60 + col * 500,
      y = 860 + row * 150;
    g.fillStyle = '#0f231a';
    g.font = '900 68px ' + F;
    g.fillText(val, x, y);
    g.fillStyle = '#5b7065';
    g.font = '600 26px ' + F;
    g.fillText(lbl, x, y + 40);
  });

  g.fillStyle = '#059669';
  g.font = '800 26px ' + F;
  g.fillText('ShareFit · GPS Workout', 60, H - 40);

  cv.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sharefit-walk-${walk.date || 'summary'}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
}
