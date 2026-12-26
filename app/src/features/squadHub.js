// ShareFit v2.10.0 — Social Squad Hub ("Nhịp sống Nhóm" + Unified Live Feed + "Hối bạn tập" Nudger + "Bảng Vàng Nhóm Tuần Này" Poster PNG!)

import { formatDuration, formatKm } from '../services/walkEngine.js';
import { store, parseImgs } from '../services/sync.js';
import { hapticLight, hapticMedium, hapticSuccess } from '../services/haptics.js';
import { shareCanvasImage, shareTextNative, openGroupInviteModal } from './socialShare.js';
import { openWalkSummary, setGhostFromWalk } from './walkView.js';
import { openDuelModal } from './powerDuel.js';

const DAY_MS = 86400000;

function weekStartVN(todayStr) {
  const ms = Date.parse((todayStr || new Date().toISOString().slice(0, 10)) + 'T00:00:00Z');
  const d = new Date(ms);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(ms - dow * DAY_MS).toISOString().slice(0, 10);
}

function parseWorkout(p) {
  try {
    const w = typeof p.workout_json === 'string' ? JSON.parse(p.workout_json) : p.workout_json;
    return Array.isArray(w) ? w : [];
  } catch (e) {
    return [];
  }
}

export function computeSquadPulse(data, statsFn) {
  const today = data.today || new Date().toISOString().slice(0, 10);
  const wkStart = weekStartVN(today);
  const activeGroup = (data.groups || []).find((g) => g.id === data.activeGroupId) || null;
  const members = (data.users || []).map((u) => {
    const st = statsFn(u.id);
    const todayPosts = (data.posts || []).filter((p) => p.user_id === u.id && p.date === today);
    const todayWalks = (data.walks || []).filter((w) => w.user_id === u.id && w.date === today);
    const wkPosts = (data.posts || []).filter((p) => p.user_id === u.id && p.date >= wkStart);
    const wkWalks = (data.walks || []).filter((w) => w.user_id === u.id && w.date >= wkStart);
    const wkKm = wkWalks.reduce((s, w) => s + Number(w.distance || 0), 0);
    const wkSteps = wkWalks.reduce((s, w) => s + Number(w.steps || 0), 0);
    const wkCal = wkWalks.reduce((s, w) => s + Number(w.calories || 0), 0);
    const wkDays = new Set([...wkPosts.map((p) => p.date), ...wkWalks.map((w) => w.date)]).size;
    let wkGymSets = 0;
    for (const p of wkPosts) {
      for (const ex of parseWorkout(p)) wkGymSets += Array.isArray(ex.sets) ? ex.sets.length : Number(ex.sets || 3);
    }
    const wkScore = Math.round(wkDays * 25 + wkKm * 10 + wkGymSets * 2 + st.cur * 4);
    return {
      u,
      st,
      doneToday: todayPosts.length > 0 || todayWalks.length > 0,
      todayCount: todayPosts.length + todayWalks.length,
      wkPostsCount: wkPosts.length,
      wkWalksCount: wkWalks.length,
      wkKm,
      wkSteps,
      wkCal,
      wkDays,
      wkGymSets,
      wkScore,
    };
  });

  members.sort((a, b) => (b.doneToday - a.doneToday) || (b.wkScore - a.wkScore) || (b.st.cur - a.st.cur));

  const teamKm = members.reduce((s, m) => s + m.wkKm, 0);
  const teamSessions = members.reduce((s, m) => s + m.wkPostsCount + m.wkWalksCount, 0);
  const teamSteps = members.reduce((s, m) => s + m.wkSteps, 0);
  const teamCal = members.reduce((s, m) => s + m.wkCal, 0);
  const doneTodayCount = members.filter((m) => m.doneToday).length;

  const byScore = [...members].sort((a, b) => b.wkScore - a.wkScore);
  const byKm = [...members].sort((a, b) => b.wkKm - a.wkKm);
  const byGym = [...members].sort((a, b) => (b.wkGymSets + b.wkPostsCount * 4) - (a.wkGymSets + a.wkPostsCount * 4));
  const byStreak = [...members].sort((a, b) => b.st.cur - a.st.cur || b.st.best - a.st.best);

  return {
    activeGroup,
    today,
    wkStart,
    members,
    doneTodayCount,
    teamKm,
    teamSessions,
    teamSteps,
    teamCal,
    mvp: byScore[0] || null,
    awards: {
      roadKing: byKm[0]?.wkKm > 0 ? byKm[0] : null,
      gymBeast: (byGym[0]?.wkPostsCount || 0) > 0 ? byGym[0] : null,
      streakKing: (byStreak[0]?.st.cur || 0) > 0 ? byStreak[0] : null,
    },
  };
}

// Compact Squad Pulse Strip on Home Tab whenever user is in a Group (or inviting friends!)
export function renderSquadPulseCardHtml(data, ctx, statsFn) {
  const pulse = computeSquadPulse(data, statsFn);
  if (!pulse.activeGroup && (data.users || []).length <= 1) {
    return `<div class="squad-cta-card" id="open-squad-setup">
      <div style="display:flex;align-items:center;gap:11px">
        <div class="sf-ico sky" style="width:42px;height:42px;font-size:20px">👥</div>
        <div style="flex:1;min-width:0">
          <b style="font-size:13.5px;display:block">Tập cùng bạn bè vui gấp đôi!</b>
          <span class="t-muted" style="font-size:11.5px">Tạo nhóm QR · Bảng tin chung · Đấu Bóng Ma · So kèo 1v1</span>
        </div>
        <span style="color:var(--blue);font-weight:900;font-size:12px;white-space:nowrap">Mở ›</span>
      </div>
    </div>`;
  }

  const grpName = pulse.activeGroup?.name || 'Nhóm ShareFit';
  return `<div class="squad-card">
    <div class="squad-head">
      <div style="min-width:0">
        <div class="squad-pill">👥 ${ctx.esc(grpName)} · ${pulse.doneTodayCount}/${pulse.members.length} đã tập hôm nay</div>
        <div class="squad-sub">Tuần này cả nhóm: <b>${formatKm(pulse.teamKm, 1)} km</b> · <b>${pulse.teamSessions} buổi</b>${pulse.mvp ? ` · 👑 ${ctx.esc(pulse.mvp.u.name)}` : ''}</div>
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0">
        ${pulse.activeGroup ? `<button class="btn-soft" id="sq-invite-btn" style="padding:7px 9px;font-size:12px;border-radius:11px" title="Thẻ mời QR">🎟️</button>` : ''}
        <button class="btn-primary" id="sq-open-hub" style="padding:7px 11px;font-size:11.5px;border-radius:11px">Bảng tin</button>
      </div>
    </div>

    <div class="squad-avatars">
      ${pulse.members
        .map((m) => {
          const isMe = m.u.id === data.me;
          return `<button class="sq-mem ${m.doneToday ? 'done' : 'idle'}" data-sq-mem="${ctx.esc(m.u.id)}">
            <div class="sq-av-wrap">
              ${ctx.avatarHtml(m.u, 42)}
              <span class="sq-dot">${m.doneToday ? '✓' : '⏳'}</span>
            </div>
            <span class="sq-nm">${ctx.esc(isMe ? 'Bạn' : m.u.name)}</span>
            <small>${m.doneToday ? 'Đã tập 🔥' : isMe ? 'Chưa tập' : '👋 Hối!'}</small>
          </button>`;
        })
        .join('')}
    </div>
  </div>`;
}

// Send playful Vietnamese nudge to a friend who hasn't worked out today!
export function nudgeFriend(member, groupName, ctx) {
  const name = member.u.name || 'bạn ơi';
  const streakNote = member.st.cur > 0 ? `Chuỗi ${member.st.cur} ngày đang cháy rực mà sắp đứt kìa! ` : '';
  const msg = `👋 Ê ${name}! ${streakNote}Hôm nay cả nhóm "${groupName || 'ShareFit'}" đang chờ bạn check-in đấy — xỏ giày đi bộ 2km hoặc tập 1 bài ngay đi! 🔥💪\n(Nhắc nhẹ từ ShareFit)`;
  shareTextNative(`Hối ${name} tập luyện!`, msg, ctx.toast);
}

// Generate 1080x1350 "BẢNG VÀNG NHÓM TUẦN NÀY" Neon Poster PNG!
export function buildSquadRecapCanvas(pulse) {
  const W = 1080,
    H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  const F = '"Be Vietnam Pro",system-ui,sans-serif';

  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070b14');
  bg.addColorStop(0.45, '#0f2142');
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
  g.fillStyle = '#38bdf8';
  g.font = '900 28px ' + F;
  g.fillText('SHAREFIT · BẢNG VÀNG NHÓM TUẦN NÀY', W / 2, 92);

  g.fillStyle = '#ffffff';
  g.font = '900 58px ' + F;
  g.fillText((pulse.activeGroup?.name || 'Biệt Đội ShareFit').slice(0, 24), W / 2, 174);

  g.fillStyle = '#94a3b8';
  g.font = '700 24px ' + F;
  const d1 = pulse.wkStart.split('-').reverse().join('/');
  const d2 = pulse.today.split('-').reverse().join('/');
  g.fillText(`Từ ${d1} đến ${d2} · ${pulse.members.length} thành viên`, W / 2, 222);

  // Team KPI Row
  const kpis = [
    { l: 'TỔNG KM NHÓM', v: formatKm(pulse.teamKm, 1) + ' km', c: '#38bdf8' },
    { l: 'TỔNG BUỔI TẬP', v: String(pulse.teamSessions), c: '#34d399' },
    { l: 'TỔNG BƯỚC CHÂN', v: pulse.teamSteps >= 1000 ? (pulse.teamSteps / 1000).toFixed(1) + 'k' : String(pulse.teamSteps), c: '#a78bfa' },
  ];
  kpis.forEach((k, i) => {
    const x = 64 + i * 324;
    rr(x, 266, 304, 152, 26);
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.fill();
    g.strokeStyle = 'rgba(56,189,248,0.28)';
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = k.c;
    g.font = '900 48px ' + F;
    g.fillText(k.v, x + 152, 344);
    g.fillStyle = '#94a3b8';
    g.font = '800 20px ' + F;
    g.fillText(k.l, x + 152, 388);
  });

  // Top 3 Leaderboard Podium
  g.textAlign = 'left';
  g.fillStyle = '#e2e8f0';
  g.font = '900 28px ' + F;
  g.fillText('🏆 XẾP HẠNG NĂNG NỔ TUẦN NÀY', 68, 488);

  const top = [...pulse.members].sort((a, b) => b.wkScore - a.wkScore).slice(0, 4);
  const medals = ['🥇', '🥈', '🥉', '4.'];
  top.forEach((m, idx) => {
    const y = 516 + idx * 108;
    rr(64, y, W - 128, 92, 22);
    g.fillStyle = idx === 0 ? 'rgba(56,189,248,0.16)' : 'rgba(255,255,255,0.045)';
    g.fill();
    g.strokeStyle = idx === 0 ? '#38bdf8' : 'rgba(148,163,184,0.18)';
    g.lineWidth = idx === 0 ? 2.5 : 1.5;
    g.stroke();

    g.textAlign = 'left';
    g.fillStyle = '#ffffff';
    g.font = '900 34px ' + F;
    g.fillText(`${medals[idx]}  ${(m.u.name || 'Thành viên').slice(0, 18)}`, 96, y + 58);

    g.textAlign = 'right';
    g.fillStyle = idx === 0 ? '#38bdf8' : '#cbd5e1';
    g.font = '800 27px ' + F;
    g.fillText(`${m.wkDays} ngày · ${formatKm(m.wkKm, 1)} km · 🔥${m.st.cur}`, W - 96, y + 56);
  });

  // Special Fun Awards
  g.textAlign = 'left';
  g.fillStyle = '#fbbf24';
  g.font = '900 28px ' + F;
  g.fillText('✨ DANH HIỆU ĐẶC BIỆT TUẦN NÀY', 68, 994);

  const awardCards = [
    { ic: '🏃', title: 'Vua Đường Phố', who: pulse.awards.roadKing?.u.name || 'Chưa có', val: pulse.awards.roadKing ? formatKm(pulse.awards.roadKing.wkKm, 1) + ' km' : '0 km' },
    { ic: '🏋️', title: 'Quái Vật Gym', who: pulse.awards.gymBeast?.u.name || 'Chưa có', val: pulse.awards.gymBeast ? pulse.awards.gymBeast.wkPostsCount + ' buổi' : '0 buổi' },
    { ic: '🔥', title: 'Chiến Thần Chuỗi', who: pulse.awards.streakKing?.u.name || 'Chưa có', val: pulse.awards.streakKing ? pulse.awards.streakKing.st.cur + ' ngày' : '0 ngày' },
  ];
  awardCards.forEach((a, i) => {
    const x = 64 + i * 324;
    rr(x, 1022, 304, 210, 26);
    g.fillStyle = 'rgba(15,23,42,0.85)';
    g.fill();
    g.strokeStyle = 'rgba(251,191,36,0.38)';
    g.lineWidth = 2;
    g.stroke();
    g.textAlign = 'center';
    g.font = '48px ' + F;
    g.fillText(a.ic, x + 152, 1088);
    g.fillStyle = '#fbbf24';
    g.font = '900 23px ' + F;
    g.fillText(a.title, x + 152, 1134);
    g.fillStyle = '#ffffff';
    g.font = '900 28px ' + F;
    g.fillText(a.who.slice(0, 14), x + 152, 1178);
    g.fillStyle = '#94a3b8';
    g.font = '800 22px ' + F;
    g.fillText(a.val, x + 152, 1212);
  });

  g.textAlign = 'center';
  g.fillStyle = '#64748b';
  g.font = '800 22px ' + F;
  g.fillText('ShareFit · Cùng bạn bè duy trì kỷ luật mỗi ngày!', W / 2, 1296);

  return cv;
}

// Open Full-Screen Unified Squad Hub Modal (Live Chronological Feed + Team Awards + Instant Reactions/Clone/Race!)
export function openSquadHubModal(data, ctx, statsFn) {
  const pulse = computeSquadPulse(data, statsFn);
  const grpName = pulse.activeGroup?.name || 'Nhóm ShareFit';

  const ov = document.createElement('div');
  ov.className = 'ws-ov';
  document.body.style.overflow = 'hidden';

  const renderFeedBody = () => {
    const d = store.data;
    const p2 = computeSquadPulse(d, statsFn);
    // Merge all posts & GPS walks chronologically (newest first, up to 30 items)
    const items = [
      ...(d.posts || []).map((p) => ({ kind: 'post', ts: p.created || Date.parse(p.date), date: p.date, item: p })),
      ...(d.walks || []).map((w) => ({ kind: 'walk', ts: w.started || w.created || Date.parse(w.date), date: w.date, item: w })),
    ]
      .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : b.ts - a.ts))
      .slice(0, 30);

    const wrap = ov.querySelector('#sq-hub-body');
    if (!wrap) return;
    wrap.innerHTML = `
      <div class="squad-banner-hero">
        <div class="sf-row" style="justify-content:space-between;align-items:flex-start">
          <div>
            <div class="ai-pill" style="margin-bottom:5px">🏆 TỔNG KẾT TUẦN NHÓM</div>
            <b style="font-size:19px">${ctx.esc(grpName)}</b>
          </div>
          <button class="btn-primary" id="sq-share-recap" style="padding:8px 12px;font-size:12px">📸 Khoe Bảng Vàng</button>
        </div>
        <div class="fly3d-stats" style="margin-top:12px">
          <div><b>${formatKm(p2.teamKm, 1)}</b><small>km nhóm</small></div>
          <div><b>${p2.teamSessions}</b><small>Buổi tập</small></div>
          <div><b>${p2.doneTodayCount}/${p2.members.length}</b><small>Hôm nay</small></div>
          <div><b>${p2.awards.streakKing?.st.cur || 0}🔥</b><small>Top chuỗi</small></div>
        </div>
        <div class="squad-awards-row">
          <span>🏃 Vua Đường Phố: <b>${ctx.esc(p2.awards.roadKing?.u.name || '—')}</b></span>
          <span>🏋️ Quái Vật Gym: <b>${ctx.esc(p2.awards.gymBeast?.u.name || '—')}</b></span>
        </div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;margin:14px 0 8px">
        <b style="font-size:14.5px">📣 Hoạt động mới nhất của nhóm</b>
        <span class="t-muted t-xs">${items.length} hoạt động</span>
      </div>

      ${
        items.length
          ? items
              .map((entry) => {
                if (entry.kind === 'walk') {
                  const w = entry.item;
                  const u = ctx.getUser(w.user_id);
                  const rxs = (d.reactions || []).filter((r) => r.target_type === 'walk' && r.target_id === w.id);
                  const myRx = rxs.find((r) => r.user_id === d.me)?.emoji || '';
                  return `<div class="sf-card sq-feed-card">
                    <div class="sf-row" style="justify-content:space-between;margin-bottom:8px">
                      <div class="sf-row" style="gap:8px">
                        ${ctx.avatarHtml(u, 34)}
                        <div>
                          <b style="font-size:13.5px">${ctx.esc(u.name)}</b>
                          <div class="t-muted" style="font-size:11px">🗺️ ${ctx.esc(w.activity || 'Walk')} GPS · ${w.date.split('-').reverse().join('/')}</div>
                        </div>
                      </div>
                      <button class="btn-soft" data-sq-open-walk="${w.id}" style="padding:6px 10px;font-size:11.5px">Xem map</button>
                    </div>
                    <div class="sq-walk-stats">
                      <div><b>${formatKm(w.distance, 2)} km</b><small>Quãng đường</small></div>
                      <div><b>${formatDuration(w.duration)}</b><small>Thời gian</small></div>
                      <div><b>${w.steps || 0}</b><small>Bước chân</small></div>
                      <div><b>${w.calories || 0}</b><small>Calo</small></div>
                    </div>
                    <div class="rx-bar" style="margin-top:8px">
                      ${['❤️', '🔥', '💪', '👏']
                        .map((em) => {
                          const cnt = rxs.filter((r) => r.emoji === em).length;
                          return `<button class="rx-btn ${myRx === em ? 'on' : ''}" data-sq-rx="walk:${w.id}:${em}">${em}${cnt ? ` <span>${cnt}</span>` : ''}</button>`;
                        })
                        .join('')}
                      <button class="btn-soft" data-sq-race="${w.id}" style="margin-left:auto;padding:5px 9px;font-size:11px;border-color:rgba(167,139,250,0.45);color:#ddd6fe">👻 Đua Bóng ma</button>
                    </div>
                  </div>`;
                }
                // Post entry
                const p = entry.item;
                const u = ctx.getUser(p.user_id);
                const imgs = parseImgs(p);
                const exs = parseWorkout(p);
                const rxs = (d.reactions || []).filter((r) => r.target_type === 'post' && r.target_id === p.id);
                const myRx = rxs.find((r) => r.user_id === d.me)?.emoji || '';
                const isMine = p.user_id === d.me;
                return `<div class="sf-card sq-feed-card">
                  <div class="sf-row" style="justify-content:space-between;margin-bottom:8px">
                    <div class="sf-row" style="gap:8px">
                      ${ctx.avatarHtml(u, 34)}
                      <div>
                        <b style="font-size:13.5px">${ctx.esc(u.name)}</b>
                        <div class="t-muted" style="font-size:11px">${p.date.split('-').reverse().join('/')}${p.weight ? ' · ' + p.weight + 'kg' : ''}</div>
                      </div>
                    </div>
                    ${!isMine ? `<button class="btn-soft" data-sq-duel="${ctx.esc(u.id)}" style="padding:5px 9px;font-size:11px">⚔️ So kèo</button>` : ''}
                  </div>
                  ${p.title ? `<div style="font-weight:800;font-size:14px;margin-bottom:4px">${ctx.esc(p.title)}</div>` : ''}
                  ${p.note ? `<div class="t-muted" style="font-size:12.5px;margin-bottom:6px">${ctx.esc(p.note)}</div>` : ''}
                  ${imgs[0] ? `<img src="${ctx.esc(imgs[0])}" referrerpolicy="no-referrer" style="width:100%;max-height:240px;object-fit:cover;border-radius:14px;display:block;margin-bottom:8px">` : ''}
                  ${
                    exs.length
                      ? `<div class="sq-gym-box">
                           <div style="font-size:11.5px;font-weight:800;color:#bae6fd;margin-bottom:4px">🏋️ ${exs.length} bài tập Gym (${exs.map((e) => e.name).slice(0, 3).join(', ')}${exs.length > 3 ? '...' : ''})</div>
                           ${
                             !isMine
                               ? `<button class="btn-soft btn-full" data-sq-clone-gym="${p.id}" style="padding:6px 8px;font-size:11.5px;margin-top:4px">📋 Lưu giáo án này vào Lịch Gym của tôi</button>`
                               : ''
                           }
                         </div>`
                      : ''
                  }
                  <div class="rx-bar" style="margin-top:8px">
                    ${['❤️', '🔥', '💪', '👏']
                      .map((em) => {
                        const cnt = rxs.filter((r) => r.emoji === em).length;
                        return `<button class="rx-btn ${myRx === em ? 'on' : ''}" data-sq-rx="post:${p.id}:${em}">${em}${cnt ? ` <span>${cnt}</span>` : ''}</button>`;
                      })
                      .join('')}
                  </div>
                </div>`;
              })
              .join('')
          : '<div class="sf-card t-muted t-sm" style="text-align:center;padding:24px">Nhóm chưa có hoạt động nào. Hãy là người mở hàng hôm nay nhé!</div>'
      }
    `;

    wrap.querySelector('#sq-share-recap')?.addEventListener('click', () => {
      hapticMedium();
      const cv = buildSquadRecapCanvas(p2);
      shareCanvasImage(cv, `sharefit-bang-vang-nhom.png`, `Bảng vàng tuần nhóm ${grpName}`, `🏆 Bảng vàng tập luyện tuần này của nhóm ${grpName} trên ShareFit!`, ctx.toast);
    });
    wrap.querySelectorAll('[data-sq-rx]').forEach((b) =>
      b.addEventListener('click', async () => {
        hapticLight();
        const [tt, tid, em] = b.dataset.sqRx.split(':');
        await store.toggleReaction(tt, +tid, em);
        renderFeedBody();
        ctx.render(true);
      })
    );
    wrap.querySelectorAll('[data-sq-open-walk]').forEach((b) =>
      b.addEventListener('click', () => {
        const w = (store.data.walks || []).find((x) => String(x.id) === String(b.dataset.sqOpenWalk));
        if (w) openWalkSummary(w, ctx);
      })
    );
    wrap.querySelectorAll('[data-sq-race]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticMedium();
        const w = (store.data.walks || []).find((x) => String(x.id) === String(b.dataset.sqRace));
        if (!w) return;
        setGhostFromWalk(w, ctx.getUser(w.user_id).name);
        ctx.backOverlay('sqhub');
        if (ctx.openWalkTab) ctx.openWalkTab();
        ctx.toast('👻 Đã chọn Bóng Ma của ' + ctx.getUser(w.user_id).name + '! Bấm START WORKOUT để đua!');
      })
    );
    wrap.querySelectorAll('[data-sq-duel]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        openDuelModal(store.data, b.dataset.sqDuel, ctx, statsFn);
      })
    );
    wrap.querySelectorAll('[data-sq-clone-gym]').forEach((b) =>
      b.addEventListener('click', async () => {
        hapticMedium();
        const p = (store.data.posts || []).find((x) => String(x.id) === String(b.dataset.sqCloneGym));
        if (!p) return;
        const exs = parseWorkout(p);
        if (!exs.length) return;
        const ownerNm = ctx.getUser(p.user_id).name || 'Bạn bè';
        const rName = (p.title ? p.title.slice(0, 32) : 'Giáo án') + ' (' + ownerNm + ')';
        try {
          await store.saveRoutine(rName, exs);
          hapticSuccess();
          ctx.toast('📋 Đã lưu giáo án "' + rName + '" vào Lịch Gym của bạn!');
        } catch (err) {
          ctx.toast('Lỗi lưu giáo án: ' + (err.message || err));
        }
      })
    );
  };

  ov.innerHTML = `
    <div class="ws-head">
      <button id="sq-back" title="Đóng">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
      </button>
      <b style="font-size:15px">👥 Bảng tin Nhóm · ${ctx.esc(grpName)}</b>
      ${pulse.activeGroup ? `<button id="sq-hdr-inv" title="Thẻ mời QR" style="font-size:16px">🎟️</button>` : `<div style="width:36px"></div>`}
    </div>
    <div class="ws-body" id="sq-hub-body" style="padding-bottom:32px"></div>
  `;

  const close = () => {
    ov.remove();
    document.body.style.overflow = '';
  };
  ctx.pushOverlay('sqhub', close);
  document.body.appendChild(ov);
  ov.querySelector('#sq-back').onclick = () => ctx.backOverlay('sqhub');
  ov.querySelector('#sq-hdr-inv')?.addEventListener('click', () => {
    hapticLight();
    openGroupInviteModal(pulse.activeGroup, { memberCount: pulse.members.length, totalKm: pulse.teamKm }, ctx);
  });
  renderFeedBody();
}
