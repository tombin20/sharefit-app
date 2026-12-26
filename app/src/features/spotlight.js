// ShareFit v2.11.0 — Instant Global Spotlight Search (Posts, GPS Walks, Friends 1v1, Pro Tools)

import { formatKm, formatDuration } from '../services/walkEngine.js';
import { hapticLight } from '../services/haptics.js';

const QUICK_TOOLS = [
  { id: 'ai', ic: '🧠', name: 'AI Sports Science Coach', desc: 'Phân tích CTL/ATL/TSB & dự báo cân nặng', kw: 'ai coach phan tich the luc du bao' },
  { id: 'heatmap', ic: '🗺️', name: 'Bản đồ nhiệt & Lãnh thổ 250m', desc: 'Toàn bộ cung đường GPS & Vua Lãnh Thổ', kw: 'ban do nhiet heatmap lanh tho gps' },
  { id: 'squad', ic: '👥', name: 'Bảng tin Nhóm & Bảng Vàng', desc: 'Xem hoạt động bạn bè & xuất Poster tuần', kw: 'bang tin nhom ban be squad mvp' },
  { id: 'routines', ic: '📋', name: 'Mẫu Lịch tập Gym', desc: 'Tập trực tiếp & chia sẻ giáo án', kw: 'gym lich tap giao an' },
  { id: 'calc', ic: '🧮', name: 'Máy tính 1RM, Đĩa tạ & 5K/42K', desc: 'Tính tạ tối đa & dự đoán thành tích chạy', kw: '1rm dia ta race predictor' },
  { id: 'recovery', ic: '🧘', name: 'Giãn cơ 5 phút & Thở Box Breathing', desc: 'Hồi phục cơ bắp & giảm căng thẳng', kw: 'gian co tho phuc hoi recovery' },
  { id: 'timer', ic: '⏱️', name: 'Đồng hồ nghỉ giữa hiệp Gym', desc: 'Đếm ngược rung & chuông tự động', kw: 'nghi gym dong ho timer' },
];

export function openSpotlightModal(data, ctx, handlers) {
  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.innerHTML = `<div class="cb spot-modal">
    <div class="sf-row" style="gap:8px;margin-bottom:10px">
      <div class="spot-inp-wrap">
        <span>🔍</span>
        <input id="spot-q" placeholder="Tìm bài tập, buổi GPS, bạn bè, công cụ..." autocomplete="off" style="margin:0;border:0;background:transparent;padding:9px 4px">
      </div>
      <button id="spot-x" style="width:36px;height:36px;padding:0;border-radius:11px;flex-shrink:0">✕</button>
    </div>
    <div id="spot-res" class="spot-res"></div>
  </div>`;

  ctx.pushOverlay('spot', () => ov.remove());
  document.body.appendChild(ov);

  const inp = ov.querySelector('#spot-q');
  const resEl = ov.querySelector('#spot-res');

  const draw = (raw) => {
    const q = String(raw || '').trim().toLowerCase();
    const tools = QUICK_TOOLS.filter((t) => !q || `${t.name} ${t.desc} ${t.kw}`.toLowerCase().includes(q)).slice(0, q ? 5 : 4);
    const friends = (data.users || [])
      .filter((u) => u.id !== data.me && (!q || (u.name || '').toLowerCase().includes(q)))
      .slice(0, 4);
    const walks = (data.walks || [])
      .filter((w) => !q || `${w.activity || ''} ${w.date || ''} ${w.note || ''} ${ctx.getUser(w.user_id).name || ''}`.toLowerCase().includes(q))
      .slice(0, q ? 6 : 3);
    const posts = (data.posts || [])
      .filter((p) => !q || `${p.title || ''} ${p.note || ''} ${p.date || ''} ${p.workout_json || ''} ${ctx.getUser(p.user_id).name || ''}`.toLowerCase().includes(q))
      .slice(0, q ? 6 : 3);

    let html = '';
    if (tools.length) {
      html += `<div class="spot-sec">CÔNG CỤ NHANH</div>` + tools.map((t) => `<button class="spot-row" data-sp-tool="${t.id}"><span class="spot-ic">${t.ic}</span><div><b>${ctx.esc(t.name)}</b><small>${ctx.esc(t.desc)}</small></div></button>`).join('');
    }
    if (friends.length) {
      html += `<div class="spot-sec">BẠN BÈ TRONG NHÓM (SO KÈO 1v1)</div>` + friends.map((u) => `<button class="spot-row" data-sp-duel="${ctx.esc(u.id)}">${ctx.avatarHtml(u, 32)}<div><b>${ctx.esc(u.name)}</b><small>Chạm để mở ⚔️ So kèo 1v1</small></div></button>`).join('');
    }
    if (walks.length) {
      html += `<div class="spot-sec">BUỔI ĐI BỘ GPS</div>` + walks
        .map((w) => {
          const u = ctx.getUser(w.user_id);
          return `<button class="spot-row" data-sp-walk="${w.id}"><span class="spot-ic">🗺️</span><div><b>${formatKm(w.distance, 2)} km ${ctx.esc(w.activity || 'Walk')} · ${ctx.esc(u.name)}</b><small>${w.date.split('-').reverse().join('/')} · ${formatDuration(w.duration)} · ${w.steps || 0} bước</small></div></button>`;
        })
        .join('');
    }
    if (posts.length) {
      html += `<div class="spot-sec">BÀI ĐĂNG TẬP LUYỆN</div>` + posts
        .map((p) => {
          const u = ctx.getUser(p.user_id);
          return `<button class="spot-row" data-sp-day="${ctx.esc(p.date)}"><span class="spot-ic">🏋️</span><div><b>${ctx.esc(p.title || 'Check-in tập luyện')} · ${ctx.esc(u.name)}</b><small>${p.date.split('-').reverse().join('/')}${p.note ? ' · ' + ctx.esc(p.note.slice(0, 36)) : ''}</small></div></button>`;
        })
        .join('');
    }
    if (!html) {
      html = '<div class="t-muted t-sm" style="text-align:center;padding:24px 8px">Không tìm thấy kết quả phù hợp.</div>';
    }
    resEl.innerHTML = html;

    resEl.querySelectorAll('[data-sp-tool]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        const id = b.dataset.spTool;
        ctx.backOverlay('spot');
        handlers.onTool?.(id);
      })
    );
    resEl.querySelectorAll('[data-sp-duel]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        const uid = b.dataset.spDuel;
        ctx.backOverlay('spot');
        handlers.onDuel?.(uid);
      })
    );
    resEl.querySelectorAll('[data-sp-walk]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        const w = (data.walks || []).find((x) => String(x.id) === String(b.dataset.spWalk));
        ctx.backOverlay('spot');
        if (w) handlers.onWalk?.(w);
      })
    );
    resEl.querySelectorAll('[data-sp-day]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        const dt = b.dataset.spDay;
        ctx.backOverlay('spot');
        handlers.onJumpDate?.(dt);
      })
    );
  };

  ov.querySelector('#spot-x').onclick = () => ctx.backOverlay('spot');
  ov.onclick = (e) => {
    if (e.target === ov) ctx.backOverlay('spot');
  };
  inp.addEventListener('input', () => draw(inp.value));
  draw('');
  setTimeout(() => inp.focus(), 40);
}
