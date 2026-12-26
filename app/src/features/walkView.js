// GPS Live Walk View & Workout Summary v2.5
// Code-split MapLibre GL POI-free Vector Map + Auto-Pause + Voice Cues + 1km Splits + Elevation Sparkline + Route Playback + GPX Export!

import 'maplibre-gl/dist/maplibre-gl.css';
import { walkEngine, formatDuration, formatPace, formatKm, getWalkPrefs, setWalkPrefs } from '../services/walkEngine.js';
import { store } from '../services/sync.js';
import { hapticLight, hapticMedium, hapticSuccess, speakVN } from '../services/haptics.js';
import { cadenceAudio, CADENCE_PRESETS } from './cadenceAudio.js';
import { launchNeonConfetti, detectWalkPrBreak } from './prCelebrate.js';

const COACH_MODES = [
  { id: 'free', name: 'Tự do (Không giới hạn)', desc: 'Ghi GPS tự do theo nhịp của bạn', type: 'free' },
  { id: 'fatburn', name: 'Đốt mỡ HIIT 30 phút', desc: 'Luân phiên 2p đi nhanh / 1p đi chậm (10 hiệp)', type: 'interval', fastSec: 120, slowSec: 60, rounds: 10 },
  { id: 'c25k', name: 'Chạy 5K người mới', desc: 'Luân phiên 1p chạy nhẹ / 2p đi bộ (8 hiệp)', type: 'interval', fastSec: 60, slowSec: 120, rounds: 8 },
  { id: 'km3', name: 'Mục tiêu 3 km', desc: 'Thông báo giọng nói tại mốc 50% & 100%', type: 'dist', targetKm: 3 },
  { id: 'km5', name: 'Mục tiêu 5 km', desc: 'Chinh phục 5K với mốc hướng dẫn tự động', type: 'dist', targetKm: 5 },
];
let activeCoachId = localStorage.getItem('sf_walk_coach') || 'free';
let lastCoachCueKey = '';
let activeGhost = null; // { type: 'pace'|'walk', id, name, paceSec?, distanceKm?, durationSec?, route? }
let liveGhostMarker = null;
let lastGhostVoiceKm = 0;

const GHOST_PACE_PRESETS = [
  { type: 'pace', id: 'p-600', name: 'Đi bộ nhanh (10:00/km)', paceSec: 600 },
  { type: 'pace', id: 'p-510', name: 'Đi bộ thể thao (8:30/km)', paceSec: 510 },
  { type: 'pace', id: 'p-420', name: 'Chạy nhẹ (7:00/km)', paceSec: 420 },
  { type: 'pace', id: 'p-360', name: 'Chạy nhanh (6:00/km)', paceSec: 360 },
];

export function setGhostFromWalk(walk, ownerName) {
  const route = parseRoute(walk.route);
  activeGhost = {
    type: 'walk',
    id: 'w-' + walk.id,
    name: `${ownerName || 'Kỷ lục'} · ${formatKm(walk.distance, 2)} km`,
    distanceKm: Math.max(0.05, Number(walk.distance || 0.5)),
    durationSec: Math.max(30, Number(walk.duration || 300)),
    route,
  };
  lastGhostVoiceKm = 0;
}

function computeGhostLive(snap) {
  if (!activeGhost || snap.status === 'idle') return null;
  const elapsed = Math.max(0, snap.elapsedSec || 0);
  let ghostKm = 0;
  let ghostLngLat = null;
  if (activeGhost.type === 'pace') {
    ghostKm = elapsed / activeGhost.paceSec;
  } else {
    const prog = Math.min(1, elapsed / Math.max(1, activeGhost.durationSec));
    ghostKm = activeGhost.distanceKm * prog;
    const rt = activeGhost.route || [];
    if (rt.length >= 2) {
      const fIdx = prog * (rt.length - 1);
      const i0 = Math.floor(fIdx);
      const i1 = Math.min(rt.length - 1, i0 + 1);
      const frac = fIdx - i0;
      ghostLngLat = [
        rt[i0][1] + (rt[i1][1] - rt[i0][1]) * frac,
        rt[i0][0] + (rt[i1][0] - rt[i0][0]) * frac,
      ];
    }
  }
  const deltaM = Math.round((snap.distanceKm - ghostKm) * 1000);
  const ahead = deltaM >= 0;
  const absM = Math.abs(deltaM);
  const label = ahead ? `👻 Dẫn trước +${absM}m 🔥` : `👻 Chậm hơn -${absM}m ⚡`;
  return { ahead, deltaM, label, ghostLngLat, ghostKm };
}

function createGhostMarkerEl() {
  const el = document.createElement('div');
  el.style.cssText = 'width:30px;height:30px;border-radius:50%;background:rgba(167,139,250,0.92);border:2.5px solid #ffffff;box-shadow:0 0 18px rgba(167,139,250,0.95);display:flex;align-items:center;justify-content:center;font-size:15px;pointer-events:none;';
  el.textContent = '👻';
  return el;
}

function ensureGhostRouteLayer(map, routeLatLng) {
  const coords = (routeLatLng || []).map(toLngLat);
  const data = {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: coords.length >= 2 ? coords : [] },
  };
  if (map.getSource('walk-ghost-route')) {
    map.getSource('walk-ghost-route').setData(data);
    return;
  }
  map.addSource('walk-ghost-route', { type: 'geojson', data });
  map.addLayer({
    id: 'walk-ghost-line',
    type: 'line',
    source: 'walk-ghost-route',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#a78bfa', 'line-width': 3.6, 'line-opacity': 0.55, 'line-dasharray': [2.2, 1.8] },
  });
}

function getCoachStatusText(snap) {
  const m = COACH_MODES.find((x) => x.id === activeCoachId) || COACH_MODES[0];
  if (m.type === 'free') return { title: '🎯 Chế độ: Tự do', sub: 'Chạm chọn bài tập biến tốc / mục tiêu ▾', cueKey: '' };
  if (snap.status === 'idle') return { title: `🎯 ${m.name}`, sub: m.desc, cueKey: '' };
  if (m.type === 'dist') {
    const pct = Math.min(100, Math.round((snap.distanceKm / m.targetKm) * 100));
    const cueKey = pct >= 100 ? 'd100' : pct >= 50 ? 'd50' : '';
    const cueText = pct >= 100 ? `Chúc mừng bạn đã hoàn thành mục tiêu ${m.targetKm} ki lô mét!` : `Bạn đã đi được một nửa chặng đường, cố lên!`;
    return { title: `🎯 ${m.name} (${pct}%)`, sub: `${formatKm(snap.distanceKm, 2)} / ${m.targetKm} km`, cueKey, cueText };
  }
  const cycle = m.fastSec + m.slowSec;
  const round = Math.min(m.rounds, Math.floor(snap.elapsedSec / cycle) + 1);
  const inCycle = snap.elapsedSec % cycle;
  const isFast = inCycle < m.fastSec;
  const left = isFast ? m.fastSec - inCycle : cycle - inCycle;
  const cueKey = `r${round}-${isFast ? 'f' : 's'}`;
  const cueText = isFast ? `Hiệp ${round}. Bắt đầu tăng tốc!` : `Hiệp ${round}. Đi chậm hồi sức!`;
  return {
    title: `${isFast ? '🔥 TĂNG TỐC' : '💨 HỒI SỨC'} · Hiệp ${round}/${m.rounds}`,
    sub: `Còn ${formatDuration(left)} · ${m.name}`,
    cueKey,
    cueText,
  };
}

let _mlPromise = null;
async function loadMapLibre() {
  if (!_mlPromise) {
    _mlPromise = import('maplibre-gl').then((ml) => {
      try {
        ml.setWorkerUrl(new URL('./maplibre-worker.mjs', window.location.href).href);
      } catch (e) {}
      return ml;
    });
  }
  return _mlPromise;
}

const ACTIVITIES = [
  { id: 'Walk', label: 'Walk', vi: 'Đi bộ' },
  { id: 'Run', label: 'Run', vi: 'Chạy bộ' },
  { id: 'Hike', label: 'Hike', vi: 'Leo núi / Dã ngoại' },
  { id: 'Cycle', label: 'Cycle', vi: 'Đạp xe' },
];

let mapStyleCache = {};
let currentMapTheme = localStorage.getItem('sf_vec_theme') || 'dark';

async function buildCleanVectorStyle(theme = 'dark') {
  if (mapStyleCache[theme]) return JSON.parse(JSON.stringify(mapStyleCache[theme]));
  const url = theme === 'light' ? 'https://tiles.openfreemap.org/styles/positron' : 'https://tiles.openfreemap.org/styles/dark';
  const style = await (await fetch(url)).json();

  style.layers = (style.layers || []).filter((l) => {
    const id = (l.id || '').toLowerCase();
    const sl = (l['source-layer'] || '').toLowerCase();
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

const toLngLat = (pt) => [pt[1], pt[0]];

// Gentle 1-pass Chaikin smoothing (0.82/0.18): keeps straight lines razor-straight AND preserves subtle 1-step weaves!
function smoothRouteForDisplay(pts) {
  if (!pts || pts.length < 3) return pts || [];
  const next = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i],
      b = pts[i + 1];
    next.push([a[0] * 0.82 + b[0] * 0.18, a[1] * 0.82 + b[1] * 0.18]);
    next.push([a[0] * 0.18 + b[0] * 0.82, a[1] * 0.18 + b[1] * 0.82]);
  }
  next.push(pts[pts.length - 1]);
  return next;
}

function routeToGeoJSON(routeLatLng, smooth = true) {
  const src = smooth && routeLatLng && routeLatLng.length >= 3 ? smoothRouteForDisplay(routeLatLng) : routeLatLng || [];
  const coords = src.map(toLngLat);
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
let liveStartMarker = null;
let liveUnsub = null;
let liveHeadingUnsub = null;
let liveAnimRaf = 0;
let dispLngLat = null;
let targetLngLat = null;
let dispHeading = 0;
let targetHeading = 0;
let latestRouteRef = [];
let latestTrackingActive = false;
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

function parseJsonArr(v) {
  if (Array.isArray(v)) return v;
  try {
    const a = JSON.parse(v || '[]');
    return Array.isArray(a) ? a : [];
  } catch (e) {
    return [];
  }
}

export function formatWalkDateVN(ts) {
  const d = new Date(ts || Date.now());
  const days = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  return `${days[d.getDay()]}, thg ${d.getMonth() + 1} ${d.getDate()} lúc ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function createUserPuckEl() {
  const el = document.createElement('div');
  el.style.cssText = 'position:relative;width:32px;height:32px;display:flex;align-items:center;justify-content:center;pointer-events:none;';
  el.innerHTML = `
    <div style="position:absolute;inset:0;border-radius:50%;background:rgba(56,189,248,0.26);box-shadow:0 0 18px rgba(56,189,248,0.45);"></div>
    <div style="position:relative;width:17px;height:17px;border-radius:50%;background:#38bdf8;border:3px solid #ffffff;box-shadow:0 0 12px rgba(56,189,248,0.95);"></div>
  `;
  return el;
}

function createPinEl(color, label = '') {
  const el = document.createElement('div');
  el.style.cssText = `min-width:22px;height:22px;padding:0 5px;border-radius:99px;background:${color};border:2.5px solid #fff;box-shadow:0 0 12px ${color};color:#041222;font-size:10px;font-weight:900;display:flex;align-items:center;justify-content:center;letter-spacing:0.02em;`;
  el.textContent = label;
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
  const gpsCls = acc <= 18 ? 'strong' : acc <= 65 ? 'good' : '';
  const act = ACTIVITIES.find((a) => a.id === snap.activity) || ACTIVITIES[0];
  const isIdle = snap.status === 'idle';
  const isPaused = snap.status === 'paused' || snap.status === 'auto_paused';

  return `
    <div class="walk-screen" id="walk-screen">
      <div class="walk-top">
        <button class="walk-act-btn" id="walk-act-pick" ${!isIdle ? 'disabled' : ''}>
          <b>${act.label} ▾</b>
          <small>${
            isIdle
              ? act.vi + ' · Bấm đổi bộ môn'
              : snap.status === 'auto_paused'
                ? 'Tự tạm dừng (đang đứng yên)'
                : isPaused
                  ? act.vi + ' · Đang tạm dừng'
                  : act.vi + ' · Đang ghi GPS liên tục'
          }</small>
        </button>
        <div style="display:flex;gap:5px;align-items:center">
          <button id="walk-cadence-btn" class="btn-soft ${cadenceAudio.getSpm() ? 'btn-primary' : ''}" style="height:36px;padding:0 8px;border-radius:11px;font-size:12px" title="Máy đếm nhịp bước SPM">🥁${cadenceAudio.getSpm() ? ' ' + cadenceAudio.getSpm() : ''}</button>
          <button id="walk-heatmap-btn" class="btn-soft" style="width:36px;height:36px;padding:0;border-radius:11px" title="Bản đồ nhiệt & Lãnh thổ">🗺️</button>
          <button id="walk-cfg-btn" class="btn-soft" style="width:36px;height:36px;padding:0;border-radius:11px" title="Cài đặt GPS">⚙️</button>
          <button id="walk-hist-btn" class="btn-soft" style="padding:8px 10px;font-size:12px;border-radius:11px">Lịch sử</button>
        </div>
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
        ${(() => {
          const cs = getCoachStatusText(snap);
          const gl = computeGhostLive(snap);
          return `<div class="walk-mode-row">
            <div class="coach-banner" id="walk-coach-pick" style="flex:1;margin:0">
              <div style="min-width:0"><b id="wk-coach-t">${cs.title}</b><div class="t-muted" id="wk-coach-s" style="font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${cs.sub}</div></div>
              <span style="color:var(--blue);font-weight:800;font-size:11px;white-space:nowrap">${isIdle ? 'Đổi ▾' : 'LIVE'}</span>
            </div>
            <button class="ghost-pill-btn ${activeGhost ? 'on' : ''}" id="walk-ghost-pick" ${!isIdle ? 'disabled' : ''} title="Đua với Bóng Ma Kỷ Lục">
              <span>👻</span>
              <small>${activeGhost ? 'Bóng ma: BẬT' : 'Đấu Bóng ma'}</small>
            </button>
          </div>
          <div class="ghost-live-bar ${gl ? (gl.ahead ? 'ahead' : 'behind') : ''}" id="wk-ghost-live" style="${activeGhost && !isIdle ? '' : 'display:none'}">
            <span id="wk-ghost-name">Đang đấu: ${activeGhost ? activeGhost.name : ''}</span>
            <b id="wk-ghost-delta">${gl ? gl.label : '👻 Chuẩn bị xuất phát'}</b>
          </div>`;
        })()}
        <div class="walk-primary-stats">
          <div><b id="wk-dist">${formatKm(snap.distanceKm, 2)}</b><small>Distance (km)</small></div>
          <div><b id="wk-dur">${formatDuration(snap.elapsedSec)}</b><small>Duration</small></div>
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
              ? `<button class="start-btn" id="wk-start">Bắt đầu đi bộ</button>`
              : `<div class="walk-ctrl-row">
                   <button class="pause-btn" id="wk-pause">${isPaused ? 'Tiếp tục' : 'Tạm dừng'}</button>
                   <button class="stop-btn" id="wk-finish">Kết thúc</button>
                 </div>`
          }
        </div>
      </div>
    </div>
  `;
}

function openWalkSettingsModal(ctx) {
  const prefs = getWalkPrefs();
  const o = document.createElement('div');
  o.className = 'ov';
  o.innerHTML = `<div class="cb">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:12px">
      <b style="font-size:17px">⚙️ Cài đặt Đi bộ GPS</b>
      <button id="wcfg-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
    </div>
    <label class="sf-link-row" style="margin:8px 0">
      <div class="sf-row-mid"><b>Tự động tạm dừng (Auto-Pause)</b><span>Dừng đồng hồ khi đứng yên lâu hơn 8 giây</span></div>
      <input type="checkbox" id="wcfg-ap" ${prefs.autoPause ? 'checked' : ''} style="width:20px;height:20px;margin:0;accent-color:var(--blue)">
    </label>
    <label class="sf-link-row" style="margin:8px 0">
      <div class="sf-row-mid"><b>Thông báo giọng nói mỗi 1 km</b><span>Đọc thành tích tiếng Việt &amp; rung mỗi km</span></div>
      <input type="checkbox" id="wcfg-vc" ${prefs.voiceCue ? 'checked' : ''} style="width:20px;height:20px;margin:0;accent-color:var(--blue)">
    </label>
    <button class="btn-primary btn-full" style="margin-top:14px" id="wcfg-ok">Lưu cài đặt</button>
  </div>`;
  ctx.pushOverlay('wcfg', () => o.remove());
  document.body.appendChild(o);
  o.querySelector('#wcfg-x').onclick = () => ctx.backOverlay('wcfg');
  o.onclick = (e) => {
    if (e.target === o) ctx.backOverlay('wcfg');
  };
  o.querySelector('#wcfg-ok').onclick = () => {
    setWalkPrefs({ autoPause: o.querySelector('#wcfg-ap').checked, voiceCue: o.querySelector('#wcfg-vc').checked });
    ctx.backOverlay('wcfg');
    ctx.toast('Đã lưu cài đặt GPS!');
  };
}

export async function mountLiveWalkMap(ctx) {
  unmountLiveWalkMap();
  const el = document.getElementById('live-walk-map');
  if (!el) return;

  const maplibregl = await loadMapLibre();
  if (!document.getElementById('live-walk-map')) return;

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
    const curSnap = walkEngine.getSnapshot();
    if (activeGhost?.route?.length >= 2) {
      ensureGhostRouteLayer(liveMap, activeGhost.route);
    }
    ensureRouteLayers(liveMap, curSnap.route);
    if (curSnap.status !== 'idle' && curSnap.route?.length >= 1) {
      liveStartMarker = new maplibregl.Marker({ element: createPinEl('#34d399', 'Bắt đầu') })
        .setLngLat(toLngLat(curSnap.route[0]))
        .addTo(liveMap);
    }
    liveMap.resize();
  });

  liveMap.on('dragstart', () => (followUser = false));

  let hasRealLock = !!(snap.currentPos && !snap.currentPos.cached);
  if (snap.currentPos) {
    dispLngLat = [snap.currentPos.lng, snap.currentPos.lat];
    targetLngLat = [snap.currentPos.lng, snap.currentPos.lat];
    liveMarkerEl = createUserPuckEl();
    liveMarker = new maplibregl.Marker({ element: liveMarkerEl }).setLngLat(dispLngLat).addTo(liveMap);
  }
  latestRouteRef = snap.route || [];
  latestTrackingActive = snap.status !== 'idle';

  // 60fps smooth position glide + live-glued curved route tail (clean blue dot only, no arrow!)
  let lastFrameMs = performance.now();
  const animTick = (now) => {
    if (!liveMap) return;
    const dt = Math.min(0.1, Math.max(0.004, (now - lastFrameMs) / 1000));
    lastFrameMs = now;

    if (targetLngLat && dispLngLat && liveMarker) {
      const dLng = targetLngLat[0] - dispLngLat[0];
      const dLat = targetLngLat[1] - dispLngLat[1];
      const distSq = dLng * dLng + dLat * dLat;
      if (distSq > 1e-14) {
        const alpha = distSq > 1e-6 ? 1 : 1 - Math.exp(-dt * 11.0); // snappy ~180ms glide per single footstep!
        dispLngLat = [dispLngLat[0] + dLng * alpha, dispLngLat[1] + dLat * alpha];
        liveMarker.setLngLat(dispLngLat);
        if (followUser && !liveMap.isMoving()) {
          liveMap.jumpTo({ center: dispLngLat });
        }
        // Keep the neon route tail glued straight into the center of the blue dot!
        if (latestTrackingActive && latestRouteRef.length >= 1 && liveMap.isStyleLoaded()) {
          ensureRouteLayers(liveMap, [...latestRouteRef, [dispLngLat[1], dispLngLat[0]]]);
        }
      }
    }
    liveAnimRaf = requestAnimationFrame(animTick);
  };
  liveAnimRaf = requestAnimationFrame(animTick);

  document.getElementById('walk-cadence-btn')?.addEventListener('click', () => {
    hapticLight();
    const curSpm = cadenceAudio.getSpm();
    const o = document.createElement('div');
    o.className = 'ov';
    o.innerHTML = `<div class="cb">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
        <b style="font-size:17px">🥁 Máy đếm nhịp bước (SPM)</b>
        <button id="cad-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
      </div>
      <p class="t-muted t-xs" style="margin:0 0 10px">Phát tiếng nhịp chuẩn phòng thu giúp bạn giữ nhịp chân đều, đốt mỡ hiệu quả hơn &amp; tránh chấn thương!</p>
      ${CADENCE_PRESETS.map(
        (p) => `<button class="btn-full ${curSpm === p.spm ? 'btn-primary' : ''}" style="margin-bottom:7px;text-align:left;padding:10px 13px" data-cad="${p.spm}">
          <b style="display:block;font-size:13.5px">${p.label}</b>
          <span style="font-size:11px;opacity:.82;font-weight:500">${p.sub}</span>
        </button>`
      ).join('')}
    </div>`;
    ctx.pushOverlay('cad', () => o.remove());
    document.body.appendChild(o);
    o.querySelector('#cad-x').onclick = () => ctx.backOverlay('cad');
    o.onclick = (e) => {
      if (e.target === o) return ctx.backOverlay('cad');
      const b = e.target.closest('[data-cad]');
      if (b) {
        const spm = +b.dataset.cad;
        if (spm > 0) {
          cadenceAudio.start(spm);
          ctx.toast(`🥁 Đã bật nhịp ${spm} bước/phút!`);
        } else {
          cadenceAudio.stop();
          ctx.toast('Đã tắt máy đếm nhịp bước');
        }
        const btn = document.getElementById('walk-cadence-btn');
        if (btn) {
          btn.className = 'btn-soft ' + (spm ? 'btn-primary' : '');
          btn.textContent = spm ? '🥁 ' + spm : '🥁';
        }
        ctx.backOverlay('cad');
      }
    };
  });
  document.getElementById('walk-heatmap-btn')?.addEventListener('click', async () => {
    hapticLight();
    const { openHeatmapExplorer } = await import('./heatmapExplorer.js');
    openHeatmapExplorer(store.data, ctx);
  });
  document.getElementById('walk-cfg-btn')?.addEventListener('click', () => openWalkSettingsModal(ctx));
  document.getElementById('walk-recenter')?.addEventListener('click', () => {
    hapticLight();
    followUser = true;
    const s = walkEngine.getSnapshot();
    if (s.currentPos && liveMap) {
      liveMap.flyTo({ center: [s.currentPos.lng, s.currentPos.lat], zoom: Math.max(liveMap.getZoom(), 16.4), duration: 450 });
    }
    if (!s.currentPos || s.currentPos.cached || s.accuracy > 50) {
      walkEngine.startPreviewGps(ctx.getMyLatestBody()?.height);
    }
  });

  document.getElementById('walk-layer-btn')?.addEventListener('click', async () => {
    hapticLight();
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

  document.getElementById('walk-ghost-pick')?.addEventListener('click', () => {
    if (walkEngine.status !== 'idle') return;
    hapticLight();
    const routeWalks = (store.data.walks || [])
      .filter((w) => parseRoute(w.route).length >= 2 && Number(w.distance || 0) >= 0.02)
      .sort((a, b) => Number(b.distance || 0) - Number(a.distance || 0))
      .slice(0, 6);

    const o = document.createElement('div');
    o.className = 'ov';
    o.innerHTML = `<div class="cb" style="max-height:84vh;overflow:auto">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
        <b style="font-size:17px">👻 Đấu Bóng Ma (Ghost Pacer)</b>
        <button id="gh-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
      </div>
      <p class="t-muted t-xs" style="margin:0 0 10px">Đua trực tiếp với kỷ lục của chính bạn, bạn bè trong nhóm hoặc tốc độ mục tiêu — hiện chênh lệch (+/- mét) ngay trên bản đồ!</p>
      <button class="btn-full ${!activeGhost ? 'btn-primary' : ''}" style="margin-bottom:8px;text-align:left" data-gh-off="1"><b>🚫 Tắt Bóng Ma</b> · Đi bộ tự do</button>
      <div class="t-muted t-xs" style="font-weight:800;margin:10px 0 6px;letter-spacing:.05em">TỐC ĐỘ MỤC TIÊU</div>
      ${GHOST_PACE_PRESETS.map(
        (p) => `<button class="btn-full ${activeGhost?.id === p.id ? 'btn-primary' : ''}" style="margin-bottom:6px;text-align:left" data-gh-pace="${p.id}"><b>⚡ ${p.name}</b></button>`
      ).join('')}
      ${
        routeWalks.length
          ? `<div class="t-muted t-xs" style="font-weight:800;margin:10px 0 6px;letter-spacing:.05em">KỶ LỤC LỊCH SỬ &amp; BẠN BÈ (CÓ BẢN ĐỒ)</div>
             ${routeWalks
               .map((w) => {
                 const u = ctx.getUser(w.user_id);
                 const gid = 'w-' + w.id;
                 return `<button class="btn-full ${activeGhost?.id === gid ? 'btn-primary' : ''}" style="margin-bottom:6px;text-align:left" data-gh-walk="${w.id}">
                   <b>👻 ${ctx.esc(u.name)} · ${formatKm(w.distance, 2)} km</b>
                   <span style="display:block;font-size:11px;opacity:.8">${formatDuration(w.duration)} · ${w.date.split('-').reverse().join('/')}</span>
                 </button>`;
               })
               .join('')}`
          : ''
      }
    </div>`;
    ctx.pushOverlay('gh', () => o.remove());
    document.body.appendChild(o);
    o.querySelector('#gh-x').onclick = () => ctx.backOverlay('gh');
    o.onclick = (e) => {
      if (e.target === o) return ctx.backOverlay('gh');
      if (e.target.closest('[data-gh-off]')) {
        activeGhost = null;
        if (liveGhostMarker) {
          liveGhostMarker.remove();
          liveGhostMarker = null;
        }
        if (liveMap?.isStyleLoaded() && liveMap.getSource('walk-ghost-route')) {
          ensureGhostRouteLayer(liveMap, []);
        }
        ctx.backOverlay('gh');
        ctx.render(true);
        return;
      }
      const pb = e.target.closest('[data-gh-pace]');
      if (pb) {
        activeGhost = GHOST_PACE_PRESETS.find((x) => x.id === pb.dataset.ghPace) || null;
        lastGhostVoiceKm = 0;
        ctx.backOverlay('gh');
        ctx.toast('👻 Đã kích hoạt ' + activeGhost.name);
        ctx.render(true);
        return;
      }
      const wb = e.target.closest('[data-gh-walk]');
      if (wb) {
        const w = routeWalks.find((x) => String(x.id) === String(wb.dataset.ghWalk));
        if (w) {
          setGhostFromWalk(w, ctx.getUser(w.user_id).name);
          ctx.backOverlay('gh');
          ctx.toast('👻 Sẵn sàng đấu với ' + activeGhost.name + '!');
          ctx.render(true);
        }
      }
    };
  });
  document.getElementById('walk-hist-btn')?.addEventListener('click', () => ctx.openWalkHistory());
  document.getElementById('walk-coach-pick')?.addEventListener('click', () => {
    if (walkEngine.status !== 'idle') return;
    hapticLight();
    const o = document.createElement('div');
    o.className = 'ov';
    o.innerHTML = `<div class="cb">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
        <b style="font-size:17px">🎯 Chế độ bài tập GPS</b>
        <button id="cm-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
      </div>
      ${COACH_MODES.map(
        (m) => `<button class="btn-full ${activeCoachId === m.id ? 'btn-primary' : ''}" style="margin-bottom:8px;text-align:left;padding:11px 14px" data-cm="${m.id}">
          <b style="display:block;font-size:14px">${m.name}</b>
          <span style="font-size:11.5px;opacity:0.85;font-weight:500">${m.desc}</span>
        </button>`
      ).join('')}
    </div>`;
    ctx.pushOverlay('cm', () => o.remove());
    document.body.appendChild(o);
    o.querySelector('#cm-x').onclick = () => ctx.backOverlay('cm');
    o.onclick = (e) => {
      if (e.target === o) ctx.backOverlay('cm');
      const b = e.target.closest('[data-cm]');
      if (b) {
        activeCoachId = b.dataset.cm;
        localStorage.setItem('sf_walk_coach', activeCoachId);
        lastCoachCueKey = '';
        ctx.backOverlay('cm');
        ctx.render(true);
      }
    };
  });
  bindWalkActionButtons(ctx);
  walkEngine.startPreviewGps(ctx.getMyLatestBody()?.height);

  let prevStatus = snap.status;
  liveUnsub = walkEngine.subscribe((s) => {
    if (!document.getElementById('live-walk-map')) return;
    if (s.status !== prevStatus) {
      prevStatus = s.status;
      const isP = s.status === 'paused' || s.status === 'auto_paused';
      const actWrap = document.getElementById('wk-actions');
      if (actWrap) {
        actWrap.innerHTML =
          s.status === 'idle'
            ? `<button class="start-btn" id="wk-start">Bắt đầu đi bộ</button>`
            : `<div class="walk-ctrl-row">
                 <button class="pause-btn" id="wk-pause">${isP ? 'Tiếp tục' : 'Tạm dừng'}</button>
                 <button class="stop-btn" id="wk-finish">Kết thúc</button>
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

    const cs = getCoachStatusText(s);
    const ctEl = document.getElementById('wk-coach-t');
    const csEl = document.getElementById('wk-coach-s');
    if (ctEl) ctEl.textContent = cs.title;
    if (csEl) csEl.textContent = cs.sub;
    if (cs.cueKey && cs.cueKey !== lastCoachCueKey && s.status === 'running') {
      lastCoachCueKey = cs.cueKey;
      hapticSuccess();
      if (getWalkPrefs().voiceCue && cs.cueText) speakVN(cs.cueText);
    }

    // Live Ghost Pacer telemetry + moving ghost marker on map
    const gl = computeGhostLive(s);
    const glBar = document.getElementById('wk-ghost-live');
    if (glBar) {
      if (gl) {
        glBar.style.display = '';
        glBar.className = 'ghost-live-bar ' + (gl.ahead ? 'ahead' : 'behind');
        const gName = document.getElementById('wk-ghost-name');
        const gDel = document.getElementById('wk-ghost-delta');
        if (gName) gName.textContent = 'Đấu: ' + activeGhost.name;
        if (gDel) gDel.textContent = gl.label;
        const halfMark = Math.floor(s.distanceKm * 2);
        if (halfMark > lastGhostVoiceKm && halfMark >= 1 && s.status === 'running') {
          lastGhostVoiceKm = halfMark;
          if (getWalkPrefs().voiceCue) {
            speakVN(gl.ahead ? `Bạn đang dẫn trước bóng ma ${Math.abs(gl.deltaM)} mét!` : `Bạn đang chậm hơn bóng ma ${Math.abs(gl.deltaM)} mét, cố lên!`);
          }
        }
      } else {
        glBar.style.display = 'none';
      }
    }
    if (liveMap && gl?.ghostLngLat) {
      if (!liveGhostMarker) {
        liveGhostMarker = new maplibregl.Marker({ element: createGhostMarkerEl() }).setLngLat(gl.ghostLngLat).addTo(liveMap);
      } else {
        liveGhostMarker.setLngLat(gl.ghostLngLat);
      }
    } else if (!gl && liveGhostMarker) {
      liveGhostMarker.remove();
      liveGhostMarker = null;
    }

    const badge = document.getElementById('walk-gps-badge');
    if (badge) badge.className = 'gps-badge ' + (s.accuracy <= 18 ? 'strong' : s.accuracy <= 65 ? 'good' : '');

    if (liveMap && s.currentPos) {
      const lngLat = [s.currentPos.lng, s.currentPos.lat];
      targetLngLat = lngLat;
      if (!liveMarker) {
        dispLngLat = [...lngLat];
        liveMarkerEl = createUserPuckEl();
        liveMarker = new maplibregl.Marker({ element: liveMarkerEl }).setLngLat(dispLngLat).addTo(liveMap);
        if (followUser) liveMap.flyTo({ center: dispLngLat, zoom: Math.max(liveMap.getZoom(), 16.4), duration: 450 });
        if (!s.currentPos.cached) hasRealLock = true;
      } else if (!hasRealLock && !s.currentPos.cached) {
        hasRealLock = true;
        dispLngLat = [...lngLat];
        liveMarker.setLngLat(dispLngLat);
        if (followUser) liveMap.flyTo({ center: dispLngLat, zoom: Math.max(liveMap.getZoom(), 16.4), duration: 450 });
      }
    }
    latestRouteRef = s.route || [];
    latestTrackingActive = s.status !== 'idle';
    if (liveMap && liveMap.isStyleLoaded() && s.route) {
      const renderPts = latestTrackingActive && dispLngLat && s.route.length >= 1 ? [...s.route, [dispLngLat[1], dispLngLat[0]]] : s.route;
      ensureRouteLayers(liveMap, renderPts);
      if (latestTrackingActive && s.route.length >= 1) {
        if (!liveStartMarker) {
          liveStartMarker = new maplibregl.Marker({ element: createPinEl('#34d399', 'Bắt đầu') })
            .setLngLat(toLngLat(s.route[0]))
            .addTo(liveMap);
        }
      } else if (liveStartMarker) {
        liveStartMarker.remove();
        liveStartMarker = null;
      }
    }
  });
}

function bindWalkActionButtons(ctx) {
  document.getElementById('wk-start')?.addEventListener('click', async () => {
    hapticMedium();
    const latest = ctx.getMyLatestBody();
    followUser = true;
    await walkEngine.start(latest?.weight || 65, latest?.height || 168);
    ctx.toast('Đã bắt đầu ghi GPS liên tục!');
  });

  document.getElementById('wk-pause')?.addEventListener('click', () => {
    hapticLight();
    if (walkEngine.status === 'running') walkEngine.pause();
    else walkEngine.resume();
  });

  document.getElementById('wk-finish')?.addEventListener('click', async () => {
    hapticMedium();
    const snap = walkEngine.getSnapshot();
    if (snap.elapsedSec < 5 && snap.distanceKm < 0.01) {
      if (confirm('Buổi tập còn quá ngắn. Bạn muốn huỷ bỏ?')) {
        showExpandedStats = false;
        await walkEngine.discard();
        ctx.render(true);
      }
      return;
    }
    if (!confirm(`Kết thúc và lưu buổi ${snap.activity} (${formatKm(snap.distanceKm)} km · ${formatDuration(snap.elapsedSec)})?`)) return;
    try {
      cadenceAudio.stop();
      showExpandedStats = false;
      const payload = await walkEngine.finish();
      const saved = await store.addWalk(payload);
      const prMsg = detectWalkPrBreak(saved, store.data.walks, store.data.me);
      if (prMsg) {
        launchNeonConfetti();
        ctx.toast(prMsg);
      } else {
        if ((saved?.distance || 0) >= 1) launchNeonConfetti(1800);
        ctx.toast('Đã lưu buổi đi bộ vào lịch & Google Drive!');
      }
      ctx.render(true);
      if (saved) openWalkSummary(saved, ctx);
    } catch (e) {
      alert('Không lưu được buổi đi bộ: ' + (e.message || e));
    }
  });
}

export function unmountLiveWalkMap() {
  cadenceAudio.stop();
  cancelAnimationFrame(liveAnimRaf);
  liveAnimRaf = 0;
  if (liveUnsub) {
    liveUnsub();
    liveUnsub = null;
  }
  if (liveHeadingUnsub) {
    liveHeadingUnsub();
    liveHeadingUnsub = null;
  }
  // Keep warm preview GPS running while user navigates other tabs inside ShareFit!
  // Preview GPS pauses automatically only when app goes to background without an active workout.
  if (liveMap) {
    liveMap.remove();
    liveMap = null;
    liveMarker = null;
    liveMarkerEl = null;
    liveStartMarker = null;
    if (liveGhostMarker) {
      liveGhostMarker.remove();
      liveGhostMarker = null;
    }
    dispLngLat = null;
    targetLngLat = null;
  }
}

/* ===== WORKOUT SUMMARY MODAL (+ 1km Splits + Elevation Sparkline + Live Route Playback + GPX Export + Reactions) ===== */
let activeSummaryEl = null;
let activeSummaryMap = null;
let playbackRaf = 0;

export function closeWalkSummary() {
  cancelAnimationFrame(playbackRaf);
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

function renderSplitsHtml(splits) {
  const clean = (splits || [])
    .map((s, idx) => ({ km: s?.km ?? idx + 1, sec: Number(s?.sec ?? s?.pace ?? s?.duration ?? 0) }))
    .filter((s) => Number.isFinite(s.sec) && s.sec > 0);
  if (!clean.length) return '';
  const minSec = Math.min(...clean.map((s) => s.sec));
  const maxSec = Math.max(...clean.map((s) => s.sec), minSec + 1);
  return `<div class="sf-card" style="margin-top:16px">
    <div class="ws-sec-title" style="margin:0 0 10px">PHÂN TÍCH TỪNG KM (SPLITS)</div>
    ${clean
      .map((s) => {
        const pct = Math.max(25, Math.min(100, Math.round((s.sec / maxSec) * 100)));
        const fastest = s.sec === minSec && clean.length > 1;
        return `<div class="split-row">
          <span class="split-km">Km ${s.km}</span>
          <div class="split-bar-wrap"><div class="split-bar ${fastest ? 'fast' : ''}" style="width:${pct}%"></div></div>
          <b class="split-val">${formatPace(s.sec)}</b>
        </div>`;
      })
      .join('')}
  </div>`;
}

function renderElevProfileHtml(profile) {
  const alts = (profile || [])
    .map((p) => Number(Array.isArray(p) ? p[1] : p?.alt ?? p?.elev))
    .filter((v) => Number.isFinite(v));
  if (alts.length < 3) return '';
  const W = 320,
    H = 90;
  const lo = Math.min(...alts),
    hi = Math.max(...alts, lo + 5);
  const pts = alts.map((alt, i) => {
    const x = (i / (alts.length - 1)) * W;
    const y = H - 10 - ((alt - lo) / (hi - lo)) * (H - 22);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `0,${H} ${pts.join(' ')} ${W},${H}`;
  return `<div class="sf-card" style="margin-top:12px">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:8px">
      <div class="ws-sec-title" style="margin:0">BIỂU ĐỒ ĐỘ CAO (m)</div>
      <span class="t-muted t-xs">${Math.round(lo)}m – ${Math.round(hi)}m</span>
    </div>
    <svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">
      <defs><linearGradient id="elg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#38bdf8" stop-opacity="0.38"/><stop offset="1" stop-color="#38bdf8" stop-opacity="0"/></linearGradient></defs>
      <polygon points="${area}" fill="url(#elg)"/>
      <polyline points="${pts.join(' ')}" fill="none" stroke="#38bdf8" stroke-width="2.4" stroke-linejoin="round"/>
    </svg>
  </div>`;
}

function downloadWalkGpx(walk, route) {
  if (!route.length) return;
  const startMs = walk.started || Date.now();
  const dtPerPt = route.length > 1 ? ((walk.duration || 60) * 1000) / (route.length - 1) : 0;
  const trkpts = route
    .map((p, i) => `      <trkpt lat="${p[0]}" lon="${p[1]}"><time>${new Date(startMs + i * dtPerPt).toISOString()}</time></trkpt>`)
    .join('\n');
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="ShareFit" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${formatKm(walk.distance, 2)}km ${walk.activity || 'Walk'}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>`;
  const blob = new Blob([gpx], { type: 'application/gpx+xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `sharefit-${walk.date || 'walk'}-${walk.id}.gpx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function openWalkSummary(walk, ctx) {
  closeWalkSummary();
  const route = parseRoute(walk.route);
  const splits = parseJsonArr(walk.splits);
  const elevProfile = parseJsonArr(walk.elev_profile);
  const owner = ctx.getUser(walk.user_id);
  const isMe = walk.user_id === store.data.me;
  const ov = document.createElement('div');
  ov.className = 'ws-ov';
  activeSummaryEl = ov;
  document.body.style.overflow = 'hidden';

  const drawSocial = () => {
    const d = store.data;
    const rxs = (d.reactions || []).filter((r) => r.target_type === 'walk' && r.target_id === walk.id);
    const myRx = rxs.find((r) => r.user_id === d.me)?.emoji || '';
    const cmts = (d.walk_comments || []).filter((c) => c.walk_id === walk.id);
    const wrap = ov.querySelector('#ws-social');
    if (!wrap) return;
    wrap.innerHTML = `
      <div class="rx-bar">
        ${['❤️', '🔥', '💪', '👏']
          .map((em) => {
            const cnt = rxs.filter((r) => r.emoji === em).length;
            return `<button class="rx-btn ${myRx === em ? 'on' : ''}" data-wrx="${em}">${em}${cnt ? ` <span>${cnt}</span>` : ''}</button>`;
          })
          .join('')}
        <span class="t-muted t-xs" style="margin-left:auto">💬 ${cmts.length}</span>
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
    wrap.querySelectorAll('[data-wrx]').forEach((b) =>
      b.addEventListener('click', async () => {
        hapticLight();
        await store.toggleReaction('walk', walk.id, b.dataset.wrx);
        drawSocial();
        ctx.render(true);
      })
    );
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
        ${route.length >= 2 ? `<button id="ws-gpx" title="Xuất file GPX" style="font-size:11px;font-weight:800">GPX</button>` : ''}
        <button id="ws-share" title="Lưu ảnh tóm tắt">
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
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

    <div style="position:relative">
      <div class="ws-map" id="ws-map"></div>
      ${
        route.length >= 2
          ? `<div class="ws-map-actions">
               <button class="walk-play-btn fly3d" id="ws-fly3d">🎬 3D Flyover</button>
               <button class="walk-play-btn" id="ws-play">▶ Phát 2D</button>
             </div>`
          : ''
      }
    </div>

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

      <button class="btn-primary btn-full" id="ws-share-big" style="margin-top:14px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:14.5px">
        📸 Tạo ảnh khoe &amp; Chia sẻ thành tích
      </button>
      ${
        route.length >= 2
          ? `<div class="sf-grid-2" style="margin-top:8px;gap:8px">
               <button class="btn-soft" id="ws-fly3d-btn" style="font-size:12.5px;padding:10px 8px">🎬 3D Flyover Video</button>
               <button class="btn-soft" id="ws-ghost-btn" style="font-size:12.5px;padding:10px 8px">👻 Đua Bóng ma buổi này</button>
             </div>`
          : ''
      }

      ${renderSplitsHtml(splits)}
      ${renderElevProfileHtml(elevProfile)}
      <div class="ws-social" id="ws-social"></div>
    </div>
  `;

  document.body.appendChild(ov);
  drawSocial();

  ov.querySelector('#ws-back')?.addEventListener('click', () => ctx.backOverlay('ws'));
  ov.querySelector('#ws-gpx')?.addEventListener('click', () => {
    downloadWalkGpx(walk, route);
    ctx.toast('Đã tải xuống file lộ trình .GPX!');
  });
  ov.querySelector('#ws-del')?.addEventListener('click', async () => {
    if (!confirm('Xoá buổi đi bộ này vĩnh viễn?')) return;
    await store.deleteWalk(walk.id);
    ctx.backOverlay('ws');
    ctx.render(true);
    ctx.toast('Đã xoá buổi đi bộ');
  });
  ov.querySelector('#ws-share')?.addEventListener('click', () => exportWalkCardPng(walk, owner, route, ctx));
  ov.querySelector('#ws-share-big')?.addEventListener('click', () => {
    hapticLight();
    exportWalkCardPng(walk, owner, route, ctx);
  });
  const launchFly3D = async () => {
    hapticMedium();
    const { open3DFlyover } = await import('./flyover3d.js');
    open3DFlyover(walk, route, owner, ctx);
  };
  ov.querySelector('#ws-fly3d')?.addEventListener('click', launchFly3D);
  ov.querySelector('#ws-fly3d-btn')?.addEventListener('click', launchFly3D);
  ov.querySelector('#ws-ghost-btn')?.addEventListener('click', () => {
    hapticMedium();
    setGhostFromWalk(walk, owner?.name || 'Kỷ lục');
    ctx.backOverlay('ws');
    if (ctx.openWalkTab) ctx.openWalkTab();
    ctx.toast('👻 Đã chọn Bóng ma! Bấm START WORKOUT để bắt đầu đua!');
  });

  ctx.pushOverlay('ws', closeWalkSummary);

  const mapEl = ov.querySelector('#ws-map');
  if (!mapEl) return;
  const maplibregl = await loadMapLibre();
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
    canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    attributionControl: { compact: true },
  });

  let playMarker = null;
  activeSummaryMap.on('load', () => {
    if (!activeSummaryMap) return;
    if (route.length >= 2) {
      ensureRouteLayers(activeSummaryMap, route);
      new maplibregl.Marker({ element: createPinEl('#34d399', 'Bắt đầu') }).setLngLat(toLngLat(route[0])).addTo(activeSummaryMap);
      new maplibregl.Marker({ element: createPinEl('#fb7185', 'Kết thúc') }).setLngLat(toLngLat(route[route.length - 1])).addTo(activeSummaryMap);
      const bounds = new maplibregl.LngLatBounds();
      route.forEach((p) => bounds.extend(toLngLat(p)));
      activeSummaryMap.fitBounds(bounds, { padding: { top: 44, bottom: 72, left: 48, right: 48 }, maxZoom: 17, duration: 0 });

      ov.querySelector('#ws-play')?.addEventListener('click', () => {
        cancelAnimationFrame(playbackRaf);
        if (!playMarker) {
          playMarker = new maplibregl.Marker({ element: createPinEl('#38bdf8') }).setLngLat(toLngLat(route[0])).addTo(activeSummaryMap);
        }
        const totalMs = Math.min(6000, Math.max(2500, route.length * 45));
        const t0 = performance.now();
        const step = (now) => {
          if (!activeSummaryMap) return;
          const prog = Math.min(1, (now - t0) / totalMs);
          const fIdx = prog * (route.length - 1);
          const i0 = Math.floor(fIdx);
          const i1 = Math.min(route.length - 1, i0 + 1);
          const frac = fIdx - i0;
          const lat = route[i0][0] + (route[i1][0] - route[i0][0]) * frac;
          const lng = route[i0][1] + (route[i1][1] - route[i0][1]) * frac;
          playMarker.setLngLat([lng, lat]);
          if (prog < 1) playbackRaf = requestAnimationFrame(step);
        };
        playbackRaf = requestAnimationFrame(step);
      });
    } else if (route.length === 1) {
      new maplibregl.Marker({ element: createPinEl('#34d399') }).setLngLat(toLngLat(route[0])).addTo(activeSummaryMap);
    }
    activeSummaryMap.resize();
  });
}

function exportWalkCardPng(walk, owner, route, ctx) {
  const W = 1080,
    H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  const F = '"Be Vietnam Pro",system-ui,sans-serif';

  // Background gradient
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070b13');
  bg.addColorStop(0.55, '#0d1b33');
  bg.addColorStop(1, '#080c14');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Rounded map frame (captures real MapLibre map canvas if available, with crisp vector fallback)
  const mx = 48,
    my = 52,
    mw = W - 96,
    mh = 540,
    mr = 36;
  const drawRoundRect = (x, y, w, h, r) => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  };

  g.save();
  drawRoundRect(mx, my, mw, mh, mr);
  g.clip();
  g.fillStyle = '#121a28';
  g.fillRect(mx, my, mw, mh);

  let drewRealMap = false;
  try {
    const mapCanvas = activeSummaryMap?.getCanvas?.();
    if (mapCanvas && mapCanvas.width > 0 && mapCanvas.height > 0) {
      // Sample WebGL canvas to verify it actually has rendered opaque map pixels
      const probe = document.createElement('canvas');
      probe.width = 4;
      probe.height = 4;
      const pg = probe.getContext('2d');
      pg.drawImage(mapCanvas, 0, 0, 4, 4);
      const px = pg.getImageData(0, 0, 4, 4).data;
      let hasPixels = false;
      for (let i = 3; i < px.length; i += 4) {
        if (px[i] > 10) {
          hasPixels = true;
          break;
        }
      }
      if (hasPixels) {
        const sc = Math.max(mw / mapCanvas.width, mh / mapCanvas.height);
        const dw = mapCanvas.width * sc,
          dh = mapCanvas.height * sc;
        const ox = mx + (mw - dw) / 2;
        const oy = my + (mh - dh) / 2;
        g.drawImage(mapCanvas, ox, oy, dw, dh);
        drewRealMap = true;
        // Overlay crisp Start (green) & Finish (coral) dots projected from MapLibre coordinates!
        if (route.length >= 2 && activeSummaryMap?.project) {
          const rect = mapCanvas.getBoundingClientRect();
          const sx = dw / Math.max(1, rect.width);
          const sy = dh / Math.max(1, rect.height);
          const drawPin = (latLng, color, lbl) => {
            const pt = activeSummaryMap.project(toLngLat(latLng));
            const pxX = ox + pt.x * sx;
            const pxY = oy + pt.y * sy;
            g.fillStyle = color;
            g.strokeStyle = '#ffffff';
            g.lineWidth = 4;
            g.beginPath();
            g.arc(pxX, pxY, 13, 0, Math.PI * 2);
            g.fill();
            g.stroke();
            g.font = '800 22px ' + F;
            g.fillStyle = '#ffffff';
            g.fillText(lbl, pxX + 20, pxY + 8);
          };
          drawPin(route[0], '#34d399', 'Bắt đầu');
          drawPin(route[route.length - 1], '#fb7185', 'Kết thúc');
        }
      }
    }
  } catch (e) {}

  if (!drewRealMap && route.length >= 2) {
    // Sleek dark tactical grid fallback
    g.strokeStyle = 'rgba(56,189,248,0.08)';
    g.lineWidth = 2;
    for (let gx = mx + 60; gx < mx + mw; gx += 60) {
      g.beginPath();
      g.moveTo(gx, my);
      g.lineTo(gx, my + mh);
      g.stroke();
    }
    for (let gy = my + 60; gy < my + mh; gy += 60) {
      g.beginPath();
      g.moveTo(mx, gy);
      g.lineTo(mx + mw, gy);
      g.stroke();
    }
    const lats = route.map((p) => p[0]),
      lngs = route.map((p) => p[1]);
    const minLa = Math.min(...lats),
      maxLa = Math.max(...lats),
      minLn = Math.min(...lngs),
      maxLn = Math.max(...lngs);
    const span = Math.max(maxLa - minLa, maxLn - minLn, 0.00025);
    const cx = W / 2,
      cy = my + mh / 2,
      scale = 400 / span;
    const midLa = (minLa + maxLa) / 2,
      midLn = (minLn + maxLn) / 2;
    const pts = route.map(([la, ln]) => [cx + (ln - midLn) * scale, cy - (la - midLa) * scale]);
    g.strokeStyle = 'rgba(56,189,248,0.32)';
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
    g.fillStyle = '#34d399';
    g.strokeStyle = '#ffffff';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(pts[0][0], pts[0][1], 14, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = '#fb7185';
    g.beginPath();
    g.arc(pts[pts.length - 1][0], pts[pts.length - 1][1], 14, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  g.restore();

  g.strokeStyle = 'rgba(56,189,248,0.4)';
  g.lineWidth = 3;
  drawRoundRect(mx, my, mw, mh, mr);
  g.stroke();

  g.fillStyle = '#ffffff';
  g.font = '900 50px ' + F;
  g.fillText(`${formatKm(walk.distance, 2)}km ${walk.activity || 'Walk'}`, 60, 678);
  g.fillStyle = '#94a3b8';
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
      y = 852 + row * 148;
    g.fillStyle = '#ffffff';
    g.font = '900 66px ' + F;
    g.fillText(val, x, y);
    g.fillStyle = '#8b9bb4';
    g.font = '600 26px ' + F;
    g.fillText(lbl, x, y + 38);
  });

  g.fillStyle = '#38bdf8';
  g.font = '800 26px ' + F;
  g.fillText('SHAREFIT · GPS WORKOUT', 60, H - 46);

  const filename = `sharefit-walk-${walk.date || 'summary'}.png`;
  cv.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const o = document.createElement('div');
    o.className = 'ov';
    o.style.zIndex = '135';
    o.innerHTML = `<div class="cb" style="max-width:390px">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
        <b style="font-size:16.5px">📸 Ảnh khoe thành tích</b>
        <button id="wc-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
      </div>
      <img src="${url}" style="width:100%;border-radius:18px;border:1px solid var(--line-strong);display:block;margin-bottom:12px">
      <div class="sf-grid-2" style="gap:8px">
        <button class="btn-soft" id="wc-dl">💾 Lưu ảnh PNG</button>
        <button class="btn-primary" id="wc-sh">📤 Chia sẻ ngay</button>
      </div>
    </div>`;
    const close = () => {
      o.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    };
    ctx?.pushOverlay?.('wcard', close);
    document.body.appendChild(o);
    o.querySelector('#wc-x').onclick = () => (ctx?.backOverlay ? ctx.backOverlay('wcard') : close());
    o.onclick = (e) => {
      if (e.target === o) ctx?.backOverlay ? ctx.backOverlay('wcard') : close();
    };
    const triggerDownload = () => {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      ctx?.toast?.('Đã lưu ảnh thành tích PNG về máy! 📸');
    };
    o.querySelector('#wc-dl').onclick = triggerDownload;
    o.querySelector('#wc-sh').onclick = async () => {
      try {
        const file = new File([blob], filename, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ title: `ShareFit · ${formatKm(walk.distance, 2)}km ${walk.activity || 'Walk'}`, files: [file] });
          return;
        }
      } catch (e) {}
      triggerDownload();
    };
  }, 'image/png');
}
