// ShareFit v2.10.0 — Personal & Group GPS Heatmap + Multi-Friend Territory War ("Vua Lãnh Thổ Nhóm")
// Strava Summit-grade glowing multi-route thermal heatmap + Wandrer/StatsHunters 250m Explorer Tiles & Max Square algorithm + Color-Coded Friend Routes!

import { formatKm } from '../services/walkEngine.js';
import { hapticLight } from '../services/haptics.js';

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

const TILE_LAT = 0.00225; // ~250m North-South
const TILE_LNG = 0.0024; // ~250m East-West at Vietnam latitudes
const FRIEND_COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#a78bfa', '#fb7185', '#2dd4bf', '#f97316'];

function parseRoute(r) {
  if (Array.isArray(r)) return r;
  try {
    const a = JSON.parse(r || '[]');
    return Array.isArray(a) ? a : [];
  } catch (e) {
    return [];
  }
}

// Compute unique 250m Explorer Tiles + largest contiguous N×N Max Square via DP + per-member color coding!
export function analyzeTerritory(walks, userColorMap = {}) {
  const tileMap = new Map(); // "gx,gy" -> { visits, lastColor }
  const validRoutes = [];
  let totalKm = 0;

  for (const w of walks || []) {
    const pts = parseRoute(w.route);
    totalKm += Number(w.distance || 0);
    if (pts.length < 2) continue;
    const color = userColorMap[w.user_id] || '#38bdf8';
    validRoutes.push({ walk: w, pts, color });
    const seenInWalk = new Set();
    for (let i = 0; i < pts.length; i++) {
      const [lat, lng] = pts[i];
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const gx = Math.floor(lng / TILE_LNG);
      const gy = Math.floor(lat / TILE_LAT);
      const key = `${gx},${gy}`;
      if (!seenInWalk.has(key)) {
        seenInWalk.add(key);
        const cur = tileMap.get(key) || { visits: 0, color };
        cur.visits += 1;
        cur.color = color;
        tileMap.set(key, cur);
      }
    }
  }

  // Max Square DP over visited (gx, gy) grid
  const coords = [...tileMap.keys()].map((k) => {
    const [gx, gy] = k.split(',').map(Number);
    const info = tileMap.get(k);
    return { gx, gy, key: k, visits: info.visits, color: info.color };
  });
  coords.sort((a, b) => a.gy - b.gy || a.gx - b.gx);
  const dp = new Map();
  let maxSq = 0;
  let maxSqCorner = null;
  for (const c of coords) {
    const left = dp.get(`${c.gx - 1},${c.gy}`) || 0;
    const down = dp.get(`${c.gx},${c.gy - 1}`) || 0;
    const diag = dp.get(`${c.gx - 1},${c.gy - 1}`) || 0;
    const sz = Math.min(left, down, diag) + 1;
    dp.set(c.key, sz);
    if (sz > maxSq) {
      maxSq = sz;
      maxSqCorner = { gx: c.gx, gy: c.gy };
    }
  }

  const inMaxSquare = (gx, gy) => {
    if (!maxSqCorner || maxSq < 2) return false;
    return gx > maxSqCorner.gx - maxSq && gx <= maxSqCorner.gx && gy > maxSqCorner.gy - maxSq && gy <= maxSqCorner.gy;
  };

  const tileFeatures = coords.map((c) => {
    const lng0 = c.gx * TILE_LNG;
    const lat0 = c.gy * TILE_LAT;
    const lng1 = lng0 + TILE_LNG;
    const lat1 = lat0 + TILE_LAT;
    const gold = inMaxSquare(c.gx, c.gy);
    return {
      type: 'Feature',
      properties: { visits: c.visits, gold: gold ? 1 : 0, color: gold ? '#fbbf24' : c.color },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [lng0, lat0],
            [lng1, lat0],
            [lng1, lat1],
            [lng0, lat1],
            [lng0, lat0],
          ],
        ],
      },
    };
  });

  const routeFeatures = validRoutes.map((r) => ({
    type: 'Feature',
    properties: { id: r.walk.id, km: Number(r.walk.distance || 0), color: r.color },
    geometry: {
      type: 'LineString',
      coordinates: r.pts.map((p) => [p[1], p[0]]),
    },
  }));

  return {
    walkCount: validRoutes.length,
    totalKm,
    tileCount: tileMap.size,
    areaKm2: +(tileMap.size * 0.0625).toFixed(2),
    maxSq,
    tileGeoJSON: { type: 'FeatureCollection', features: tileFeatures },
    routeGeoJSON: { type: 'FeatureCollection', features: routeFeatures },
    validRoutes,
  };
}

async function buildHeatmapDarkStyle() {
  const style = await (await fetch('https://tiles.openfreemap.org/styles/dark')).json();
  style.layers = (style.layers || []).filter((l) => {
    const id = (l.id || '').toLowerCase();
    const sl = (l['source-layer'] || '').toLowerCase();
    return !(sl === 'poi' || id.includes('poi') || id.includes('shop') || id.includes('park_label'));
  });
  for (const l of style.layers) {
    const id = l.id || '';
    if (id === 'background') l.paint = { ...(l.paint || {}), 'background-color': '#090e18' };
    else if (id === 'water') l.paint = { ...(l.paint || {}), 'fill-color': '#0b1d38' };
    else if (id === 'building') l.paint = { ...(l.paint || {}), 'fill-color': '#121c2c', 'fill-opacity': 0.55 };
    else if (id === 'highway_minor') l.paint = { ...(l.paint || {}), 'line-color': '#1e2c42' };
    else if (id === 'highway_major_inner' || id === 'highway_major_subtle') l.paint = { ...(l.paint || {}), 'line-color': '#2b3f5e' };
  }
  return style;
}

export async function openHeatmapExplorer(data, ctx) {
  const allWalks = data.walks || [];
  const myWalks = allWalks.filter((w) => w.user_id === data.me);
  const users = data.users || [];
  const hasGroupWalks = allWalks.length > myWalks.length;

  // Assign distinct neon colors to every member (You = Sky Cyan #38bdf8)
  const userColorMap = {};
  userColorMap[data.me] = FRIEND_COLORS[0];
  let ci = 1;
  for (const u of users) {
    if (u.id !== data.me) {
      userColorMap[u.id] = FRIEND_COLORS[ci % FRIEND_COLORS.length];
      ci++;
    }
  }

  // Per-member territory leaderboard for "👑 Vua Lãnh Thổ Nhóm"
  const memberRank = users
    .map((u) => {
      const st = analyzeTerritory(
        allWalks.filter((w) => w.user_id === u.id),
        userColorMap
      );
      return { u, color: userColorMap[u.id] || '#38bdf8', tiles: st.tileCount, km: st.totalKm };
    })
    .filter((m) => m.tiles > 0 || m.u.id === data.me)
    .sort((a, b) => b.tiles - a.tiles || b.km - a.km);

  let scope = 'me'; // 'me' | 'group' | specific uid
  let showTiles = true;
  let curStats = analyzeTerritory(myWalks, userColorMap);

  const ov = document.createElement('div');
  ov.className = 'fly3d-ov';
  ov.innerHTML = `
    <div class="fly3d-top">
      <button class="fly3d-icon-btn" id="hm-close">✕</button>
      <div class="fly3d-title-pill">
        <span>🗺️</span>
        <b>Bản đồ nhiệt &amp; Lãnh thổ</b>
      </div>
      <button class="fly3d-icon-btn" id="hm-fit" title="Phóng toàn bộ">⌖</button>
    </div>

    <div id="hm-map" class="fly3d-map"></div>

    <div class="fly3d-hud">
      <div class="hm-toggles">
        ${
          hasGroupWalks
            ? `<div class="hm-seg">
                 <button class="on" data-hm-scope="me">👤 Của tôi</button>
                 <button data-hm-scope="group">👥 Cả nhóm</button>
               </div>`
            : `<span style="font-size:12px;font-weight:800;color:#38bdf8">🔥 Bản đồ nhiệt cá nhân</span>`
        }
        <button class="hm-tile-btn on" id="hm-toggle-tiles">🟩 Lưới 250m</button>
      </div>

      ${
        hasGroupWalks && memberRank.length > 1
          ? `<div class="hm-legend" id="hm-legend" style="display:none">
               ${memberRank
                 .map(
                   (m, idx) => `<button class="hm-mem-chip" data-hm-uid="${ctx.esc(m.u.id)}">
                     <i style="background:${m.color}"></i>
                     <span>${idx === 0 ? '👑 ' : ''}${ctx.esc(m.u.id === data.me ? 'Bạn' : m.u.name)}</span>
                     <b>${m.tiles} ô</b>
                   </button>`
                 )
                 .join('')}
             </div>`
          : ''
      }

      <div class="fly3d-stats" id="hm-stats">
        <div><b>${curStats.tileCount}</b><small>Ô chinh phục</small></div>
        <div><b>${curStats.areaKm2}</b><small>km² khám phá</small></div>
        <div><b>${curStats.maxSq}×${curStats.maxSq}</b><small>Max Square</small></div>
        <div><b>${formatKm(curStats.totalKm, 1)}</b><small>Tổng km</small></div>
      </div>

      <div class="t-muted" style="font-size:11px;text-align:center;margin-top:8px">
        ${
          curStats.walkCount
            ? 'Cung đường đi nhiều lần sẽ phát sáng rực rỡ hơn · Chế độ Cả nhóm phân màu từng bạn bè!'
            : 'Chưa có lộ trình GPS nào. Hãy đi bộ GPS để bắt đầu mở khoá lãnh thổ quanh bạn!'
        }
      </div>
    </div>
  `;

  document.body.appendChild(ov);

  let map = null;
  const cleanup = () => {
    if (map) {
      map.remove();
      map = null;
    }
    ov.remove();
  };
  ctx.pushOverlay('heatmap', cleanup);
  ov.querySelector('#hm-close').onclick = () => ctx.backOverlay('heatmap');

  const maplibregl = await loadMapLibre();
  let styleObj;
  try {
    styleObj = await buildHeatmapDarkStyle();
  } catch (e) {
    styleObj = 'https://tiles.openfreemap.org/styles/dark';
  }
  if (!ov.isConnected) return;

  const firstPt = curStats.validRoutes[0]?.pts[0] || [21.0355, 105.7645];
  map = new maplibregl.Map({
    container: ov.querySelector('#hm-map'),
    style: styleObj,
    center: [firstPt[1], firstPt[0]],
    zoom: 14.5,
    attributionControl: { compact: true },
  });

  const fitAll = () => {
    if (!map || !curStats.validRoutes.length) return;
    const bounds = new maplibregl.LngLatBounds();
    curStats.validRoutes.forEach((r) => r.pts.forEach((p) => bounds.extend([p[1], p[0]])));
    map.fitBounds(bounds, { padding: { top: 86, bottom: 240, left: 36, right: 36 }, maxZoom: 16.5, duration: 600 });
  };

  const refreshData = (filterUid = null) => {
    const srcWalks = filterUid
      ? allWalks.filter((w) => w.user_id === filterUid)
      : scope === 'group'
        ? allWalks
        : myWalks;
    curStats = analyzeTerritory(srcWalks, userColorMap);
    const leg = ov.querySelector('#hm-legend');
    if (leg) leg.style.display = scope === 'group' ? '' : 'none';
    const stWrap = ov.querySelector('#hm-stats');
    if (stWrap) {
      stWrap.innerHTML = `
        <div><b>${curStats.tileCount}</b><small>Ô chinh phục</small></div>
        <div><b>${curStats.areaKm2}</b><small>km² khám phá</small></div>
        <div><b>${curStats.maxSq}×${curStats.maxSq}</b><small>Max Square</small></div>
        <div><b>${formatKm(curStats.totalKm, 1)}</b><small>Tổng km</small></div>
      `;
    }
    if (!map || !map.isStyleLoaded()) return;
    map.getSource('hm-tiles')?.setData(curStats.tileGeoJSON);
    map.getSource('hm-routes')?.setData(curStats.routeGeoJSON);
    const vis = showTiles ? 'visible' : 'none';
    if (map.getLayer('hm-tile-fill')) map.setLayoutProperty('hm-tile-fill', 'visibility', vis);
    if (map.getLayer('hm-tile-line')) map.setLayoutProperty('hm-tile-line', 'visibility', vis);
    fitAll();
  };

  map.on('load', () => {
    if (!map) return;
    map.resize();
    map.addSource('hm-tiles', { type: 'geojson', data: curStats.tileGeoJSON });
    map.addLayer({
      id: 'hm-tile-fill',
      type: 'fill',
      source: 'hm-tiles',
      paint: {
        'fill-color': ['coalesce', ['get', 'color'], '#34d399'],
        'fill-opacity': ['case', ['==', ['get', 'gold'], 1], 0.24, ['min', 0.26, ['+', 0.09, ['*', ['get', 'visits'], 0.03]]]],
      },
    });
    map.addLayer({
      id: 'hm-tile-line',
      type: 'line',
      source: 'hm-tiles',
      paint: {
        'line-color': ['coalesce', ['get', 'color'], '#34d399'],
        'line-width': ['case', ['==', ['get', 'gold'], 1], 1.7, 0.85],
        'line-opacity': 0.58,
      },
    });

    // Multi-pass glowing thermal route heatmap (colored per friend in group mode!)
    map.addSource('hm-routes', { type: 'geojson', data: curStats.routeGeoJSON });
    map.addLayer({
      id: 'hm-glow-outer',
      type: 'line',
      source: 'hm-routes',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': ['coalesce', ['get', 'color'], '#2563eb'], 'line-width': 14, 'line-opacity': 0.2, 'line-blur': 6 },
    });
    map.addLayer({
      id: 'hm-glow-mid',
      type: 'line',
      source: 'hm-routes',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': ['coalesce', ['get', 'color'], '#38bdf8'], 'line-width': 5.5, 'line-opacity': 0.62 },
    });
    map.addLayer({
      id: 'hm-glow-core',
      type: 'line',
      source: 'hm-routes',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 1.8, 'line-opacity': 0.78 },
    });

    fitAll();
  });

  ov.querySelector('#hm-fit').onclick = () => {
    hapticLight();
    fitAll();
  };

  ov.querySelector('#hm-toggle-tiles').onclick = (e) => {
    hapticLight();
    showTiles = !showTiles;
    e.currentTarget.classList.toggle('on', showTiles);
    if (map && map.isStyleLoaded()) {
      const vis = showTiles ? 'visible' : 'none';
      map.setLayoutProperty('hm-tile-fill', 'visibility', vis);
      map.setLayoutProperty('hm-tile-line', 'visibility', vis);
    }
  };

  let activeFriendFilter = null;
  ov.querySelectorAll('[data-hm-scope]').forEach((btn) =>
    btn.addEventListener('click', () => {
      hapticLight();
      scope = btn.dataset.hmScope;
      activeFriendFilter = null;
      ov.querySelectorAll('[data-hm-scope]').forEach((b) => b.classList.toggle('on', b === btn));
      ov.querySelectorAll('[data-hm-uid]').forEach((b) => b.classList.remove('on'));
      refreshData(null);
    })
  );

  ov.querySelectorAll('[data-hm-uid]').forEach((btn) =>
    btn.addEventListener('click', () => {
      hapticLight();
      const uid = btn.dataset.hmUid;
      activeFriendFilter = activeFriendFilter === uid ? null : uid;
      ov.querySelectorAll('[data-hm-uid]').forEach((b) => b.classList.toggle('on', b.dataset.hmUid === activeFriendFilter));
      refreshData(activeFriendFilter);
    })
  );
}
