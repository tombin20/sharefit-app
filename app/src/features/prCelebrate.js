// ShareFit v2.11.0 — Neon Confetti Burst + All-Time Personal Records Trophy Case + Shareable PR Poster PNG!

import { formatKm, formatPace } from '../services/walkEngine.js';
import { hapticSuccess, hapticLight } from '../services/haptics.js';
import { shareCanvasImage } from './socialShare.js';

export function launchNeonConfetti(durationMs = 2400) {
  try {
    const cv = document.createElement('canvas');
    cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:260;';
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = window.innerWidth * dpr;
    cv.height = window.innerHeight * dpr;
    document.body.appendChild(cv);
    const g = cv.getContext('2d');
    g.scale(dpr, dpr);

    const W = window.innerWidth,
      H = window.innerHeight;
    const colors = ['#38bdf8', '#34d399', '#fbbf24', '#a78bfa', '#fb7185', '#ffffff'];
    const parts = Array.from({ length: 78 }, () => ({
      x: W * (0.2 + Math.random() * 0.6),
      y: H * (0.18 + Math.random() * 0.22),
      vx: (Math.random() - 0.5) * 11,
      vy: -6 - Math.random() * 9,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.26,
      w: 5 + Math.random() * 6,
      h: 3 + Math.random() * 5,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));

    const t0 = performance.now();
    const tick = (now) => {
      const elapsed = now - t0;
      if (elapsed > durationMs) {
        cv.remove();
        return;
      }
      g.clearRect(0, 0, W, H);
      const alpha = elapsed > durationMs * 0.68 ? Math.max(0, 1 - (elapsed - durationMs * 0.68) / (durationMs * 0.32)) : 1;
      g.globalAlpha = alpha;
      for (const p of parts) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.28;
        p.vx *= 0.99;
        p.rot += p.vr;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.fillStyle = p.color;
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        g.restore();
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    hapticSuccess();
  } catch (e) {}
}

export function detectWalkPrBreak(newWalk, existingWalks, uid) {
  const prev = (existingWalks || []).filter((w) => w.user_id === uid && String(w.id) !== String(newWalk?.id));
  if (!prev.length || !newWalk) return null;
  const maxDist = prev.reduce((m, w) => Math.max(m, Number(w.distance || 0)), 0);
  const maxSteps = prev.reduce((m, w) => Math.max(m, Number(w.steps || 0)), 0);
  if (Number(newWalk.distance || 0) > maxDist && Number(newWalk.distance || 0) >= 0.1) {
    return `🏆 KỶ LỤC MỚI! Buổi đi bộ xa nhất: ${formatKm(newWalk.distance, 2)} km!`;
  }
  if (Number(newWalk.steps || 0) > maxSteps && Number(newWalk.steps || 0) >= 500) {
    return `👟 KỶ LỤC MỚI! ${Number(newWalk.steps).toLocaleString('vi-VN')} bước trong 1 buổi!`;
  }
  return null;
}

export function computePersonalTrophies(data, uid, stats) {
  const myWalks = (data.walks || []).filter((w) => w.user_id === uid);
  const myPosts = (data.posts || []).filter((p) => p.user_id === uid);

  const longestWalk = [...myWalks].sort((a, b) => Number(b.distance || 0) - Number(a.distance || 0))[0] || null;
  const fastestWalk = [...myWalks]
    .filter((w) => Number(w.distance || 0) >= 0.5 && Number(w.avg_pace || 0) > 180)
    .sort((a, b) => Number(a.avg_pace) - Number(b.avg_pace))[0] || null;
  const mostStepsWalk = [...myWalks].sort((a, b) => Number(b.steps || 0) - Number(a.steps || 0))[0] || null;

  let maxLift = { kg: 0, name: '' };
  for (const p of myPosts) {
    try {
      const exs = typeof p.workout_json === 'string' ? JSON.parse(p.workout_json) : p.workout_json;
      if (Array.isArray(exs)) {
        for (const ex of exs) {
          if (Number(ex.kg || 0) > maxLift.kg) {
            maxLift = { kg: Number(ex.kg), name: ex.name || 'Gym' };
          }
          if (Array.isArray(ex.sets)) {
            for (const s of ex.sets) {
              if (Number(s.w || 0) > maxLift.kg) maxLift = { kg: Number(s.w), name: ex.name || 'Gym' };
            }
          }
        }
      }
    } catch (e) {}
  }

  return {
    longestWalk,
    fastestWalk,
    mostStepsWalk,
    bestStreak: stats.best || 0,
    totalDays: stats.days || 0,
    totalKm: stats.walkKm || 0,
    maxLift,
  };
}

export function renderTrophyCaseHtml(data, uid, stats, esc) {
  const tr = computePersonalTrophies(data, uid, stats);
  return `<div class="sf-card trophy-card">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
      <div>
        <div class="ai-pill" style="margin-bottom:4px">🏆 HALL OF FAME</div>
        <b style="font-size:15px">Phòng Kỷ Lục Cá Nhân</b>
      </div>
      <button class="btn-soft" id="btn-share-pr-poster" style="padding:7px 11px;font-size:11.5px">📸 Khoe PR</button>
    </div>
    <div class="trophy-grid">
      <div class="trophy-item ${tr.longestWalk ? 'clickable' : ''}" ${tr.longestWalk ? `data-open-walk="${tr.longestWalk.id}"` : ''}>
        <span class="tr-ic">🏃</span>
        <b>${tr.longestWalk ? formatKm(tr.longestWalk.distance, 2) + ' km' : '—'}</b>
        <small>Xa nhất 1 buổi</small>
      </div>
      <div class="trophy-item ${tr.fastestWalk ? 'clickable' : ''}" ${tr.fastestWalk ? `data-open-walk="${tr.fastestWalk.id}"` : ''}>
        <span class="tr-ic">⚡</span>
        <b>${tr.fastestWalk ? formatPace(tr.fastestWalk.avg_pace) : '—'}</b>
        <small>Pace nhanh nhất</small>
      </div>
      <div class="trophy-item ${tr.mostStepsWalk ? 'clickable' : ''}" ${tr.mostStepsWalk ? `data-open-walk="${tr.mostStepsWalk.id}"` : ''}>
        <span class="tr-ic">👟</span>
        <b>${tr.mostStepsWalk ? Number(tr.mostStepsWalk.steps || 0).toLocaleString('vi-VN') : '—'}</b>
        <small>Bước nhiều nhất</small>
      </div>
      <div class="trophy-item">
        <span class="tr-ic">🔥</span>
        <b>${tr.bestStreak} ngày</b>
        <small>Chuỗi kỷ lục</small>
      </div>
    </div>
    ${
      tr.maxLift.kg > 0
        ? `<div class="trophy-pr-bar">🏋️ Tạ nặng nhất: <b>${tr.maxLift.kg} kg</b> (${esc(tr.maxLift.name)})</div>`
        : ''
    }
  </div>`;
}

export function sharePrTrophyPoster(user, data, uid, stats, ctx) {
  hapticLight();
  const tr = computePersonalTrophies(data, uid, stats);
  const W = 1080,
    H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  const F = '"Be Vietnam Pro",system-ui,sans-serif';

  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070b14');
  bg.addColorStop(0.5, '#102140');
  bg.addColorStop(1, '#080c14');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  const rr = (x, y, w, h, r) => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  };

  g.textAlign = 'center';
  g.fillStyle = '#fbbf24';
  g.font = '900 28px ' + F;
  g.fillText('SHAREFIT · HALL OF FAME', W / 2, 108);

  g.fillStyle = '#ffffff';
  g.font = '900 60px ' + F;
  g.fillText((user?.name || 'ShareFit Athlete').slice(0, 22), W / 2, 188);

  g.fillStyle = '#94a3b8';
  g.font = '700 26px ' + F;
  g.fillText(`Tổng ${tr.totalDays} ngày tập · ${formatKm(tr.totalKm, 1)} km GPS tích luỹ`, W / 2, 240);

  const cards = [
    { ic: '🏃', lbl: 'XA NHẤT 1 BUỔI', val: tr.longestWalk ? formatKm(tr.longestWalk.distance, 2) + ' km' : '—', c: '#38bdf8' },
    { ic: '⚡', lbl: 'PACE NHANH NHẤT', val: tr.fastestWalk ? formatPace(tr.fastestWalk.avg_pace) + '/km' : '—', c: '#34d399' },
    { ic: '👟', lbl: 'BƯỚC NHIỀU NHẤT', val: tr.mostStepsWalk ? Number(tr.mostStepsWalk.steps || 0).toLocaleString('vi-VN') : '—', c: '#a78bfa' },
    { ic: '🔥', lbl: 'CHUỖI KỶ LỤC', val: tr.bestStreak + ' ngày', c: '#fbbf24' },
  ];

  cards.forEach((c, idx) => {
    const col = idx % 2,
      row = Math.floor(idx / 2);
    const x = 68 + col * 484;
    const y = 310 + row * 340;
    rr(x, y, 456, 304, 32);
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.fill();
    g.strokeStyle = c.c + '66';
    g.lineWidth = 3;
    g.stroke();

    g.font = '68px ' + F;
    g.fillText(c.ic, x + 228, y + 106);
    g.fillStyle = c.c;
    g.font = '900 54px ' + F;
    g.fillText(c.val, x + 228, y + 194);
    g.fillStyle = '#94a3b8';
    g.font = '800 22px ' + F;
    g.fillText(c.lbl, x + 228, y + 250);
  });

  if (tr.maxLift.kg > 0) {
    rr(68, 1010, W - 136, 140, 28);
    g.fillStyle = 'rgba(251,191,36,0.12)';
    g.fill();
    g.strokeStyle = 'rgba(251,191,36,0.5)';
    g.lineWidth = 2.5;
    g.stroke();
    g.fillStyle = '#fbbf24';
    g.font = '900 40px ' + F;
    g.fillText(`🏋️ Kỷ lục Gym: ${tr.maxLift.kg} kg (${tr.maxLift.name.slice(0, 22)})`, W / 2, 1094);
  }

  g.fillStyle = '#64748b';
  g.font = '800 24px ' + F;
  g.fillText('ShareFit · Kỷ luật tạo nên sức mạnh!', W / 2, 1272);

  shareCanvasImage(cv, 'sharefit-hall-of-fame.png', 'Bảng Kỷ Lục ShareFit', `🏆 Bảng kỷ lục cá nhân của ${user?.name || 'mình'} trên ShareFit!`, ctx.toast);
}
