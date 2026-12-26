// GPS Live Walk View & Workout Summary — Ultra-Clean POI-Free Vector Map (MapLibre GL + OpenFreeMap)
// Shows ONLY crisp roads, street names, rivers & parks — ZERO restaurants/cafes/shops clutter, ZERO tile seams!

import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { walkEngine, formatDuration, formatPace, formatKm } from '../services/walkEngine.js';
import { store } from '../services/sync.js';

try {
  maplibregl.setWorkerUrl(new URL('./maplibre-worker.mjs', window.location.href).href);
} catch (e) {}

const ACTIVITIES = [
  { id: 'Walk', label: 'Walk', vi: 'Đi bộ' },
  { id: 'Run', label: 'Run', vi: 'Chạy bộ' },
  { id: 'Hike', label: 'Hike', vi: 'Leo núi / Dã ngoại' },
  { id: 'Cycle', label: 'Cycle', vi: 'Đạp xe' },
];

let mapStyleCache = {};
let currentMapTheme = localStorage.getItem('sf_vec_theme') || 'dark'; // dark | light

// Fetch OpenFreeMap vector style, strip ANY business/POI layers, and polish road & river contrast like Screenshot 3!
async function buildCleanVectorStyle(theme = 'dark') {
  if (mapStyleCache[theme]) return JSON.parse(JSON.stringify(mapStyleCache[theme]));
  const url = theme === 'light' ? 'https://tiles.openfreemap.org/styles/positron' : 'https://tiles.openfreemap.org/styles/dark';
  const style = await (await fetch(url)).json();

  style.layers = (style.layers || []).filter((l) => {
    const id = (l.id || '').toLowerCase();
    const sl = (l['source-layer'] || '').toLowerCase();
    // Explicitly remove any POI, shop, cafe, transit icon, aeroway clutter
    if (sl === 'poi' || id.includes('poi') || id.includes('shop') || id.includes('park_label')) return false;
    return true;
  });

  if (theme === 'dark') {
    for (const l of style.layers) {
      const id = l.id || '';
      if (id === 'background') l.paint = { ...(l.paint || {}), 'background-color': '#141c28' };
      else if (id === 'water') l.paint = { ...(l.paint || {}), 'fill-color': '#102442' };
      else if (id === 'waterway') l.paint = { ...(l.paint || {}), 'line-color': '#122b50' };
      else if (id === 'landuse_park' || id === 'landcover_wood') l.paint = { ...(l.paint || {}), 'fill-color': '#142625' };
      else if (id === 'landuse_residential') l.paint = { ...(l.paint || {}), 'fill-color': '#162030' };
      else if (id === 'building') l.paint = { ...(l.paint || {}), 'fill-color': '#1a2538', 'fill-opacity': 0.72 };
      else if (id === 'highway_path') l.paint = { ...(l.paint || {}), 'line-color': '#27364c', 'line-width': 1.4 };
      else if (id === 'highway_minor') l.paint = { ...(l.paint || {}), 'line-color': '#32445e' };
      else if (id === 'highway_major_casing') l.paint = { ...(l.paint || {}), 'line-color': '#1a2538' };
      else if (id === 'highway_major_inner' || id === 'highway_major_subtle') l.paint = { ...(l.paint || {}), 'line-color': '#42597a' };
      else if (id === 'highway_motorway_casing') l.paint = { ...(l.paint || {}), 'line-color': '#1b2b44' };
      else if (id === 'highway_motorway_inner' || id === 'highway_motorway_subtle') l.paint = { ...(l.paint || {}), 'line-color': '#52719c' };
      else if (id.startsWith('highway_name')) {
        l.paint = { ...(l.paint || {}), 'text-color': '#dce6f5', 'text-halo-color': '#0e1522', 'text-halo-width': 1.6 };
      } else if (id === 'water_name') {
        l.paint = { ...(l.paint || {}), 'text-color': '#6495d6', 'text-halo-color': '#0e1829', 'text-halo-width': 1.4 };
      } else if (id.startsWith('place_')) {
        l.paint = { ...(l.paint || {}), 'text-color': '#a8bdd8', 'text-halo-color': '#0e1522', 'text-halo-width': 1.6 };
      }
    }
  }

  mapStyleCache[theme] = style;
  return JSON.parse(JSON.stringify(style));
}

function toLngLat(pt) {
  return [pt[1], pt[0]]; // [lng, lat] for MapLibre
}

function routeToGeoJSON(routeLatLng) {
  const coords = (routeLatLng || []).map(toLngLat);
  return {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: coords.length >= 2 ? coords : coords.length === 1 ? [coords[0], coords[0]] : [],
    },
  };
}

let liveMap = null;
let liveMarker = null;
let liveMarkerEl = null;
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

function createUserPuckEl(heading = 0) {
  const el = document.createElement('div');
  el.style.cssText = 'position:relative;width:30px;height:30px;display:flex;align-items:center;justify-content:center;';
  el.innerHTML = `
    <div style="position:absolute;inset:-5px;border-radius:50%;background:rgba(56,189,248,0.26);"></div>
    <div style="width:16px;height:16px;border-radius:50%;background:#38bdf8;border:3px solid #fff;box-shadow:0 0 14px #38bdf8;"></div>
    <div class="puck-arrow" style="position:absolute;top:-5px;width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-bottom:8px solid #38bdf8;transform-origin:5px 20px;transform:rotate(${Math.round(heading)}deg);"></div>
  `;
  return el;
}

function createPinEl(color) {
  const el = document.createElement('div');
  el.style.cssText = `width:15px;height:15px;border-radius:50%;background:${color};border:2.5px solid #fff;box-shadow:0 0 10px ${color};`;
  return el;
}

function ensureRouteLayers(map, routeLatLng) {
  const data = routeToGeoJSON(routeLatLng);
  if (map.getSource('walk-route')) {
    map.getSource('walk-route').setData(data);
    return;
  }
  map.addSource('walk-route', { type: 'geojson', data });
  map.addLayer({
    id: 'walk-route-glow',
    type: 'line',
    source: 'walk-route',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#38bdf8', 'line-width': 12, 'line-opacity': 0.28, 'line-blur': 4 },
  });
  map.addLayer({
    id: 'walk-route-line',
    type: 'line',
    source: 'walk-route',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#38bdf8', 'line-width': 4.8, 'line-opacity': 0.98 },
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
          <button class="map-fab" id="walk-layer-btn" title="Đổi nền bản đồ Tối / Sáng">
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

export async function mountLiveWalkMap(ctx) {
  unmountLiveWalkMap();
  const el = document.getElementById('live-walk-map');
  if (!el) return;

  const snap = walkEngine.getSnapshot();
  const center = snap.currentPos ? [snap.currentPos.lng, snap.currentPos.lat] : [105.7645, 21.0355];

  let styleObj;
  try {
    styleObj = await buildCleanVectorStyle(currentMapTheme);
  } catch (e) {
    styleObj = 'https://tiles.openfreemap.org/styles/dark';
  }
  if (!document.getElementById('live-walk-map')) return;

  liveMap = new maplibregl.Map({
    container: el,
    style: styleObj,
    center,
    zoom: 15.8,
    attributionControl: { compact: true },
  });

  liveMap.on('load', () => {
    if (!liveMap) return;
    ensureRouteLayers(liveMap, walkEngine.getSnapshot().route);
    liveMap.resize();
  });

  liveMap.on('dragstart', () => {
    followUser = false;
  });

  if (snap.currentPos) {
    liveMarkerEl = createUserPuckEl(snap.heading);
    liveMarker = new maplibregl.Marker({ element: liveMarkerEl }).setLngLat([snap.currentPos.lng, snap.currentPos.lat]).addTo(liveMap);
  }

  document.getElementById('walk-recenter')?.addEventListener('click', () => {
    followUser = true;
    const s = walkEngine.getSnapshot();
    if (s.currentPos && liveMap) liveMap.flyTo({ center: [s.currentPos.lng, s.currentPos.lat], zoom: Math.max(liveMap.getZoom(), 16) });
    else walkEngine.startPreviewGps();
  });

  document.getElementById('walk-layer-btn')?.addEventListener('click', async () => {
    currentMapTheme = currentMapTheme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('sf_vec_theme', currentMapTheme);
    if (!liveMap) return;
    try {
      const st = await buildCleanVectorStyle(currentMapTheme);
      liveMap.setStyle(st);
      liveMap.once('styledata', () => {
        if (liveMap) ensureRouteLayers(liveMap, walkEngine.getSnapshot().route);
      });
      ctx.toast(currentMapTheme === 'dark' ? 'Bản đồ tối giản (Tối)' : 'Bản đồ tối giản (Sáng)');
    } catch (e) {}
  });

  document.getElementById('walk-sheet-toggle')?.addEventListener('click', () => {
    showExpandedStats = !showExpandedStats;
    const ex = document.getElementById('wk-extra');
    if (ex) ex.style.display = showExpandedStats ? '' : 'none';
    setTimeout(() => liveMap?.resize(), 60);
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
      setTimeout(() => liveMap?.resize(), 60);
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
      const lngLat = [s.currentPos.lng, s.currentPos.lat];
      if (!liveMarker) {
        liveMarkerEl = createUserPuckEl(s.heading);
        liveMarker = new maplibregl.Marker({ element: liveMarkerEl }).setLngLat(lngLat).addTo(liveMap);
        liveMap.flyTo({ center: lngLat, zoom: 16.5 });
      } else {
        liveMarker.setLngLat(lngLat);
        const ar = liveMarkerEl?.querySelector('.puck-arrow');
        if (ar) ar.style.transform = `rotate(${Math.round(s.heading)}deg)`;
      }
      if (followUser) liveMap.easeTo({ center: lngLat, duration: 400 });
    }
    if (liveMap && liveMap.isStyleLoaded() && s.route) {
      ensureRouteLayers(liveMap, s.route);
    }
  });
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
    liveMarker = null;
    liveMarkerEl = null;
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

export async function openWalkSummary(walk, ctx) {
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

      <div class="ws-sec-title">SUMMARY</div>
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

  const mapEl = ov.querySelector('#ws-map');
  if (!mapEl) return;
  let styleObj;
  try {
    styleObj = await buildCleanVectorStyle(currentMapTheme);
  } catch (e) {
    styleObj = 'https://tiles.openfreemap.org/styles/dark';
  }
  if (!ov.isConnected) return;

  const center = route.length ? toLngLat(route[0]) : [105.7645, 21.0355];
  activeSummaryMap = new maplibregl.Map({
    container: mapEl,
    style: styleObj,
    center,
    zoom: 15,
    attributionControl: { compact: true },
  });

  activeSummaryMap.on('load', () => {
    if (!activeSummaryMap) return;
    if (route.length >= 2) {
      ensureRouteLayers(activeSummaryMap, route);
      new maplibregl.Marker({ element: createPinEl('#34d399') }).setLngLat(toLngLat(route[0])).addTo(activeSummaryMap);
      new maplibregl.Marker({ element: createPinEl('#fb7185') }).setLngLat(toLngLat(route[route.length - 1])).addTo(activeSummaryMap);
      const bounds = new maplibregl.LngLatBounds();
      route.forEach((p) => bounds.extend(toLngLat(p)));
      activeSummaryMap.fitBounds(bounds, { padding: 40, maxZoom: 17, duration: 0 });
    } else if (route.length === 1) {
      new maplibregl.Marker({ element: createPinEl('#34d399') }).setLngLat(toLngLat(route[0])).addTo(activeSummaryMap);
    }
    activeSummaryMap.resize();
  });
}

function exportWalkCardPng(walk, owner, route) {
  const W = 1080,
    H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  const F = '"Be Vietnam Pro",system-ui,sans-serif';

  g.fillStyle = '#080c14';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#121a28';
  g.fillRect(48, 48, W - 96, 540);

  if (route.length >= 2) {
    const lats = route.map((p) => p[0]),
      lngs = route.map((p) => p[1]);
    const minLa = Math.min(...lats),
      maxLa = Math.max(...lats),
      minLn = Math.min(...lngs),
      maxLn = Math.max(...lngs);
    const span = Math.max(maxLa - minLa, maxLn - minLn, 0.0005);
    const cx = W / 2,
      cy = 318,
      scale = 430 / span;
    const midLa = (minLa + maxLa) / 2,
      midLn = (minLn + maxLn) / 2;
    const pts = route.map(([la, ln]) => [cx + (ln - midLn) * scale, cy - (la - midLa) * scale]);
    g.strokeStyle = 'rgba(56,189,248,0.3)';
    g.lineWidth = 22;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.stroke();
    g.strokeStyle = '#38bdf8';
    g.lineWidth = 10;
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.stroke();
  }

  g.fillStyle = '#ffffff';
  g.font = '900 48px ' + F;
  g.fillText(`${formatKm(walk.distance, 2)}km ${walk.activity || 'Walk'}`, 60, 680);
  g.fillStyle = '#8b9bb4';
  g.font = '600 28px ' + F;
  g.fillText(`${owner?.name || 'ShareFit'} · ${formatWalkDateVN(walk.started || walk.created)}`, 60, 728);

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
      y = 850 + row * 150;
    g.fillStyle = '#ffffff';
    g.font = '900 68px ' + F;
    g.fillText(val, x, y);
    g.fillStyle = '#8b9bb4';
    g.font = '600 26px ' + F;
    g.fillText(lbl, x, y + 40);
  });

  g.fillStyle = '#38bdf8';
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
