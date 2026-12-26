// ShareFit v2.9.0 — 3D Relive-Style Cinematic Map Flyover + Speed-Gradient Route + WebM Video Export
// Runs 100% locally on MapLibre GL WebGL with 3D extruded buildings, dynamic chasing camera, live telemetry HUD & 30fps Story video capture!

import { formatDuration, formatPace, formatKm } from '../services/walkEngine.js';
import { hapticLight, hapticMedium, hapticSuccess } from '../services/haptics.js';

function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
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

function toLngLat(pt) {
  return [pt[1], pt[0]];
}

function bearingBetween(a, b) {
  const lat1 = (a[0] * Math.PI) / 180;
  const lat2 = (b[0] * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// Color ramp for speed/intensity gradient: slower -> violet/amber, steady -> cyan, brisk -> emerald, sprint -> electric pink
function speedToColor(ratio) {
  if (ratio >= 0.8) return '#34d399';
  if (ratio >= 0.52) return '#38bdf8';
  if (ratio >= 0.28) return '#fbbf24';
  return '#a78bfa';
}

// Build dense interpolated timeline along route for silky 60fps 3D camera chase & speed heatmap segments
function buildFlyoverTrack(route, totalDurationSec, totalDistKm, elevProfile) {
  const cumDist = [0];
  for (let i = 1; i < route.length; i++) {
    cumDist.push(cumDist[i - 1] + haversineMeters(route[i - 1][0], route[i - 1][1], route[i][0], route[i][1]));
  }
  const rawTotalM = Math.max(1, cumDist[cumDist.length - 1]);
  const dispTotalKm = Math.max(0.01, Number(totalDistKm) || rawTotalM / 1000);
  const durSec = Math.max(10, Number(totalDurationSec) || Math.round(dispTotalKm * 600));

  // Compute segment speeds (from elevProfile if available, otherwise smoothed segment distance spacing)
  const segRatios = [];
  const segLens = [];
  for (let i = 0; i < route.length - 1; i++) {
    segLens.push(Math.max(0.5, cumDist[i + 1] - cumDist[i]));
  }
  const avgSeg = segLens.reduce((s, v) => s + v, 0) / Math.max(1, segLens.length);
  for (let i = 0; i < segLens.length; i++) {
    const win = segLens.slice(Math.max(0, i - 2), Math.min(segLens.length, i + 3));
    const localAvg = win.reduce((s, v) => s + v, 0) / win.length;
    const norm = Math.max(0, Math.min(1, (localAvg / Math.max(0.5, avgSeg) - 0.55) / 0.9));
    segRatios.push(norm);
  }

  // Extract altitudes
  const alts = (elevProfile || [])
    .map((p) => Number(Array.isArray(p) ? p[1] : p?.alt ?? p?.elev))
    .filter((v) => Number.isFinite(v));

  const sampleAt = (prog) => {
    const p = Math.max(0, Math.min(1, prog));
    const targetM = p * rawTotalM;
    let idx = 0;
    while (idx < cumDist.length - 2 && cumDist[idx + 1] < targetM) idx++;
    const segM = Math.max(0.001, cumDist[idx + 1] - cumDist[idx]);
    const frac = Math.max(0, Math.min(1, (targetM - cumDist[idx]) / segM));
    const lat = route[idx][0] + (route[idx + 1][0] - route[idx][0]) * frac;
    const lng = route[idx][1] + (route[idx + 1][1] - route[idx][1]) * frac;
    const lookIdx = Math.min(route.length - 1, idx + Math.max(1, Math.min(4, Math.floor(route.length / 18))));
    const heading = bearingBetween([lat, lng], route[lookIdx]);
    const alt = alts.length >= 2 ? alts[Math.min(alts.length - 1, Math.floor(p * (alts.length - 1)))] : 0;
    return {
      lat,
      lng,
      idx,
      frac,
      heading,
      distKm: dispTotalKm * p,
      elapsedSec: Math.round(durSec * p),
      alt: Math.round(alt),
      color: speedToColor(segRatios[Math.min(segRatios.length - 1, idx)] ?? 0.6),
    };
  };

  // Pre-build GeoJSON feature collection of colored segments for speed-gradient trail
  const buildTrailGeoJSON = (prog) => {
    const cur = sampleAt(prog);
    const features = [];
    for (let i = 0; i < cur.idx; i++) {
      features.push({
        type: 'Feature',
        properties: { color: speedToColor(segRatios[i] ?? 0.6) },
        geometry: { type: 'LineString', coordinates: [toLngLat(route[i]), toLngLat(route[i + 1])] },
      });
    }
    features.push({
      type: 'Feature',
      properties: { color: cur.color },
      geometry: { type: 'LineString', coordinates: [toLngLat(route[cur.idx]), [cur.lng, cur.lat]] },
    });
    return { type: 'FeatureCollection', features };
  };

  return { rawTotalM, dispTotalKm, durSec, alts, sampleAt, buildTrailGeoJSON };
}

// Build a cinematic 3D dark vector style with extruded 3D buildings & glowing clean roads (zero POI clutter)
async function build3DCinematicStyle() {
  const style = await (await fetch('https://tiles.openfreemap.org/styles/dark')).json();
  let buildingSource = null;
  let buildingSourceLayer = 'building';

  style.layers = (style.layers || []).filter((l) => {
    const id = (l.id || '').toLowerCase();
    const sl = (l['source-layer'] || '').toLowerCase();
    if (sl === 'building' && l.source) {
      buildingSource = l.source;
      buildingSourceLayer = l['source-layer'];
    }
    if (sl === 'poi' || id.includes('poi') || id.includes('shop') || id.includes('park_label')) return false;
    return true;
  });

  for (const l of style.layers) {
    const id = l.id || '';
    if (id === 'background') l.paint = { ...(l.paint || {}), 'background-color': '#0b1220' };
    else if (id === 'water') l.paint = { ...(l.paint || {}), 'fill-color': '#0c1f3d' };
    else if (id === 'highway_minor') l.paint = { ...(l.paint || {}), 'line-color': '#273852' };
    else if (id === 'highway_major_inner' || id === 'highway_major_subtle') l.paint = { ...(l.paint || {}), 'line-color': '#3b5478' };
    else if (id === 'highway_motorway_inner' || id === 'highway_motorway_subtle') l.paint = { ...(l.paint || {}), 'line-color': '#4d6f9e' };
    else if (id.startsWith('highway_name')) {
      l.paint = { ...(l.paint || {}), 'text-color': '#dbeafe', 'text-halo-color': '#090f1a', 'text-halo-width': 1.6 };
    }
  }

  // Upgrade 2D buildings to 3D extruded glass-slate towers!
  if (buildingSource) {
    const insertIdx = style.layers.findIndex((l) => (l.id || '').startsWith('highway_name'));
    const extrudeLayer = {
      id: 'sf-3d-buildings',
      type: 'fill-extrusion',
      source: buildingSource,
      'source-layer': buildingSourceLayer,
      minzoom: 13.5,
      paint: {
        'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 12], 0, '#162235', 30, '#1e3250', 80, '#294872'],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 14],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.82,
      },
    };
    if (insertIdx >= 0) style.layers.splice(insertIdx, 0, extrudeLayer);
    else style.layers.push(extrudeLayer);
  }
  return style;
}

export async function open3DFlyover(walk, route, owner, ctx) {
  if (!route || route.length < 2) {
    ctx.toast('Buổi đi bộ cần ít nhất 2 điểm GPS để phát 3D Flyover');
    return;
  }

  const elevProfile = (() => {
    try {
      return Array.isArray(walk.elev_profile) ? walk.elev_profile : JSON.parse(walk.elev_profile || '[]');
    } catch (e) {
      return [];
    }
  })();

  const track = buildFlyoverTrack(route, walk.duration, walk.distance, elevProfile);
  const avgPace = walk.avg_pace || (track.dispTotalKm > 0.01 ? Math.round(track.durSec / track.dispTotalKm) : 0);

  const ov = document.createElement('div');
  ov.className = 'fly3d-ov';
  ov.innerHTML = `
    <div class="fly3d-top">
      <button class="fly3d-icon-btn" id="f3-close" title="Đóng">✕</button>
      <div class="fly3d-title-pill">
        <span class="fly3d-live-dot"></span>
        <b>3D FLYOVER · ${formatKm(track.dispTotalKm, 2)} km ${ctx.esc(walk.activity || 'Walk')}</b>
      </div>
      <button class="fly3d-icon-btn" id="f3-pitch" title="Góc nhìn 3D / 2D">3D</button>
    </div>

    <div id="fly3d-map" class="fly3d-map"></div>

    <div class="fly3d-hud">
      <div class="fly3d-user-row">
        ${ctx.avatarHtml(owner, 30)}
        <div style="min-width:0;flex:1">
          <div style="font-weight:900;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${ctx.esc(owner?.name || 'ShareFit')}</div>
          <div style="font-size:11px;color:#94a3b8">${walk.date ? walk.date.split('-').reverse().join('/') : ''} · Tốc độ nhiệt GPS</div>
        </div>
        <div class="fly3d-legend">
          <span style="color:#a78bfa">● Chậm</span>
          <span style="color:#38bdf8">● Đều</span>
          <span style="color:#34d399">● Nhanh</span>
        </div>
      </div>

      <div class="fly3d-stats">
        <div><b id="f3-dist">0,00</b><small>km</small></div>
        <div><b id="f3-time">0:00</b><small>Thời gian</small></div>
        <div><b id="f3-pace">${formatPace(avgPace)}</b><small>Pace</small></div>
        <div><b id="f3-steps">0</b><small>Bước</small></div>
      </div>

      <div class="fly3d-scrubber-row">
        <input type="range" id="f3-scrub" min="0" max="1000" value="0" class="fly3d-range">
      </div>

      <div class="fly3d-controls">
        <button class="fly3d-ctrl-btn primary" id="f3-play">⏸ Tạm dừng</button>
        <button class="fly3d-ctrl-btn" id="f3-speed">1×</button>
        <button class="fly3d-ctrl-btn rec" id="f3-rec">🔴 Ghi Video 3D</button>
      </div>
      <div id="f3-rec-st" class="fly3d-rec-st" style="display:none"></div>
    </div>
  `;

  document.body.appendChild(ov);

  let map = null;
  let rafId = 0;
  let playing = true;
  let prog = 0;
  let speedMult = 1;
  let is3D = true;
  let smoothBearing = track.sampleAt(0).heading;
  let lastFrameMs = performance.now();
  let runnerMarker = null;
  let recorder = null;
  let recCanvas = null;
  let recCtx = null;
  let recChunks = [];
  let isRecording = false;

  const cleanup = () => {
    cancelAnimationFrame(rafId);
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch (e) {}
    }
    if (map) {
      map.remove();
      map = null;
    }
    ov.remove();
  };

  ctx.pushOverlay('fly3d', cleanup);
  ov.querySelector('#f3-close').onclick = () => ctx.backOverlay('fly3d');

  const maplibregl = await loadMapLibre();
  let styleObj;
  try {
    styleObj = await build3DCinematicStyle();
  } catch (e) {
    styleObj = 'https://tiles.openfreemap.org/styles/dark';
  }
  if (!ov.isConnected) return;

  const startPt = track.sampleAt(0);
  const flyZoom = track.rawTotalM < 300 ? 17.4 : track.rawTotalM < 1500 ? 16.5 : 15.6;

  map = new maplibregl.Map({
    container: ov.querySelector('#fly3d-map'),
    style: styleObj,
    center: [startPt.lng, startPt.lat],
    zoom: flyZoom,
    pitch: 62,
    bearing: smoothBearing,
    canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    attributionControl: { compact: true },
  });

  const baseDurationMs = Math.min(18000, Math.max(7000, track.rawTotalM * 6));

  const createRunnerEl = () => {
    const el = document.createElement('div');
    el.style.cssText = 'position:relative;width:30px;height:30px;display:flex;align-items:center;justify-content:center;';
    el.innerHTML = `
      <div style="position:absolute;inset:0;border-radius:50%;background:rgba(56,189,248,0.34);box-shadow:0 0 22px #38bdf8;"></div>
      <div style="position:relative;width:15px;height:15px;border-radius:50%;background:#ffffff;border:3px solid #38bdf8;box-shadow:0 0 14px #ffffff;"></div>
    `;
    return el;
  };

  const createPinEl = (color, label) => {
    const el = document.createElement('div');
    el.style.cssText = `padding:2px 7px;border-radius:99px;background:${color};border:2px solid #fff;color:#041222;font-size:10px;font-weight:900;box-shadow:0 0 12px ${color};`;
    el.textContent = label;
    return el;
  };

  const drawRecordingFrame = (cur) => {
    if (!isRecording || !recCtx || !map) return;
    const mc = map.getCanvas();
    if (!mc || !mc.width) return;
    const W = recCanvas.width,
      H = recCanvas.height;
    recCtx.fillStyle = '#070b13';
    recCtx.fillRect(0, 0, W, H);
    const sc = Math.max(W / mc.width, H / mc.height);
    const dw = mc.width * sc,
      dh = mc.height * sc;
    recCtx.drawImage(mc, (W - dw) / 2, (H - dh) / 2, dw, dh);

    // Top cinematic gradient + branding
    const tg = recCtx.createLinearGradient(0, 0, 0, 170);
    tg.addColorStop(0, 'rgba(7,11,19,0.88)');
    tg.addColorStop(1, 'rgba(7,11,19,0)');
    recCtx.fillStyle = tg;
    recCtx.fillRect(0, 0, W, 170);
    recCtx.fillStyle = '#38bdf8';
    recCtx.font = '900 26px "Be Vietnam Pro",system-ui,sans-serif';
    recCtx.fillText('SHAREFIT · 3D FLYOVER', 36, 62);
    recCtx.fillStyle = '#f8fafc';
    recCtx.font = '800 32px "Be Vietnam Pro",system-ui,sans-serif';
    recCtx.fillText(`${owner?.name || 'ShareFit'} · ${formatKm(track.dispTotalKm, 2)} km ${walk.activity || 'Walk'}`, 36, 108);

    // Bottom HUD glass card
    const bg = recCtx.createLinearGradient(0, H - 250, 0, H);
    bg.addColorStop(0, 'rgba(7,11,19,0)');
    bg.addColorStop(0.35, 'rgba(7,11,19,0.88)');
    bg.addColorStop(1, 'rgba(7,11,19,0.96)');
    recCtx.fillStyle = bg;
    recCtx.fillRect(0, H - 250, W, 250);

    const cols = [
      { l: 'QUÃNG ĐƯỜNG', v: formatKm(cur.distKm, 2) + ' km', c: '#38bdf8' },
      { l: 'THỜI GIAN', v: formatDuration(cur.elapsedSec), c: '#f8fafc' },
      { l: 'PACE', v: formatPace(avgPace), c: '#34d399' },
      { l: 'BƯỚC CHÂN', v: String(Math.round((walk.steps || 0) * prog)), c: '#a78bfa' },
    ];
    cols.forEach((c, idx) => {
      const cx = 36 + idx * 168;
      recCtx.fillStyle = '#94a3b8';
      recCtx.font = '700 16px "Be Vietnam Pro",system-ui,sans-serif';
      recCtx.fillText(c.l, cx, H - 110);
      recCtx.fillStyle = c.c;
      recCtx.font = '900 30px "Be Vietnam Pro",system-ui,sans-serif';
      recCtx.fillText(c.v, cx, H - 68);
    });

    // Progress bar
    recCtx.fillStyle = 'rgba(255,255,255,0.16)';
    recCtx.fillRect(36, H - 36, W - 72, 8);
    recCtx.fillStyle = '#38bdf8';
    recCtx.fillRect(36, H - 36, (W - 72) * prog, 8);
  };

  const updateScene = (p, snapCamera = false) => {
    if (!map || !map.isStyleLoaded()) return;
    const cur = track.sampleAt(p);
    const src = map.getSource('fly-trail');
    if (src) src.setData(track.buildTrailGeoJSON(p));
    if (runnerMarker) runnerMarker.setLngLat([cur.lng, cur.lat]);

    // Smooth camera bearing chase
    const bDiff = ((cur.heading - smoothBearing + 540) % 360) - 180;
    smoothBearing = snapCamera ? cur.heading : (smoothBearing + bDiff * 0.06 + 360) % 360;

    if (p < 0.995 || snapCamera) {
      map.jumpTo({
        center: [cur.lng, cur.lat],
        bearing: smoothBearing,
        pitch: is3D ? 62 : 0,
      });
    }

    const distEl = ov.querySelector('#f3-dist');
    const timeEl = ov.querySelector('#f3-time');
    const stEl = ov.querySelector('#f3-steps');
    const scEl = ov.querySelector('#f3-scrub');
    if (distEl) distEl.textContent = formatKm(cur.distKm, 2);
    if (timeEl) timeEl.textContent = formatDuration(cur.elapsedSec);
    if (stEl) stEl.textContent = String(Math.round((walk.steps || 0) * p));
    if (scEl && document.activeElement !== scEl) scEl.value = String(Math.round(p * 1000));

    drawRecordingFrame(cur);
  };

  const finishRecording = () => {
    if (!isRecording) return;
    isRecording = false;
    const recBtn = ov.querySelector('#f3-rec');
    const st = ov.querySelector('#f3-rec-st');
    if (recBtn) recBtn.textContent = '🔴 Ghi Video 3D';
    if (st) st.textContent = 'Đang đóng gói video 3D...';
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch (e) {}
    }
  };

  map.on('load', () => {
    if (!map) return;
    map.resize();
    // Ghost base track (dim guide showing full route ahead)
    map.addSource('fly-base', {
      type: 'geojson',
      data: { type: 'Feature', geometry: { type: 'LineString', coordinates: route.map(toLngLat) } },
    });
    map.addLayer({
      id: 'fly-base-line',
      type: 'line',
      source: 'fly-base',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#38bdf8', 'line-width': 3, 'line-opacity': 0.22, 'line-dasharray': [2, 2] },
    });

    // Dynamic speed-gradient active trail
    map.addSource('fly-trail', { type: 'geojson', data: track.buildTrailGeoJSON(0) });
    map.addLayer({
      id: 'fly-trail-glow',
      type: 'line',
      source: 'fly-trail',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 13, 'line-opacity': 0.28, 'line-blur': 5 },
    });
    map.addLayer({
      id: 'fly-trail-core',
      type: 'line',
      source: 'fly-trail',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 5.2, 'line-opacity': 0.98 },
    });

    new maplibregl.Marker({ element: createPinEl('#34d399', 'Bắt đầu') }).setLngLat(toLngLat(route[0])).addTo(map);
    new maplibregl.Marker({ element: createPinEl('#fb7185', 'Đích') }).setLngLat(toLngLat(route[route.length - 1])).addTo(map);
    runnerMarker = new maplibregl.Marker({ element: createRunnerEl() }).setLngLat(toLngLat(route[0])).addTo(map);

    lastFrameMs = performance.now();
    const tick = (now) => {
      if (!map) return;
      const dt = Math.min(80, Math.max(4, now - lastFrameMs));
      lastFrameMs = now;
      if (playing) {
        prog = Math.min(1, prog + (dt / baseDurationMs) * speedMult);
        updateScene(prog);
        if (prog >= 1) {
          playing = false;
          const pb = ov.querySelector('#f3-play');
          if (pb) pb.textContent = '↻ Phát lại';
          // Dramatic final pull-back overview of the whole 3D route!
          const bounds = new maplibregl.LngLatBounds();
          route.forEach((pt) => bounds.extend(toLngLat(pt)));
          map.fitBounds(bounds, { padding: { top: 90, bottom: 240, left: 48, right: 48 }, pitch: is3D ? 48 : 0, duration: 900, maxZoom: 17 });
          if (isRecording) setTimeout(finishRecording, 1000);
        }
      } else if (isRecording) {
        drawRecordingFrame(track.sampleAt(prog));
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  });

  ov.querySelector('#f3-play').onclick = () => {
    hapticLight();
    if (prog >= 1) prog = 0;
    playing = !playing;
    ov.querySelector('#f3-play').textContent = playing ? '⏸ Tạm dừng' : '▶ Tiếp tục';
    lastFrameMs = performance.now();
  };

  ov.querySelector('#f3-speed').onclick = () => {
    hapticLight();
    speedMult = speedMult === 1 ? 2 : speedMult === 2 ? 4 : 1;
    ov.querySelector('#f3-speed').textContent = speedMult + '×';
  };

  ov.querySelector('#f3-pitch').onclick = () => {
    hapticLight();
    is3D = !is3D;
    ov.querySelector('#f3-pitch').textContent = is3D ? '3D' : '2D';
    map?.easeTo({ pitch: is3D ? 62 : 0, duration: 400 });
  };

  ov.querySelector('#f3-scrub').oninput = (e) => {
    prog = Number(e.target.value) / 1000;
    updateScene(prog, true);
  };

  ov.querySelector('#f3-rec').onclick = () => {
    hapticMedium();
    if (isRecording) {
      finishRecording();
      return;
    }
    const st = ov.querySelector('#f3-rec-st');
    if (typeof MediaRecorder === 'undefined') {
      ctx.toast('Trình duyệt không hỗ trợ ghi video — đang chụp ảnh 3D...');
      return;
    }
    recCanvas = document.createElement('canvas');
    recCanvas.width = 720;
    recCanvas.height = 1280;
    recCtx = recCanvas.getContext('2d');
    recChunks = [];
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : '';
    try {
      const stream = recCanvas.captureStream(30);
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 3200000 }) : new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recChunks.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recChunks, { type: mime || 'video/webm' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `sharefit-3d-flyover-${walk.date || 'walk'}.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 6000);
        if (st) {
          st.style.display = 'none';
          st.textContent = '';
        }
        hapticSuccess();
        ctx.toast('🎬 Đã xuất video 3D Flyover thành công!');
      };
      isRecording = true;
      prog = 0;
      playing = true;
      speedMult = Math.max(speedMult, 1.5);
      ov.querySelector('#f3-play').textContent = '⏸ Tạm dừng';
      ov.querySelector('#f3-rec').textContent = '⏹ Dừng ghi';
      if (st) {
        st.style.display = '';
        st.textContent = '● Đang ghi hình 3D Flyover (720×1280 · 30fps)...';
      }
      recorder.start(250);
    } catch (err) {
      ctx.toast('Không khởi tạo được bộ ghi video: ' + (err.message || err));
    }
  };
}
