// ShareFit v2.9.0 — Power Rating (RPG Tier) + Neon Spider Radar Chart + 1v1 Head-to-Head Duel!
// Computes normalized 4-axis athlete profile (Endurance, Strength, Discipline, Balance) + 0..999 Power ELO + Shareable 1v1 Duel PNG!

import { formatKm } from '../services/walkEngine.js';
import { hapticLight, hapticSuccess } from '../services/haptics.js';

const TIERS = [
  { min: 850, name: 'Huyền Thoại', icon: '👑', color: '#fbbf24', bg: 'rgba(251,191,36,0.16)' },
  { min: 700, name: 'Kim Cương', icon: '💠', color: '#38bdf8', bg: 'rgba(56,189,248,0.18)' },
  { min: 550, name: 'Bạch Kim', icon: '💎', color: '#a78bfa', bg: 'rgba(167,139,250,0.18)' },
  { min: 380, name: 'Vàng', icon: '🥇', color: '#f59e0b', bg: 'rgba(245,158,11,0.16)' },
  { min: 200, name: 'Bạc', icon: '🥈', color: '#cbd5e1', bg: 'rgba(203,213,225,0.14)' },
  { min: 0, name: 'Đồng', icon: '🥉', color: '#fb923c', bg: 'rgba(251,146,60,0.14)' },
];

function parseWorkout(p) {
  try {
    const w = typeof p.workout_json === 'string' ? JSON.parse(p.workout_json) : p.workout_json;
    return Array.isArray(w) ? w : [];
  } catch (e) {
    return [];
  }
}

export function computePowerProfile(data, uid, statsFn) {
  const st = statsFn(uid);
  const walks = (data.walks || []).filter((w) => w.user_id === uid);
  const posts = (data.posts || []).filter((p) => p.user_id === uid);
  const logs = (data.logs || []).filter((l) => l.user_id === uid);

  const totalKm = walks.reduce((s, w) => s + Number(w.distance || 0), 0);
  const longestKm = walks.reduce((m, w) => Math.max(m, Number(w.distance || 0)), 0);
  const totalSteps = walks.reduce((s, w) => s + Number(w.steps || 0), 0);

  let totalSets = 0;
  let maxWeight = 0;
  for (const p of posts) {
    const exs = parseWorkout(p);
    for (const e of exs) {
      const sets = Array.isArray(e.sets) ? e.sets : [];
      totalSets += sets.length || Number(e.sets || 0);
      for (const s of sets) {
        if (Number(s.w) > maxWeight) maxWeight = Number(s.w);
      }
    }
  }

  // 4 axes scaled 0..100 with generous smooth logarithmic/sqrt curves so beginners feel progress & pros push 95+
  const endurance = Math.min(100, Math.round(Math.sqrt(totalKm * 18) * 3.8 + longestKm * 3.2 + Math.min(18, walks.length * 2.5)));
  const strength = Math.min(100, Math.round(Math.sqrt(posts.length * 14) * 4.5 + Math.sqrt(totalSets * 8) * 2.6 + Math.min(20, maxWeight * 0.2)));
  const discipline = Math.min(100, Math.round(st.best * 3.4 + st.cur * 2.6 + Math.sqrt(st.days * 16) * 3.2));
  const balance = Math.min(100, Math.round(Math.min(45, logs.length * 7) + Math.min(35, st.days * 2.5) + (walks.length && posts.length ? 20 : 8)));

  const power = Math.min(999, Math.round((endurance * 0.28 + strength * 0.26 + discipline * 0.30 + balance * 0.16) * 9.99));
  const tier = TIERS.find((t) => power >= t.min) || TIERS[TIERS.length - 1];

  return {
    uid,
    power,
    tier,
    axes: [
      { key: 'endurance', label: 'Sức bền', val: endurance },
      { key: 'strength', label: 'Sức mạnh', val: strength },
      { key: 'discipline', label: 'Kỷ luật', val: discipline },
      { key: 'balance', label: 'Cân bằng', val: balance },
    ],
    raw: {
      cur: st.cur,
      best: st.best,
      days: st.days,
      totalKm,
      longestKm,
      totalSteps,
      gymCount: posts.length,
      walkCount: walks.length,
    },
  };
}

// Gorgeous Neon 4-Axis Diamond/Radar Chart (supports single player or 1v1 dual overlay!)
export function renderRadarSvg(profA, profB = null, size = 210) {
  const cx = size / 2,
    cy = size / 2;
  const R = size * 0.34;
  const angles = [-Math.PI / 2, 0, Math.PI / 2, Math.PI]; // Top, Right, Bottom, Left

  const pt = (val, i) => {
    const r = (Math.max(8, val) / 100) * R;
    return [cx + Math.cos(angles[i]) * r, cy + Math.sin(angles[i]) * r];
  };
  const poly = (prof) => prof.axes.map((a, i) => pt(a.val, i).map((n) => n.toFixed(1)).join(',')).join(' ');

  const rings = [25, 50, 75, 100]
    .map((pct) => {
      const pts = angles.map((ang) => `${(cx + Math.cos(ang) * (R * pct) / 100).toFixed(1)},${(cy + Math.sin(ang) * (R * pct) / 100).toFixed(1)}`).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>`;
    })
    .join('');

  const spokes = angles
    .map((ang) => `<line x1="${cx}" y1="${cy}" x2="${(cx + Math.cos(ang) * R).toFixed(1)}" y2="${(cy + Math.sin(ang) * R).toFixed(1)}" stroke="rgba(148,163,184,0.2)" stroke-width="1"/>`)
    .join('');

  const labels = profA.axes
    .map((a, i) => {
      const lx = cx + Math.cos(angles[i]) * (R + 22);
      const ly = cy + Math.sin(angles[i]) * (R + 18) + (i === 0 ? -2 : i === 2 ? 7 : 4);
      const anchor = i === 1 ? 'start' : i === 3 ? 'end' : 'middle';
      return `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" fill="#cbd5e1" font-size="10.5" font-weight="800">${a.label}</text>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" style="display:block;margin:0 auto;overflow:visible">
    ${rings}
    ${spokes}
    ${
      profB
        ? `<polygon points="${poly(profB)}" fill="rgba(251,191,36,0.22)" stroke="#fbbf24" stroke-width="2.2" stroke-linejoin="round"/>`
        : ''
    }
    <polygon points="${poly(profA)}" fill="rgba(56,189,248,0.28)" stroke="#38bdf8" stroke-width="2.6" stroke-linejoin="round"/>
    ${profA.axes
      .map((a, i) => {
        const [x, y] = pt(a.val, i);
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.8" fill="#38bdf8" stroke="#fff" stroke-width="1.5"/>`;
      })
      .join('')}
    ${labels}
  </svg>`;
}

// Render the Power Leaderboard tab ("⚔️ Sức mạnh") inside Rank Tab!
export function renderPowerRankTabHtml(data, ctx, statsFn) {
  const meProf = computePowerProfile(data, data.me, statsFn);
  const all = (data.users || [])
    .map((u) => ({ u, prof: computePowerProfile(data, u.id, statsFn) }))
    .sort((a, b) => b.prof.power - a.prof.power);

  return `
    <div class="pwr-hero">
      <div class="sf-row" style="justify-content:space-between;align-items:flex-start">
        <div>
          <span class="pwr-tier-pill" style="color:${meProf.tier.color};background:${meProf.tier.bg};border:1px solid ${meProf.tier.color}44">${meProf.tier.icon} Hạng ${meProf.tier.name}</span>
          <div style="font-size:30px;font-weight:900;margin-top:6px;line-height:1">${meProf.power} <span style="font-size:13px;color:var(--muted);font-weight:700">/ 999 PWR</span></div>
        </div>
        <div style="text-align:right;font-size:11.5px;color:#94a3b8">
          <div>Sức bền: <b style="color:#38bdf8">${meProf.axes[0].val}</b></div>
          <div>Sức mạnh: <b style="color:#38bdf8">${meProf.axes[1].val}</b></div>
          <div>Kỷ luật: <b style="color:#38bdf8">${meProf.axes[2].val}</b></div>
          <div>Cân bằng: <b style="color:#38bdf8">${meProf.axes[3].val}</b></div>
        </div>
      </div>
      <div style="margin:6px 0 2px">${renderRadarSvg(meProf, null, 204)}</div>
      <div class="t-muted t-xs" style="text-align:center">Chạm vào bất kỳ thành viên nào bên dưới để mở <b>⚔️ So kèo 1v1</b>!</div>
    </div>

    ${all
      .map((e, i) => {
        const isMe = e.u.id === data.me;
        return `<div class="rk-card clickable${i === 0 ? ' top' : ''}" data-duel-uid="${ctx.esc(e.u.id)}">
          <div class="rk-num">${['🥇', '🥈', '🥉'][i] || i + 1}</div>
          ${ctx.avatarHtml(e.u, 40)}
          <div class="rk-mid">
            <b>${ctx.esc(e.u.name)}${isMe ? ' (Bạn)' : ''}</b>
            <span class="rk-sub">${e.prof.tier.icon} ${e.prof.tier.name} · ${formatKm(e.prof.raw.totalKm, 1)} km · ${e.prof.raw.days} ngày</span>
          </div>
          <div class="rk-val" style="color:${e.prof.tier.color}">
            ${e.prof.power}
            <small>${isMe ? 'PWR' : '⚔️ So kèo'}</small>
          </div>
        </div>`;
      })
      .join('')}
  `;
}

function exportDuelCardPng(uA, pA, uB, pB, ctx) {
  const W = 1080,
    H = 1280;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  const F = '"Be Vietnam Pro",system-ui,sans-serif';

  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070b14');
  bg.addColorStop(0.5, '#0e1d36');
  bg.addColorStop(1, '#080c14');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  g.fillStyle = '#38bdf8';
  g.font = '900 28px ' + F;
  g.textAlign = 'center';
  g.fillText('SHAREFIT · 1v1 HEAD-TO-HEAD DUEL', W / 2, 74);

  // Names & Power Scores
  g.fillStyle = '#38bdf8';
  g.font = '900 44px ' + F;
  g.textAlign = 'left';
  g.fillText((uA.name || 'Bạn').slice(0, 14), 76, 170);
  g.font = '900 76px ' + F;
  g.fillText(String(pA.power), 76, 255);
  g.fillStyle = '#94a3b8';
  g.font = '700 24px ' + F;
  g.fillText(`${pA.tier.icon} ${pA.tier.name}`, 76, 296);

  g.fillStyle = '#fbbf24';
  g.font = '900 44px ' + F;
  g.textAlign = 'right';
  g.fillText((uB.name || 'Đối thủ').slice(0, 14), W - 76, 170);
  g.font = '900 76px ' + F;
  g.fillText(String(pB.power), W - 76, 255);
  g.fillStyle = '#94a3b8';
  g.font = '700 24px ' + F;
  g.fillText(`${pB.tier.icon} ${pB.tier.name}`, W - 76, 296);

  g.fillStyle = '#f8fafc';
  g.font = '900 54px ' + F;
  g.textAlign = 'center';
  g.fillText('VS', W / 2, 232);

  // Draw Radar in center
  const cx = W / 2,
    cy = 555,
    R = 175;
  const angles = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
  [0.25, 0.5, 0.75, 1].forEach((k) => {
    g.strokeStyle = 'rgba(148,163,184,0.22)';
    g.lineWidth = 2;
    g.beginPath();
    angles.forEach((a, i) => {
      const x = cx + Math.cos(a) * R * k,
        y = cy + Math.sin(a) * R * k;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.closePath();
    g.stroke();
  });

  const drawPoly = (prof, fill, stroke) => {
    g.fillStyle = fill;
    g.strokeStyle = stroke;
    g.lineWidth = 5;
    g.beginPath();
    prof.axes.forEach((ax, i) => {
      const r = (Math.max(10, ax.val) / 100) * R;
      const x = cx + Math.cos(angles[i]) * r,
        y = cy + Math.sin(angles[i]) * r;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.closePath();
    g.fill();
    g.stroke();
  };
  drawPoly(pB, 'rgba(251,191,36,0.22)', '#fbbf24');
  drawPoly(pA, 'rgba(56,189,248,0.28)', '#38bdf8');

  g.fillStyle = '#e2e8f0';
  g.font = '800 26px ' + F;
  pA.axes.forEach((ax, i) => {
    const lx = cx + Math.cos(angles[i]) * (R + 48);
    const ly = cy + Math.sin(angles[i]) * (R + 36) + 8;
    g.textAlign = i === 1 ? 'left' : i === 3 ? 'right' : 'center';
    g.fillText(ax.label, lx, ly);
  });

  // Stat bars
  const rows = [
    ['Chuỗi kỷ lục', pA.raw.best + ' ngày', pB.raw.best + ' ngày', pA.raw.best, pB.raw.best],
    ['Tổng ngày tập', pA.raw.days + ' ngày', pB.raw.days + ' ngày', pA.raw.days, pB.raw.days],
    ['Tổng GPS', formatKm(pA.raw.totalKm, 1) + ' km', formatKm(pB.raw.totalKm, 1) + ' km', pA.raw.totalKm, pB.raw.totalKm],
    ['Số buổi Gym', pA.raw.gymCount + ' buổi', pB.raw.gymCount + ' buổi', pA.raw.gymCount, pB.raw.gymCount],
  ];
  rows.forEach((r, idx) => {
    const y = 840 + idx * 88;
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.fillRect(72, y - 34, W - 144, 66);
    g.font = '900 28px ' + F;
    g.textAlign = 'left';
    g.fillStyle = r[3] >= r[4] ? '#38bdf8' : '#cbd5e1';
    g.fillText(r[1], 96, y + 8);
    g.textAlign = 'center';
    g.fillStyle = '#94a3b8';
    g.font = '700 24px ' + F;
    g.fillText(r[0], W / 2, y + 8);
    g.textAlign = 'right';
    g.font = '900 28px ' + F;
    g.fillStyle = r[4] >= r[3] ? '#fbbf24' : '#cbd5e1';
    g.fillText(r[2], W - 96, y + 8);
  });

  g.fillStyle = '#64748b';
  g.font = '700 22px ' + F;
  g.textAlign = 'center';
  g.fillText('ShareFit · Theo dõi tập luyện & GPS cùng bạn bè', W / 2, H - 36);

  const a = document.createElement('a');
  a.href = cv.toDataURL('image/png');
  a.download = `sharefit-duel-1v1.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  hapticSuccess();
  ctx.toast('⚔️ Đã lưu ảnh So kèo 1v1!');
}

export function openDuelModal(data, targetUid, ctx, statsFn) {
  const meU = ctx.getUser(data.me);
  const othU = ctx.getUser(targetUid);
  const pA = computePowerProfile(data, data.me, statsFn);
  const isSelf = targetUid === data.me;
  const pB = isSelf ? null : computePowerProfile(data, targetUid, statsFn);

  const rows = pB
    ? [
        { l: '⚡ Power Score', a: pA.power, b: pB.power, fa: String(pA.power), fb: String(pB.power) },
        { l: '🔥 Chuỗi kỷ lục', a: pA.raw.best, b: pB.raw.best, fa: pA.raw.best + ' ngày', fb: pB.raw.best + ' ngày' },
        { l: '📅 Tổng ngày tập', a: pA.raw.days, b: pB.raw.days, fa: pA.raw.days + ' ngày', fb: pB.raw.days + ' ngày' },
        { l: '🗺️ Tổng quãng đường', a: pA.raw.totalKm, b: pB.raw.totalKm, fa: formatKm(pA.raw.totalKm, 1) + ' km', fb: formatKm(pB.raw.totalKm, 1) + ' km' },
        { l: '🏆 Buổi đi xa nhất', a: pA.raw.longestKm, b: pB.raw.longestKm, fa: formatKm(pA.raw.longestKm, 2) + ' km', fb: formatKm(pB.raw.longestKm, 2) + ' km' },
        { l: '🏋️ Số bài tập Gym', a: pA.raw.gymCount, b: pB.raw.gymCount, fa: pA.raw.gymCount + ' bài', fb: pB.raw.gymCount + ' bài' },
      ]
    : [];

  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.innerHTML = `<div class="cb ai-modal">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
      <b style="font-size:17px">${isSelf ? '⚡ Hồ sơ Sức mạnh của bạn' : '⚔️ So kèo 1v1 (Head-to-Head)'}</b>
      <button id="dl-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
    </div>

    ${
      pB
        ? `<div class="duel-head">
            <div class="duel-side">
              ${ctx.avatarHtml(meU, 46)}
              <b style="color:#38bdf8">${ctx.esc(meU.name)}</b>
              <span>${pA.tier.icon} ${pA.power} PWR</span>
            </div>
            <div class="duel-vs">VS</div>
            <div class="duel-side">
              ${ctx.avatarHtml(othU, 46)}
              <b style="color:#fbbf24">${ctx.esc(othU.name)}</b>
              <span>${pB.tier.icon} ${pB.power} PWR</span>
            </div>
          </div>`
        : ''
    }

    <div style="margin:6px 0">${renderRadarSvg(pA, pB, 210)}</div>

    ${
      pB
        ? `<div class="duel-rows">
            ${rows
              .map((r) => {
                const winA = r.a > r.b;
                const winB = r.b > r.a;
                return `<div class="duel-row">
                  <b class="${winA ? 'win-a' : ''}">${winA ? '👑 ' : ''}${r.fa}</b>
                  <span>${r.l}</span>
                  <b class="${winB ? 'win-b' : ''}">${r.fb}${winB ? ' 👑' : ''}</b>
                </div>`;
              })
              .join('')}
          </div>
          <button class="btn-primary btn-full" id="dl-png" style="margin-top:12px">📸 Lưu ảnh So kèo 1v1</button>`
        : `<div class="duel-rows">
            ${pA.axes.map((a) => `<div class="duel-row"><b class="win-a">${a.label}</b><span></span><b class="win-a">${a.val} / 100</b></div>`).join('')}
          </div>`
    }
  </div>`;

  ctx.pushOverlay('duel', () => ov.remove());
  document.body.appendChild(ov);
  ov.querySelector('#dl-x').onclick = () => ctx.backOverlay('duel');
  ov.onclick = (e) => {
    if (e.target === ov) ctx.backOverlay('duel');
  };
  ov.querySelector('#dl-png')?.addEventListener('click', () => {
    hapticLight();
    exportDuelCardPng(meU, pA, othU, pB, ctx);
  });
}
