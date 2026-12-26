// Built-in Gym Rest Timer (Circular Countdown + Chime + Haptics) & Exercise Set Logger
import { hapticLight, hapticSuccess, playChime } from '../services/haptics.js';

const PRESET_EXERCISES = {
  Ngực: ['Đẩy ngực ngang (Bench Press)', 'Đẩy tạ đơn dốc trên', 'Ép ngực cáp (Cable Fly)', 'Hít đất (Push-up)'],
  Lưng: ['Kéo xô rộng tay (Lat Pulldown)', 'Chèo tạ đòn (Barbell Row)', 'Kéo cáp ngồi', 'Hít xà đơn (Pull-up)'],
  Chân: ['Squat tạ đòn', 'Đạp đùi (Leg Press)', 'Romanian Deadlift', 'Đá đùi trước (Leg Ext)'],
  Vai: ['Đẩy vai tạ đơn', 'Bay vai ngang (Lateral Raise)', 'Kéo mặt sau vai (Face Pull)'],
  Tay: ['Cuốn tạ tay trước (Bicep Curl)', 'Đẩy cáp tay sau (Tricep Pushdown)', 'Hammer Curl'],
  Bụng: ['Plank', 'Gập bụng (Crunch)', 'Nâng chân treo xà'],
};

let timerSec = 0;
let timerTotal = 60;
let timerInt = null;

export function openRestTimerModal(ctx) {
  const o = document.createElement('div');
  o.className = 'ov';
  let remaining = timerSec > 0 ? timerSec : 60;
  let total = timerSec > 0 ? timerTotal : 60;
  let running = !!timerInt;

  const draw = () => {
    const pct = total > 0 ? Math.max(0, Math.min(100, (remaining / total) * 100)) : 0;
    const R = 74,
      C = 2 * Math.PI * R;
    const offset = C * (1 - pct / 100);
    const mm = Math.floor(remaining / 60);
    const ss = String(remaining % 60).padStart(2, '0');
    o.innerHTML = `<div class="cb" style="text-align:center">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:8px">
        <b style="font-size:17px">⏱️ Bấm giờ nghỉ giữa hiệp</b>
        <button id="rt-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
      </div>
      <div style="position:relative;width:180px;height:180px;margin:10px auto 14px">
        <svg viewBox="0 0 180 180" width="180" height="180" style="transform:rotate(-90deg)">
          <circle cx="90" cy="90" r="${R}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="11"/>
          <circle cx="90" cy="90" r="${R}" fill="none" stroke="${remaining <= 5 && running ? '#fb7185' : '#38bdf8'}" stroke-width="11" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" style="transition:stroke-dashoffset 0.35s linear"/>
        </svg>
        <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center">
          <b style="font-size:40px;font-weight:900;letter-spacing:-1px">${mm}:${ss}</b>
          <span class="t-muted t-xs">${running ? 'Đang đếm ngược...' : 'Sẵn sàng'}</span>
        </div>
      </div>
      <div class="ctb" style="justify-content:center;margin-bottom:14px">
        ${[30, 60, 90, 120, 180].map((s) => `<button data-rt-set="${s}" class="${total === s ? 'on' : ''}">${s}s</button>`).join('')}
      </div>
      <div class="sf-grid-3" style="margin-bottom:10px">
        <button id="rt-m15">-15s</button>
        <button class="btn-primary" id="rt-toggle">${running ? 'Tạm dừng' : 'Bắt đầu'}</button>
        <button id="rt-p15">+15s</button>
      </div>
      <button class="btn-ghost btn-full" id="rt-reset" style="padding:8px">Đặt lại</button>
    </div>`;

    o.querySelector('#rt-x').onclick = () => ctx.backOverlay('rt');
    o.querySelectorAll('[data-rt-set]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        clearInterval(timerInt);
        timerInt = null;
        running = false;
        total = +b.dataset.rtSet;
        remaining = total;
        timerTotal = total;
        timerSec = remaining;
        draw();
      })
    );
    o.querySelector('#rt-m15').onclick = () => {
      hapticLight();
      remaining = Math.max(5, remaining - 15);
      timerSec = remaining;
      draw();
    };
    o.querySelector('#rt-p15').onclick = () => {
      hapticLight();
      remaining += 15;
      total = Math.max(total, remaining);
      timerSec = remaining;
      timerTotal = total;
      draw();
    };
    o.querySelector('#rt-reset').onclick = () => {
      clearInterval(timerInt);
      timerInt = null;
      running = false;
      remaining = total;
      timerSec = remaining;
      draw();
    };
    o.querySelector('#rt-toggle').onclick = () => {
      hapticLight();
      if (running) {
        clearInterval(timerInt);
        timerInt = null;
        running = false;
        draw();
      } else {
        if (remaining <= 0) remaining = total;
        running = true;
        timerSec = remaining;
        timerTotal = total;
        timerInt = setInterval(() => {
          remaining--;
          timerSec = remaining;
          if (remaining <= 0) {
            clearInterval(timerInt);
            timerInt = null;
            running = false;
            playChime();
            hapticSuccess();
            ctx.toast('⏱️ Hết giờ nghỉ! Vào hiệp tiếp theo thôi 💪');
          }
          if (o.isConnected) draw();
        }, 1000);
        draw();
      }
    };
  };

  const close = () => o.remove();
  ctx.pushOverlay('rt', close);
  document.body.appendChild(o);
  o.onclick = (e) => {
    if (e.target === o) ctx.backOverlay('rt');
  };
  draw();
}

/* ===== Gym Exercise Set Logger (for Post Composer) ===== */
export function openGymBuilderModal(existingList, onSave, ctx) {
  let list = JSON.parse(JSON.stringify(existingList || []));
  let activeGroup = 'Ngực';
  const o = document.createElement('div');
  o.className = 'ov';

  const totalVolume = () => list.reduce((sum, ex) => sum + (ex.sets || 1) * (ex.reps || 1) * (ex.kg || 0), 0);

  const draw = () => {
    o.innerHTML = `<div class="cb">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
        <b style="font-size:17px">🏋️ Ghi chi tiết bài tập Gym</b>
        <button id="gb-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
      </div>
      <div class="ctb" style="margin:0 0 10px">
        ${Object.keys(PRESET_EXERCISES).map((g) => `<button data-mg="${g}" class="${activeGroup === g ? 'on' : ''}">${g}</button>`).join('')}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">
        ${PRESET_EXERCISES[activeGroup].map((name) => `<button data-add-ex="${ctx.esc(name)}" style="padding:6px 10px;font-size:12px;border-radius:10px">+ ${ctx.esc(name)}</button>`).join('')}
      </div>
      <div class="sf-row" style="margin-bottom:12px">
        <input id="gb-custom" placeholder="Hoặc nhập tên bài khác..." style="margin:0">
        <button class="btn-soft" id="gb-add-custom" style="padding:10px 12px">Thêm</button>
      </div>

      ${
        list.length
          ? `<div style="max-height:220px;overflow-y:auto;margin-bottom:12px">
              ${list
                .map(
                  (ex, idx) => `<div style="background:#0c121e;border:1px solid var(--line);border-radius:14px;padding:10px;margin-bottom:8px">
                    <div class="sf-row" style="margin-bottom:8px">
                      <b class="sf-flex t-sm">${ctx.esc(ex.name)}</b>
                      <button data-rm-ex="${idx}" style="padding:3px 9px;font-size:12px" class="btn-danger">×</button>
                    </div>
                    <div class="sf-grid-3" style="gap:6px">
                      <div><label class="fld-lbl" style="font-size:11px">Hiệp</label><input type="number" min="1" max="30" data-ex-f="sets" data-ex-i="${idx}" value="${ex.sets}" style="margin:0;padding:7px 8px"></div>
                      <div><label class="fld-lbl" style="font-size:11px">Lần (Reps)</label><input type="number" min="1" max="200" data-ex-f="reps" data-ex-i="${idx}" value="${ex.reps}" style="margin:0;padding:7px 8px"></div>
                      <div><label class="fld-lbl" style="font-size:11px">Tạ (kg)</label><input type="number" min="0" step="0.5" data-ex-f="kg" data-ex-i="${idx}" value="${ex.kg}" style="margin:0;padding:7px 8px"></div>
                    </div>
                  </div>`
                )
                .join('')}
            </div>
            <div class="t-xs" style="color:var(--blue);font-weight:800;margin-bottom:12px;text-align:right">
              Tổng khối lượng (Volume): ${Math.round(totalVolume()).toLocaleString('vi-VN')} kg
            </div>`
          : '<p class="t-muted t-xs" style="text-align:center;margin:10px 0 14px">Chạm tên bài phía trên để thêm vào buổi tập hôm nay.</p>'
      }

      <div class="sf-grid-2">
        <button id="gb-cancel">Huỷ</button>
        <button class="btn-primary" id="gb-save">Gắn vào bài (${list.length})</button>
      </div>
    </div>`;

    o.querySelector('#gb-x').onclick = () => ctx.backOverlay('gb');
    o.querySelector('#gb-cancel').onclick = () => ctx.backOverlay('gb');
    o.querySelectorAll('[data-mg]').forEach((b) =>
      b.addEventListener('click', () => {
        activeGroup = b.dataset.mg;
        draw();
      })
    );
    o.querySelectorAll('[data-add-ex]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        list.push({ name: b.dataset.addEx, sets: 3, reps: 10, kg: 20 });
        draw();
      })
    );
    o.querySelector('#gb-add-custom').onclick = () => {
      const v = o.querySelector('#gb-custom').value.trim();
      if (!v) return;
      list.push({ name: v.slice(0, 50), sets: 3, reps: 10, kg: 0 });
      draw();
    };
    o.querySelectorAll('[data-rm-ex]').forEach((b) =>
      b.addEventListener('click', () => {
        list.splice(+b.dataset.rmEx, 1);
        draw();
      })
    );
    o.querySelectorAll('[data-ex-f]').forEach((inp) =>
      inp.addEventListener('change', () => {
        const i = +inp.dataset.exI;
        const f = inp.dataset.exF;
        list[i][f] = Math.max(0, +inp.value || 0);
      })
    );
    o.querySelector('#gb-save').onclick = () => {
      onSave(list);
      ctx.backOverlay('gb');
    };
  };

  ctx.pushOverlay('gb', () => o.remove());
  document.body.appendChild(o);
  draw();
}

export function renderWorkoutBreakdownHtml(workoutJson, esc) {
  if (!workoutJson) return '';
  let list = [];
  try {
    list = typeof workoutJson === 'string' ? JSON.parse(workoutJson) : workoutJson;
  } catch (e) {}
  if (!Array.isArray(list) || !list.length) return '';
  const vol = list.reduce((s, x) => s + (x.sets || 1) * (x.reps || 1) * (x.kg || 0), 0);
  return `<div class="gym-breakdown">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:6px">
      <span class="t-xs" style="color:var(--blue);font-weight:800">🏋️ CHI TIẾT BUỔI TẬP (${list.length} bài)</span>
      ${vol > 0 ? `<span class="t-xs" style="color:var(--green);font-weight:800">${Math.round(vol).toLocaleString('vi-VN')} kg vol</span>` : ''}
    </div>
    ${list
      .map(
        (ex) => `<div class="gym-ex-row"><span>${esc(ex.name)}</span><b>${ex.sets}×${ex.reps}${ex.kg > 0 ? ` · ${ex.kg}kg` : ''}</b></div>`
      )
      .join('')}
  </div>`;
}

export function computeGymPRs(posts, uid) {
  const best = {};
  for (const p of posts || []) {
    if (uid && p.user_id !== uid) continue;
    if (!p.workout_json) continue;
    let list = [];
    try {
      list = typeof p.workout_json === 'string' ? JSON.parse(p.workout_json) : p.workout_json;
    } catch (e) {}
    if (!Array.isArray(list)) continue;
    for (const ex of list) {
      const name = String(ex?.name || '').trim();
      const kg = +ex?.kg || 0;
      const reps = Math.max(1, +ex?.reps || 1);
      if (!name || kg <= 0) continue;
      const est1RM = Math.round(kg * (1 + reps / 30));
      const key = name.toLowerCase();
      if (!best[key] || kg > best[key].kg || (kg === best[key].kg && est1RM > best[key].est1RM)) {
        best[key] = { name, kg, reps, sets: +ex.sets || 1, est1RM, date: p.date };
      }
    }
  }
  return Object.values(best).sort((a, b) => b.est1RM - a.est1RM);
}

export function renderGymPrCardHtml(posts, uid, esc) {
  const prs = computeGymPRs(posts, uid);
  if (!prs.length) return '';
  return `<div class="sf-card">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:8px">
      <div>
        <b>🏋️ Kỷ lục tạ Gym cá nhân (PRs)</b>
        <div class="t-muted t-xs">Tự động tổng hợp mức tạ nặng nhất &amp; ước tính 1RM</div>
      </div>
      <span class="walk-badge">${prs.length} bài</span>
    </div>
    ${prs
      .slice(0, 6)
      .map(
        (pr) => `<div class="gym-ex-row" style="padding:7px 0">
          <span style="font-weight:700;color:var(--ink)">${esc(pr.name)}</span>
          <b style="color:var(--blue)">${pr.kg} kg × ${pr.reps} <small style="color:var(--green);font-weight:700">(1RM ~${pr.est1RM})</small></b>
        </div>`
      )
      .join('')}
  </div>`;
}
