// 16 Unlockable ShareFit Athletic Achievements & Badges
import { shareBadgeCardPng } from './shareCards.js';

export function computeBadges(data, uid, statsObj) {
  const posts = (data.posts || []).filter((p) => p.user_id === uid);
  const walks = (data.walks || []).filter((w) => w.user_id === uid);
  const logs = (data.logs || []).filter((l) => l.user_id === uid);
  const likesReceived = (data.likes || []).filter((l) => posts.some((p) => p.id === l.post_id)).length;

  const maxWalkKm = walks.reduce((m, w) => Math.max(m, +w.distance || 0), 0);
  const totalWalkKm = walks.reduce((s, w) => s + (+w.distance || 0), 0);
  const maxElev = walks.reduce((m, w) => Math.max(m, +w.elev_gain || 0), 0);
  const totalSteps = walks.reduce((s, w) => s + (+w.steps || 0), 0);
  const gymPosts = posts.filter((p) => !!p.workout_json).length;
  const latestLog = [...logs].sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const bmi = latestLog && latestLog.height > 0 ? latestLog.weight / (latestLog.height / 100) ** 2 : 0;
  const inGroup = (data.groups || []).length > 0;

  const list = [
    { id: 'first_day', ic: '🌱', name: 'Khởi đầu mới', desc: 'Hoàn thành ngày tập đầu tiên', prog: Math.min(1, statsObj.days), target: 1, unit: 'ngày', color: '#38bdf8' },
    { id: 'week_perf', ic: '⚡', name: 'Tuần hoàn hảo', desc: 'Đạt chuỗi 7 ngày tập liên tiếp', prog: Math.min(7, statsObj.best), target: 7, unit: 'ngày', color: '#fbbf24' },
    { id: 'streak_14', ic: '🔥', name: 'Ngọn lửa bền bỉ', desc: 'Đạt chuỗi 14 ngày không nghỉ', prog: Math.min(14, statsObj.best), target: 14, unit: 'ngày', color: '#fb923c' },
    { id: 'streak_30', ic: '👑', name: 'Bất bại 30 ngày', desc: 'Chuỗi 30 ngày liên tiếp cực đỉnh', prog: Math.min(30, statsObj.best), target: 30, unit: 'ngày', color: '#a78bfa' },
    { id: 'days_50', ic: '💪', name: 'Chiến binh 50', desc: 'Tích luỹ tổng 50 ngày tập luyện', prog: Math.min(50, statsObj.days), target: 50, unit: 'ngày', color: '#34d399' },
    { id: 'walk_1k', ic: '👟', name: 'Bước chân đầu', desc: 'Hoàn thành 1 buổi đi bộ GPS từ 1 km', prog: Math.min(1, +maxWalkKm.toFixed(2)), target: 1, unit: 'km', color: '#22d3ee' },
    { id: 'walk_5k', ic: '🏃', name: 'Chinh phục 5K', desc: 'Đi bộ / chạy 1 buổi đạt 5 km', prog: Math.min(5, +maxWalkKm.toFixed(2)), target: 5, unit: 'km', color: '#38bdf8' },
    { id: 'walk_10k', ic: '🏅', name: 'Chinh phục 10K', desc: 'Đi bộ / chạy 1 buổi đạt 10 km', prog: Math.min(10, +maxWalkKm.toFixed(2)), target: 10, unit: 'km', color: '#60a5fa' },
    { id: 'walk_21k', ic: '🏆', name: 'Half Marathon', desc: 'Chạm mốc 21 km trong 1 buổi tập', prog: Math.min(21, +maxWalkKm.toFixed(2)), target: 21, unit: 'km', color: '#f59e0b' },
    { id: 'total_50k', ic: '🗺️', name: 'Nhà thám hiểm', desc: 'Tổng quãng đường GPS đạt 50 km', prog: Math.min(50, +totalWalkKm.toFixed(1)), target: 50, unit: 'km', color: '#34d399' },
    { id: 'total_100k', ic: '🌍', name: 'Kỷ luật thép', desc: 'Tổng quãng đường GPS đạt 100 km', prog: Math.min(100, +totalWalkKm.toFixed(1)), target: 100, unit: 'km', color: '#38bdf8' },
    { id: 'steps_50k', ic: '👣', name: '50.000 Bước', desc: 'Tích luỹ 50.000 bước đi bộ GPS', prog: Math.min(50000, totalSteps), target: 50000, unit: 'bước', color: '#22d3ee' },
    { id: 'elev_100', ic: '⛰️', name: 'Chinh phục dốc', desc: 'Đạt 100m độ cao (El. Gain) trong 1 buổi', prog: Math.min(100, Math.round(maxElev)), target: 100, unit: 'm', color: '#f472b6' },
    { id: 'gym_5', ic: '🏋️', name: 'Chuyên gia Gym', desc: 'Ghi chi tiết 5 buổi bài tập Gym', prog: Math.min(5, gymPosts), target: 5, unit: 'buổi', color: '#a78bfa' },
    { id: 'bmi_fit', ic: '💙', name: 'Cân đối chuẩn', desc: 'Ghi nhận chỉ số BMI chuẩn (18.5 – 23)', prog: bmi >= 18.5 && bmi <= 23 ? 1 : 0, target: 1, unit: '', color: '#34d399' },
    { id: 'social_grp', ic: '🤝', name: 'Đồng đội ShareFit', desc: 'Tham gia hoặc tạo nhóm cùng bạn bè', prog: inGroup ? 1 : 0, target: 1, unit: '', color: '#38bdf8' },
  ];

  return list.map((b) => ({
    ...b,
    unlocked: b.prog >= b.target,
    pct: Math.min(100, Math.round((b.prog / b.target) * 100)),
  }));
}

export function renderBadgesPageHtml(badges, esc) {
  const unlocked = badges.filter((b) => b.unlocked).length;
  return `
    <div class="sub-hd"><button id="sub-back">‹</button><h2>Thành tích &amp; Huy hiệu</h2></div>
    <div class="hero-card" style="padding:18px">
      <div class="sf-row">
        <div style="font-size:38px">🏆</div>
        <div class="sf-flex">
          <div style="font-size:24px;font-weight:900">${unlocked} / ${badges.length}</div>
          <div style="font-size:12.5px;color:#bae6fd">Huy hiệu đã mở khoá</div>
          <div class="prog-bar" style="margin:8px 0 0;background:rgba(8,12,20,0.55)"><div style="width:${Math.round((unlocked / badges.length) * 100)}%"></div></div>
        </div>
      </div>
    </div>
    <div class="badge-grid">
      ${badges
        .map(
          (b) => `<div class="badge-tile ${b.unlocked ? 'on' : 'locked'}" data-badge-id="${b.id}">
            <div class="badge-ico" style="${b.unlocked ? `border-color:${b.color};box-shadow:0 0 18px ${b.color}33` : ''}">${b.ic}</div>
            <b>${esc(b.name)}</b>
            <small>${b.unlocked ? '✓ Đã đạt' : `${b.prog}/${b.target}${b.unit ? ' ' + b.unit : ''}`}</small>
            <div class="badge-mini-bar"><div style="width:${b.pct}%;background:${b.color}"></div></div>
          </div>`
        )
        .join('')}
    </div>
  `;
}

export function openBadgeDetailModal(badge, ctx) {
  const o = document.createElement('div');
  o.className = 'ov';
  o.innerHTML = `<div class="cb" style="text-align:center">
    <div style="font-size:56px;margin:4px 0 10px;filter:${badge.unlocked ? 'none' : 'grayscale(1) opacity(0.5)'}">${badge.ic}</div>
    <h3 style="margin:0 0 6px;font-size:20px;color:#fff">${ctx.esc(badge.name)}</h3>
    <p class="t-muted t-sm" style="margin:0 0 14px">${ctx.esc(badge.desc)}</p>
    <div class="prog-bar"><div style="width:${badge.pct}%;background:${badge.color}"></div></div>
    <div class="t-xs" style="color:${badge.unlocked ? 'var(--green)' : 'var(--blue)'};font-weight:800;margin-bottom:16px">
      ${badge.unlocked ? '🎉 Đã mở khoá thành công!' : `Tiến độ: ${badge.prog} / ${badge.target} ${badge.unit}`}
    </div>
    <div class="sf-grid-2">
      <button id="bdg-share" class="btn-soft">📤 Chia sẻ thẻ</button>
      <button class="btn-primary" id="bdg-close">Đóng</button>
    </div>
  </div>`;
  const close = () => o.remove();
  ctx.pushOverlay('bdg', close);
  document.body.appendChild(o);
  o.querySelector('#bdg-share').onclick = () => shareBadgeCardPng(badge, ctx.getUser(ctx.data.me), ctx.toast);
  o.onclick = (e) => {
    if (e.target === o || e.target.id === 'bdg-close') ctx.backOverlay('bdg');
  };
}
