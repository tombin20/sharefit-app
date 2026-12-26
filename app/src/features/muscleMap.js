// Muscle Recovery Map (72h fatigue analysis + Neon SVG Body Diagram + Today's Recommendation)

const MUSCLE_GROUPS = [
  { id: 'chest', name: 'Ngực', kw: ['ngực', 'bench', 'fly', 'hít đất', 'push-up', 'pushup', 'dip', 'chest'] },
  { id: 'back', name: 'Lưng', kw: ['lưng', 'xô', 'pulldown', 'row', 'xà đơn', 'pull-up', 'pullup', 'deadlift', 'back'] },
  { id: 'shoulders', name: 'Vai', kw: ['vai', 'shoulder', 'lateral', 'face pull', 'press', 'overhead'] },
  { id: 'arms', name: 'Tay', kw: ['tay', 'bicep', 'tricep', 'curl', 'hammer', 'pushdown', 'arm'] },
  { id: 'legs', name: 'Chân', kw: ['chân', 'squat', 'đùi', 'leg', 'deadlift', 'lunge', 'mông', 'calf', 'run', 'hike'] },
  { id: 'core', name: 'Bụng', kw: ['bụng', 'plank', 'crunch', 'core', 'abs', 'nâng chân'] },
];

export function computeMuscleRecovery(data, uid) {
  const now = data.now || Date.now();
  const lastHit = {};

  for (const p of data.posts || []) {
    if (p.user_id !== uid || !p.workout_json) continue;
    let list = [];
    try {
      list = typeof p.workout_json === 'string' ? JSON.parse(p.workout_json) : p.workout_json;
    } catch (e) {}
    if (!Array.isArray(list)) continue;
    const ts = p.created || Date.parse(p.date + 'T12:00:00Z');
    for (const ex of list) {
      const nm = String(ex?.name || '').toLowerCase();
      for (const mg of MUSCLE_GROUPS) {
        if (mg.kw.some((k) => nm.includes(k))) {
          if (!lastHit[mg.id] || ts > lastHit[mg.id]) lastHit[mg.id] = ts;
        }
      }
    }
  }
  // Long runs / hikes also fatigue legs slightly
  for (const w of data.walks || []) {
    if (w.user_id !== uid) continue;
    if ((w.activity === 'Run' || w.activity === 'Hike' || +w.distance >= 5) && w.started) {
      if (!lastHit.legs || w.started > lastHit.legs) lastHit.legs = w.started;
    }
  }

  return MUSCLE_GROUPS.map((mg) => {
    const ts = lastHit[mg.id];
    if (!ts) return { ...mg, pct: 100, hoursAgo: null, status: 'ready', color: '#34d399', label: 'Sẵn sàng' };
    const hrs = Math.max(0, (now - ts) / 36e5);
    const pct = Math.min(100, Math.round((hrs / 48) * 100));
    const status = pct < 50 ? 'fatigued' : pct < 85 ? 'recovering' : 'ready';
    const color = status === 'fatigued' ? '#fb7185' : status === 'recovering' ? '#fbbf24' : '#34d399';
    const label = status === 'fatigued' ? 'Đang hồi phục' : status === 'recovering' ? 'Gần sẵn sàng' : 'Sẵn sàng';
    return { ...mg, pct, hoursAgo: Math.round(hrs), status, color, label };
  });
}

export function renderMuscleMapCardHtml(data, uid) {
  const list = computeMuscleRecovery(data, uid);
  const byId = Object.fromEntries(list.map((m) => [m.id, m]));
  const readyNames = list.filter((m) => m.status === 'ready').map((m) => m.name);
  const tiredNames = list.filter((m) => m.status === 'fatigued').map((m) => m.name);
  const recText = readyNames.length
    ? `Gợi ý hôm nay: ưu tiên nhóm cơ ${readyNames.slice(0, 3).join(', ')}.`
    : 'Các nhóm cơ chính đang hồi phục — hợp lý cho đi bộ nhẹ hoặc giãn cơ!';

  const col = (id) => byId[id]?.color || '#34d399';

  return `<div class="sf-card">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
      <div>
        <b>🧬 Bản đồ phục hồi nhóm cơ (48h)</b>
        <div class="t-muted t-xs">${tiredNames.length ? `Vừa tập: ${tiredNames.join(', ')}` : 'Tất cả nhóm cơ đã phục hồi hoàn toàn'}</div>
      </div>
    </div>

    <div class="sf-row" style="gap:14px;align-items:center">
      <svg viewBox="0 0 120 190" width="96" height="152" style="flex:none">
        <!-- Head -->
        <circle cx="60" cy="18" r="12" fill="#1e293b" stroke="#334155" stroke-width="1.5"/>
        <!-- Shoulders -->
        <rect x="26" y="34" width="68" height="14" rx="7" fill="${col('shoulders')}" fill-opacity="0.85"/>
        <!-- Chest -->
        <rect x="38" y="47" width="44" height="22" rx="7" fill="${col('chest')}" fill-opacity="0.85"/>
        <!-- Core / Abs -->
        <rect x="42" y="72" width="36" height="32" rx="7" fill="${col('core')}" fill-opacity="0.82"/>
        <!-- Arms -->
        <rect x="18" y="48" width="14" height="48" rx="7" fill="${col('arms')}" fill-opacity="0.85"/>
        <rect x="88" y="48" width="14" height="48" rx="7" fill="${col('arms')}" fill-opacity="0.85"/>
        <!-- Back subtle halo behind torso -->
        <path d="M35 50 L31 74 M85 50 L89 74" stroke="${col('back')}" stroke-width="4" stroke-linecap="round"/>
        <!-- Legs -->
        <rect x="40" y="108" width="17" height="72" rx="8" fill="${col('legs')}" fill-opacity="0.85"/>
        <rect x="63" y="108" width="17" height="72" rx="8" fill="${col('legs')}" fill-opacity="0.85"/>
      </svg>

      <div class="sf-flex" style="display:flex;flex-direction:column;gap:7px">
        ${list
          .map(
            (m) => `<div>
              <div class="sf-row" style="justify-content:space-between;margin-bottom:3px;font-size:11.5px">
                <b style="color:#fff">${m.name}</b>
                <span style="color:${m.color};font-weight:800">${m.pct}% · ${m.label}</span>
              </div>
              <div class="prog-bar" style="margin:0;height:5px"><div style="width:${m.pct}%;background:${m.color}"></div></div>
            </div>`
          )
          .join('')}
      </div>
    </div>

    <div class="t-xs" style="margin-top:10px;padding:8px 11px;border-radius:12px;background:rgba(56,189,248,0.09);color:#bae6fd">
      💡 ${recText}
    </div>
  </div>`;
}
