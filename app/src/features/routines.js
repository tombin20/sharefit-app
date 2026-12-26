// Saved Gym Workout Templates & Interactive Live Gym Session Mode
import { hapticLight, hapticSuccess } from '../services/haptics.js';
import { openRestTimerModal } from './gymTimer.js';
import { shareTextNative } from './socialShare.js';
import { store } from '../services/sync.js';

function encodeRoutineShareCode(name, exercises) {
  const compact = { n: String(name || 'Giáo án').slice(0, 48), e: (exercises || []).slice(0, 14) };
  const utf8 = encodeURIComponent(JSON.stringify(compact));
  return 'SHAREFIT_RTN:' + btoa(utf8);
}

function decodeRoutineShareCode(raw) {
  const m = String(raw || '').match(/SHAREFIT_RTN:([A-Za-z0-9+/=]+)/);
  if (!m) return null;
  try {
    const obj = JSON.parse(decodeURIComponent(atob(m[1])));
    if (!obj || !Array.isArray(obj.e) || !obj.e.length) return null;
    return { name: String(obj.n || 'Giáo án bạn bè').slice(0, 56), exercises: obj.e };
  } catch (e) {
    return null;
  }
}

export const STARTER_ROUTINES = [
  {
    id: 'starter-push',
    starter: true,
    name: 'Push · Ngực, Vai, Tay sau',
    tag: 'Phổ biến',
    exercises: [
      { name: 'Đẩy ngực ngang (Bench Press)', sets: 4, reps: 8, kg: 50 },
      { name: 'Đẩy tạ đơn dốc trên', sets: 3, reps: 10, kg: 18 },
      { name: 'Đẩy vai tạ đơn', sets: 3, reps: 10, kg: 14 },
      { name: 'Bay vai ngang (Lateral Raise)', sets: 3, reps: 15, kg: 8 },
      { name: 'Đẩy cáp tay sau (Tricep Pushdown)', sets: 3, reps: 12, kg: 20 },
    ],
  },
  {
    id: 'starter-pull',
    starter: true,
    name: 'Pull · Lưng xô, Tay trước',
    tag: 'Phổ biến',
    exercises: [
      { name: 'Kéo xô rộng tay (Lat Pulldown)', sets: 4, reps: 10, kg: 45 },
      { name: 'Chèo tạ đòn (Barbell Row)', sets: 4, reps: 8, kg: 45 },
      { name: 'Kéo mặt sau vai (Face Pull)', sets: 3, reps: 15, kg: 18 },
      { name: 'Cuốn tạ tay trước (Bicep Curl)', sets: 3, reps: 12, kg: 12 },
      { name: 'Hammer Curl', sets: 3, reps: 12, kg: 10 },
    ],
  },
  {
    id: 'starter-legs',
    starter: true,
    name: 'Legs · Chân & Mông',
    tag: 'Đốt calo mạnh',
    exercises: [
      { name: 'Squat tạ đòn', sets: 4, reps: 8, kg: 60 },
      { name: 'Đạp đùi (Leg Press)', sets: 3, reps: 12, kg: 90 },
      { name: 'Romanian Deadlift', sets: 3, reps: 10, kg: 50 },
      { name: 'Đá đùi trước (Leg Ext)', sets: 3, reps: 12, kg: 35 },
      { name: 'Plank', sets: 3, reps: 60, kg: 0 },
    ],
  },
  {
    id: 'starter-full',
    starter: true,
    name: 'Full Body 45 phút',
    tag: 'Người mới',
    exercises: [
      { name: 'Squat tạ đòn', sets: 3, reps: 10, kg: 40 },
      { name: 'Đẩy ngực ngang (Bench Press)', sets: 3, reps: 10, kg: 40 },
      { name: 'Kéo xô rộng tay (Lat Pulldown)', sets: 3, reps: 10, kg: 40 },
      { name: 'Đẩy vai tạ đơn', sets: 3, reps: 12, kg: 12 },
      { name: 'Gập bụng (Crunch)', sets: 3, reps: 15, kg: 0 },
    ],
  },
  {
    id: 'starter-home',
    starter: true,
    name: 'Tại nhà · Không cần tạ',
    tag: 'Bodyweight',
    exercises: [
      { name: 'Hít đất (Push-up)', sets: 4, reps: 15, kg: 0 },
      { name: 'Squat không tạ', sets: 4, reps: 20, kg: 0 },
      { name: 'Lunges bước chân', sets: 3, reps: 12, kg: 0 },
      { name: 'Plank', sets: 3, reps: 45, kg: 0 },
      { name: 'Gập bụng (Crunch)', sets: 3, reps: 20, kg: 0 },
    ],
  },
];

function parseEx(v) {
  if (Array.isArray(v)) return v;
  try {
    const a = JSON.parse(v || '[]');
    return Array.isArray(a) ? a : [];
  } catch (e) {
    return [];
  }
}

export function openRoutinesModal(data, { onLoadToPost, onStartLive, onSaveCustom, onDeleteCustom }, ctx) {
  const o = document.createElement('div');
  o.className = 'ov';
  let tab = 'mine';
  if (!(data.routines || []).length) tab = 'starter';

  const draw = () => {
    const customList = (data.routines || []).map((r) => ({
      id: r.id,
      name: r.name,
      starter: false,
      exercises: parseEx(r.exercises),
    }));
    const list = tab === 'mine' ? customList : STARTER_ROUTINES;

    o.innerHTML = `<div class="cb" style="max-width:410px">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
        <b style="font-size:17px">📋 Mẫu lịch tập Gym</b>
        <button id="rtn-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
      </div>
      <div class="tabs" style="margin-bottom:12px">
        <button data-rtab="starter" class="${tab === 'starter' ? 'on' : ''}">Mẫu gợi ý (${STARTER_ROUTINES.length})</button>
        <button data-rtab="mine" class="${tab === 'mine' ? 'on' : ''}">Của tôi (${customList.length})</button>
      </div>
      <div style="max-height:54vh;overflow-y:auto">
        ${
          list.length
            ? list
                .map(
                  (r, i) => `<div style="background:#0c121e;border:1px solid var(--line);border-radius:16px;padding:12px;margin-bottom:10px">
                    <div class="sf-row" style="justify-content:space-between;margin-bottom:6px;gap:6px">
                      <b style="font-size:14px;color:#fff;flex:1;min-width:0">${ctx.esc(r.name)}</b>
                      <div style="display:flex;gap:5px;align-items:center;flex-shrink:0">
                        <button data-share-rtn="${i}" class="btn-soft" style="padding:3px 8px;font-size:11px" title="Chia sẻ giáo án cho bạn bè">📤 Gửi bạn</button>
                        ${
                          r.starter
                            ? `<span class="walk-badge" style="font-size:10px">${ctx.esc(r.tag)}</span>`
                            : `<button data-del-rtn="${r.id}" class="btn-danger" style="padding:3px 8px;font-size:11px">Xoá</button>`
                        }
                      </div>
                    </div>
                    <div class="t-muted t-xs" style="margin-bottom:10px">
                      ${r.exercises.map((e) => `${ctx.esc(e.name)} (${e.sets}×${e.reps})`).slice(0, 3).join(' · ')}${r.exercises.length > 3 ? ` +${r.exercises.length - 3} bài` : ''}
                    </div>
                    <div class="sf-grid-2" style="gap:8px">
                      <button class="btn-soft" data-load-rtn="${i}" style="padding:8px;font-size:12px">Nạp vào bài đăng</button>
                      <button class="btn-primary" data-live-rtn="${i}" style="padding:8px;font-size:12px">▶ Tập trực tiếp</button>
                    </div>
                  </div>`
                )
                .join('')
            : '<p class="t-muted t-sm" style="text-align:center;padding:18px 0">Bạn chưa lưu mẫu lịch tập riêng nào. Có thể lưu từ mục Đăng bài tập hoặc dùng Mẫu gợi ý!</p>'
        }
      </div>
      ${
        onSaveCustom
          ? `<button class="btn-soft btn-full" id="rtn-save-cur" style="margin-top:8px;font-size:13px">+ Lưu nhanh lịch mẫu từ nháp hiện tại</button>`
          : ''
      }
      <button class="btn-ghost btn-full" id="rtn-import-code" style="margin-top:7px;font-size:12.5px;border:1px solid var(--line)">📥 Nhập mã giáo án từ bạn bè</button>
    </div>`;

    o.querySelector('#rtn-x').onclick = () => ctx.backOverlay('rtn');
    o.querySelectorAll('[data-rtab]').forEach((b) =>
      b.addEventListener('click', () => {
        tab = b.dataset.rtab;
        draw();
      })
    );
    o.querySelectorAll('[data-load-rtn]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        const r = list[+b.dataset.loadRtn];
        ctx.backOverlay('rtn');
        onLoadToPost?.(r.name, JSON.parse(JSON.stringify(r.exercises)));
      })
    );
    o.querySelectorAll('[data-live-rtn]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        const r = list[+b.dataset.liveRtn];
        ctx.backOverlay('rtn');
        onStartLive?.(r.name, JSON.parse(JSON.stringify(r.exercises)));
      })
    );
    o.querySelectorAll('[data-del-rtn]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm('Xoá mẫu lịch tập này?')) return;
        await onDeleteCustom?.(+b.dataset.delRtn);
        draw();
      })
    );
    o.querySelectorAll('[data-share-rtn]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        const r = list[+b.dataset.shareRtn];
        if (!r) return;
        const code = encodeRoutineShareCode(r.name, r.exercises);
        const lines = r.exercises.map((e, idx) => `${idx + 1}. ${e.name} — ${e.sets}×${e.reps}${e.kg ? ` (${e.kg}kg)` : ''}`).join('\n');
        const txt = `🏋️ Giáo án Gym "${r.name}" trên ShareFit:\n${lines}\n\n📥 Mở Lịch Gym trong ShareFit → "Nhập mã giáo án" và dán mã sau:\n${code}`;
        shareTextNative(`Giáo án Gym: ${r.name}`, txt, ctx.toast);
      })
    );
    o.querySelector('#rtn-import-code')?.addEventListener('click', async () => {
      const raw = prompt('Dán tin nhắn hoặc mã SHAREFIT_RTN:... từ bạn bè:');
      if (!raw) return;
      const decoded = decodeRoutineShareCode(raw);
      if (!decoded) {
        alert('Mã giáo án không hợp lệ. Hãy copy đúng đoạn có SHAREFIT_RTN:...');
        return;
      }
      try {
        await store.saveRoutine(decoded.name, decoded.exercises);
        hapticSuccess();
        tab = 'mine';
        draw();
        ctx.toast('📥 Đã nhập giáo án "' + decoded.name + '"!');
      } catch (err) {
        alert('Không lưu được giáo án: ' + (err.message || err));
      }
    });
    o.querySelector('#rtn-save-cur')?.addEventListener('click', async () => {
      const nm = prompt('Đặt tên cho mẫu lịch tập này:', 'Buổi tập của tôi');
      if (!nm || !nm.trim()) return;
      await onSaveCustom(nm.trim());
      tab = 'mine';
      draw();
    });
  };

  ctx.pushOverlay('rtn', () => o.remove());
  document.body.appendChild(o);
  o.onclick = (e) => {
    if (e.target === o) ctx.backOverlay('rtn');
  };
  draw();
}

/* ===== LIVE INTERACTIVE GYM SESSION (Check off sets + Live Timer + Auto Rest) ===== */
export function openLiveGymSessionModal(routineName, exercises, onFinishToPost, ctx) {
  const items = (exercises || []).map((ex) => ({
    name: ex.name,
    sets: Array.from({ length: Math.max(1, +ex.sets || 3) }, () => ({
      reps: +ex.reps || 10,
      kg: +ex.kg || 0,
      done: false,
    })),
  }));
  const startedAt = Date.now();
  let timer = null;
  const ov = document.createElement('div');
  ov.className = 'ws-ov';
  document.body.style.overflow = 'hidden';

  const fmtTime = (sec) => {
    const m = Math.floor(sec / 60);
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const calcStats = () => {
    let doneSets = 0,
      totalSets = 0,
      vol = 0;
    for (const ex of items) {
      for (const st of ex.sets) {
        totalSets++;
        if (st.done) {
          doneSets++;
          vol += (st.reps || 0) * (st.kg || 0);
        }
      }
    }
    return { doneSets, totalSets, vol: Math.round(vol) };
  };

  const draw = () => {
    const st = calcStats();
    const sec = Math.floor((Date.now() - startedAt) / 1000);
    ov.innerHTML = `
      <div class="ws-head">
        <button id="lg-close" title="Huỷ buổi tập">✕</button>
        <div style="text-align:center">
          <b style="font-size:15px;display:block">${ctx.esc(routineName || 'Buổi tập Gym')}</b>
          <span id="lg-clock" class="t-xs" style="color:var(--blue);font-weight:800">⏱️ ${fmtTime(sec)} · ${st.doneSets}/${st.totalSets} hiệp</span>
        </div>
        <button id="lg-rest" title="Bấm giờ nghỉ" style="width:auto;padding:0 10px;font-size:12px;font-weight:800;color:var(--blue)">⏱️ Nghỉ</button>
      </div>
      <div style="padding:14px 16px calc(32px + var(--safe-bot));max-width:520px;margin:0 auto;width:100%">
        <div class="sf-card" style="background:linear-gradient(135deg,#0d213d,#102c52);border-color:rgba(56,189,248,0.3);margin-top:0">
          <div class="sf-grid-3" style="text-align:center">
            <div><b style="font-size:20px;color:#fff">${st.doneSets}/${st.totalSets}</b><div class="t-xs t-muted">Hiệp xong</div></div>
            <div><b style="font-size:20px;color:var(--green)">${st.vol.toLocaleString('vi-VN')}</b><div class="t-xs t-muted">Volume (kg)</div></div>
            <div><b style="font-size:20px;color:var(--blue)">${Math.round((st.doneSets / Math.max(1, st.totalSets)) * 100)}%</b><div class="t-xs t-muted">Tiến độ</div></div>
          </div>
          <div class="prog-bar" style="margin:10px 0 0"><div style="width:${Math.round((st.doneSets / Math.max(1, st.totalSets)) * 100)}%"></div></div>
        </div>

        ${items
          .map(
            (ex, ei) => `<div class="sf-card">
              <div class="sf-row" style="justify-content:space-between;margin-bottom:8px">
                <b style="font-size:14.5px;color:#fff">${ei + 1}. ${ctx.esc(ex.name)}</b>
                <button data-add-set="${ei}" class="btn-soft" style="padding:4px 9px;font-size:11.5px">+ Hiệp</button>
              </div>
              ${ex.sets
                .map(
                  (s, si) => `<div class="live-set-row ${s.done ? 'done' : ''}">
                    <span class="t-xs t-muted" style="width:42px;font-weight:800">Hiệp ${si + 1}</span>
                    <input type="number" step="0.5" min="0" data-ls-f="kg" data-ei="${ei}" data-si="${si}" value="${s.kg}" style="margin:0;padding:6px 8px;width:72px;text-align:center">
                    <span class="t-xs t-muted">kg ×</span>
                    <input type="number" min="1" data-ls-f="reps" data-ei="${ei}" data-si="${si}" value="${s.reps}" style="margin:0;padding:6px 8px;width:62px;text-align:center">
                    <span class="t-xs t-muted">lần</span>
                    <button class="set-chk ${s.done ? 'on' : ''}" data-chk-ei="${ei}" data-chk-si="${si}">${s.done ? '✓' : '○'}</button>
                  </div>`
                )
                .join('')}
            </div>`
          )
          .join('')}

        <button class="btn-primary btn-full" id="lg-finish" style="margin-top:8px">🏆 Hoàn thành &amp; Gắn vào bài đăng</button>
      </div>
    `;

    ov.querySelector('#lg-close').onclick = () => {
      if (calcStats().doneSets > 0 && !confirm('Thoát buổi tập đang diễn ra?')) return;
      ctx.backOverlay('lgs');
    };
    ov.querySelector('#lg-rest').onclick = () => {
      hapticLight();
      openRestTimerModal(ctx);
    };
    ov.querySelectorAll('[data-add-set]').forEach((b) =>
      b.addEventListener('click', () => {
        const ex = items[+b.dataset.addSet];
        const last = ex.sets[ex.sets.length - 1] || { reps: 10, kg: 0 };
        ex.sets.push({ reps: last.reps, kg: last.kg, done: false });
        draw();
      })
    );
    ov.querySelectorAll('[data-ls-f]').forEach((inp) =>
      inp.addEventListener('change', () => {
        const ei = +inp.dataset.ei,
          si = +inp.dataset.si,
          f = inp.dataset.lsF;
        items[ei].sets[si][f] = Math.max(0, +inp.value || 0);
      })
    );
    ov.querySelectorAll('[data-chk-ei]').forEach((b) =>
      b.addEventListener('click', () => {
        const ei = +b.dataset.chkEi,
          si = +b.dataset.chkSi;
        items[ei].sets[si].done = !items[ei].sets[si].done;
        if (items[ei].sets[si].done) {
          hapticSuccess();
          ctx.toast('✓ Xong hiệp! Chạm "⏱️ Nghỉ" ở góc trên để bấm giờ nghỉ.');
        } else hapticLight();
        draw();
      })
    );
    ov.querySelector('#lg-finish').onclick = () => {
      const completed = items
        .map((ex) => {
          const doneList = ex.sets.filter((s) => s.done);
          const src = doneList.length ? doneList : ex.sets;
          const maxKg = Math.max(...src.map((s) => s.kg || 0));
          const avgReps = Math.round(src.reduce((a, s) => a + (s.reps || 0), 0) / src.length);
          return { name: ex.name, sets: src.length, reps: avgReps, kg: maxKg };
        })
        .filter((x) => x.sets > 0);
      const mins = Math.max(1, Math.round((Date.now() - startedAt) / 60000));
      hapticSuccess();
      ctx.backOverlay('lgs');
      onFinishToPost?.(routineName, completed, mins);
    };
  };

  const cleanup = () => {
    clearInterval(timer);
    ov.remove();
    document.body.style.overflow = '';
  };
  ctx.pushOverlay('lgs', cleanup);
  document.body.appendChild(ov);
  draw();
  timer = setInterval(() => {
    const ck = ov.querySelector('#lg-clock');
    if (ck) {
      const st = calcStats();
      ck.textContent = `⏱️ ${fmtTime(Math.floor((Date.now() - startedAt) / 1000))} · ${st.doneSets}/${st.totalSets} hiệp`;
    }
  }, 1000);
}
