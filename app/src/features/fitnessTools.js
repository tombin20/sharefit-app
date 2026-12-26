// Goals Triple Progress Rings, Daily Water Tracker, BMR/TDEE Smart Calculator & 12-Week Heatmap
import { WKD, wkD } from './wrapped.js';

export function computeWeeklyProgress(data, uid) {
  const td = Date.parse(data.today);
  const mon = td - ((new Date(td).getUTCDay() + 6) % 7) * WKD;
  const monStr = wkD(mon);
  const posts = (data.posts || []).filter((p) => p.user_id === uid && p.date >= monStr);
  const walks = (data.walks || []).filter((w) => w.user_id === uid && w.date >= monStr);
  const days = new Set([...posts.map((p) => p.date), ...walks.map((w) => w.date)]).size;
  const km = walks.reduce((s, w) => s + (+w.distance || 0), 0);
  const waterRow = (data.water_logs || []).find((w) => w.date === data.today);
  const waterMl = waterRow ? +waterRow.ml || 0 : 0;
  const goals = data.goals || { weekly_days: 5, weekly_km: 15, daily_steps: 8000, daily_water: 2000, target_weight: null, age: 24, activity_lvl: 1.55 };
  return { days, km, waterMl, goals };
}

export function renderTripleRingsSvg(daysPct, kmPct, waterPct, size = 94) {
  const ring = (r, pct, col) => {
    const c = 2 * Math.PI * r;
    const p = Math.max(0.03, Math.min(1, pct));
    return `<circle cx="50" cy="50" r="${r}" fill="none" stroke="${col}" stroke-opacity="0.18" stroke-width="7"/>
      <circle cx="50" cy="50" r="${r}" fill="none" stroke="${col}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - p)).toFixed(1)}"/>`;
  };
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" style="transform:rotate(-90deg);flex:none">
    ${ring(42, daysPct, '#38bdf8')}
    ${ring(32, kmPct, '#34d399')}
    ${ring(22, waterPct, '#a78bfa')}
  </svg>`;
}

const BOTTLES_KEY = 'sf_water_bottles_v1';
const DEFAULT_BOTTLES = [
  { id: 'b250', label: '1 cốc', ml: 250 },
  { id: 'b500', label: '1 chai', ml: 500 },
];

export function getWaterBottles() {
  try {
    const raw = JSON.parse(localStorage.getItem(BOTTLES_KEY) || 'null');
    if (Array.isArray(raw) && raw.length) return raw;
  } catch (e) {}
  return DEFAULT_BOTTLES.map((b) => ({ ...b }));
}

export function saveWaterBottles(list) {
  localStorage.setItem(BOTTLES_KEY, JSON.stringify(list));
}

export function renderWaterCardHtml(waterMl, goalMl, esc = (s) => String(s ?? '')) {
  const pct = Math.min(100, Math.round((waterMl / Math.max(500, goalMl)) * 100));
  const bottles = getWaterBottles();
  return `<div class="sf-card water-card">
    <div class="sf-row" style="margin-bottom:10px">
      <div class="sf-ico teal">💧</div>
      <div class="sf-flex">
        <b>Uống nước hôm nay</b>
        <div class="t-muted t-xs">${waterMl.toLocaleString('vi-VN')} / ${goalMl.toLocaleString('vi-VN')} ml (${pct}%)</div>
      </div>
      <button class="btn-ghost" id="btn-water-minus" style="padding:6px 10px;font-size:12px">-250</button>
    </div>
    <div class="prog-bar" style="margin:0 0 12px;height:10px"><div style="width:${pct}%;background:linear-gradient(90deg,#22d3ee,#38bdf8)"></div></div>
    <div class="water-bottle-grid">
      ${bottles
        .map(
          (b, idx) => `<button class="${idx === 1 ? 'btn-primary' : 'btn-soft'} water-preset-btn" data-water-add="${b.ml}">
            <b>+${b.ml} ml</b>
            <small>${esc(b.label || 'Bình nước')}</small>
          </button>`
        )
        .join('')}
      <button class="water-custom-btn" id="btn-water-custom">
        <b>+ Nhập ml</b>
        <small>Tạo bình riêng</small>
      </button>
    </div>
  </div>`;
}

export function openCustomWaterModal(onAddMl, onBottlesChanged, ctx) {
  const o = document.createElement('div');
  o.className = 'ov';
  let mlVal = 700;
  let labelVal = '';

  const draw = () => {
    const bottles = getWaterBottles();
    o.innerHTML = `<div class="cb">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
        <b style="font-size:17px">💧 Nhập lượng nước / Bình riêng</b>
        <button id="cw-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
      </div>
      <div class="ctb" style="margin:0 0 10px;flex-wrap:wrap">
        ${[150, 330, 600, 750, 1000]
          .map((v) => `<button data-cw-q="${v}" class="${mlVal === v ? 'on' : ''}">${v}ml</button>`)
          .join('')}
      </div>
      <div class="sf-grid-2">
        <div>
          <label class="fld-lbl">Số ml nước</label>
          <input id="cw-ml" type="number" min="10" max="5000" step="10" value="${mlVal}" placeholder="VD: 700">
        </div>
        <div>
          <label class="fld-lbl">Tên bình (tuỳ chọn)</label>
          <input id="cw-lbl" maxlength="18" value="${ctx.esc(labelVal)}" placeholder="VD: Bình gym">
        </div>
      </div>
      <div class="sf-grid-2" style="gap:8px;margin-bottom:14px">
        <button class="btn-soft" id="cw-once" style="padding:11px 8px;font-size:12.5px">+ Uống 1 lần</button>
        <button class="btn-primary" id="cw-save-add" style="padding:11px 8px;font-size:12.5px">Lưu bình &amp; Uống</button>
      </div>
      <div style="border-top:1px solid var(--line);padding-top:10px">
        <div class="t-xs t-muted" style="font-weight:700;margin-bottom:6px">Các nút chọn nhanh đang lưu (${bottles.length})</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          ${bottles
            .map(
              (b) => `<div class="water-chip">
                <span>${b.ml}ml · ${ctx.esc(b.label)}</span>
                ${bottles.length > 1 ? `<button data-cw-del="${b.id}" title="Xoá bình này">×</button>` : ''}
              </div>`
            )
            .join('')}
        </div>
      </div>
    </div>`;

    o.querySelector('#cw-x').onclick = () => ctx.backOverlay('cwm');
    o.querySelectorAll('[data-cw-q]').forEach((b) =>
      b.addEventListener('click', () => {
        mlVal = +b.dataset.cwQ;
        labelVal = o.querySelector('#cw-lbl').value;
        draw();
      })
    );
    o.querySelector('#cw-once').onclick = async () => {
      const ml = Math.max(10, Math.min(5000, Math.round(+o.querySelector('#cw-ml').value || 0)));
      if (!(ml > 0)) return;
      ctx.backOverlay('cwm');
      await onAddMl(ml);
    };
    o.querySelector('#cw-save-add').onclick = async () => {
      const ml = Math.max(10, Math.min(5000, Math.round(+o.querySelector('#cw-ml').value || 0)));
      if (!(ml > 0)) return;
      const lbl = o.querySelector('#cw-lbl').value.trim() || `Bình ${ml}ml`;
      const list = getWaterBottles();
      const exists = list.find((x) => x.ml === ml && x.label.toLowerCase() === lbl.toLowerCase());
      if (!exists) {
        list.push({ id: 'b' + Date.now(), label: lbl.slice(0, 18), ml });
        saveWaterBottles(list.slice(0, 8));
        onBottlesChanged?.();
      }
      ctx.backOverlay('cwm');
      await onAddMl(ml);
      ctx.toast(`💧 Đã lưu nút "${lbl} (${ml}ml)" & cộng vào hôm nay!`);
    };
    o.querySelectorAll('[data-cw-del]').forEach((b) =>
      b.addEventListener('click', () => {
        const next = getWaterBottles().filter((x) => x.id !== b.dataset.cwDel);
        if (next.length) {
          saveWaterBottles(next);
          onBottlesChanged?.();
          draw();
        }
      })
    );
  };

  ctx.pushOverlay('cwm', () => o.remove());
  document.body.appendChild(o);
  o.onclick = (e) => {
    if (e.target === o) ctx.backOverlay('cwm');
  };
  draw();
}

export function renderTdeeCardHtml(latestBody, me, goals, macroMode = 'maint') {
  if (!latestBody || !(latestBody.weight > 0) || !(latestBody.height > 0)) {
    return `<div class="sf-card">
      <b>🔥 Tính Calo (BMR &amp; TDEE) &amp; Macro</b>
      <p class="t-muted t-xs" style="margin:6px 0 0">Nhập cân nặng &amp; chiều cao bên dưới để ShareFit tự tính lượng calo &amp; Protein/Carb/Fat mỗi ngày.</p>
    </div>`;
  }
  const w = +latestBody.weight;
  const h = +latestBody.height;
  const age = +(goals?.age || 24);
  const act = +(goals?.activity_lvl || 1.55);
  const isFemale = me?.gender === 'Nữ';
  const bmr = Math.round(10 * w + 6.25 * h - 5 * age + (isFemale ? -161 : 5));
  const tdee = Math.round(bmr * act);
  const cut = Math.max(1200, tdee - 450);
  const bulk = tdee + 300;
  const tw = goals?.target_weight ? +goals.target_weight : null;
  const diff = tw ? +(tw - w).toFixed(1) : null;

  // Smart Macro Nutrition Plan based on selected mode (cut / maint / bulk)
  const targetKcal = macroMode === 'cut' ? cut : macroMode === 'bulk' ? bulk : tdee;
  const proteinG = Math.round(w * (macroMode === 'cut' ? 2.0 : macroMode === 'bulk' ? 1.8 : 1.6));
  const fatG = Math.round((targetKcal * (macroMode === 'cut' ? 0.25 : 0.27)) / 9);
  const carbG = Math.max(60, Math.round((targetKcal - proteinG * 4 - fatG * 9) / 4));
  const totMacroKcal = proteinG * 4 + carbG * 4 + fatG * 9;
  const pPct = Math.round(((proteinG * 4) / totMacroKcal) * 100);
  const cPct = Math.round(((carbG * 4) / totMacroKcal) * 100);
  const fPct = Math.max(5, 100 - pPct - cPct);

  return `<div class="sf-card">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
      <div>
        <b>🔥 Calo (TDEE) &amp; Macro mỗi ngày</b>
        <div class="t-muted t-xs">BMR ${bmr} kcal · Tuổi ${age} · Vận động ${act}</div>
      </div>
      <button class="btn-soft" id="btn-edit-goals" style="padding:6px 11px;font-size:12px">Mục tiêu</button>
    </div>
    <div class="sf-grid-3" style="text-align:center;gap:8px">
      <div class="tdee-pill ${macroMode === 'cut' ? 'on' : ''}" data-macro-mode="cut" style="cursor:pointer"><small>Giảm cân</small><b style="color:var(--green)">${cut}</b><span>kcal</span></div>
      <div class="tdee-pill ${macroMode === 'maint' ? 'on' : ''}" data-macro-mode="maint" style="cursor:pointer"><small>Giữ cân</small><b style="color:var(--blue)">${tdee}</b><span>kcal</span></div>
      <div class="tdee-pill ${macroMode === 'bulk' ? 'on' : ''}" data-macro-mode="bulk" style="cursor:pointer"><small>Tăng cơ</small><b style="color:var(--amber)">${bulk}</b><span>kcal</span></div>
    </div>

    <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line)">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:6px">
        <span class="t-xs" style="font-weight:800;color:var(--ink-2)">🥗 Gợi ý Macro (${targetKcal} kcal)</span>
        <span class="t-xs t-muted">Chạm 3 ô trên để đổi</span>
      </div>
      <div class="macro-bar">
        <i style="width:${pPct}%;background:#38bdf8"></i>
        <i style="width:${cPct}%;background:#34d399"></i>
        <i style="width:${fPct}%;background:#fbbf24"></i>
      </div>
      <div class="sf-grid-3" style="text-align:center;margin-top:8px;font-size:12px">
        <div><b style="color:#38bdf8">${proteinG}g</b><div class="t-xs t-muted">Đạm (${pPct}%)</div></div>
        <div><b style="color:#34d399">${carbG}g</b><div class="t-xs t-muted">Tinh bột (${cPct}%)</div></div>
        <div><b style="color:#fbbf24">${fatG}g</b><div class="t-xs t-muted">Chất béo (${fPct}%)</div></div>
      </div>
    </div>
    ${
      tw
        ? `<div class="t-xs" style="margin-top:10px;padding:8px 12px;border-radius:12px;background:rgba(56,189,248,0.1);color:#bae6fd">
            🎯 Mục tiêu: <b>${tw} kg</b> (${diff === 0 ? 'Đã đạt mục tiêu! 🎉' : diff < 0 ? `Còn giảm ${Math.abs(diff)} kg` : `Còn tăng ${diff} kg`})
          </div>`
        : ''
    }
  </div>`;
}

export function computeReadiness(ck) {
  if (!ck) return null;
  const sleepScore = Math.min(40, Math.round((Math.min(8, +ck.sleep_h || 0) / 8) * 40));
  const energyScore = Math.round(((+ck.energy || 3) / 5) * 40);
  const soreScore = (+ck.soreness || 1) === 1 ? 20 : +ck.soreness === 2 ? 12 : 4;
  const score = Math.max(15, Math.min(100, sleepScore + energyScore + soreScore));
  let tip = 'Năng lượng ổn định — duy trì lịch tập đều đặn hôm nay nhé!';
  let tone = '#38bdf8';
  if (score >= 82) {
    tip = 'Thể trạng đỉnh cao! Ngày tuyệt vời để phá kỷ lục PR tạ hoặc chạy 5km 🔥';
    tone = '#34d399';
  } else if (score < 55) {
    tip = 'Cơ thể đang hơi mệt — ưu tiên đi bộ nhẹ 20p, giãn cơ và ngủ sớm phục hồi 💙';
    tone = '#fbbf24';
  }
  return { score, tip, tone };
}

export function renderReadinessCardHtml(checkins, todayStr) {
  const ck = (checkins || []).find((c) => c.date === todayStr) || null;
  const rd = computeReadiness(ck);
  if (!ck) {
    return `<div class="sf-card" id="btn-open-checkin" style="cursor:pointer;border-color:rgba(56,189,248,0.28)">
      <div class="sf-row">
        <div class="sf-ico sky">⚡</div>
        <div class="sf-flex">
          <b>Check-in thể trạng hôm nay</b>
          <div class="t-muted t-xs">Ghi nhanh giấc ngủ &amp; năng lượng để nhận điểm Sẵn sàng tập luyện</div>
        </div>
        <span class="walk-badge">Chấm điểm ›</span>
      </div>
    </div>`;
  }
  const soreTxt = ck.soreness === 1 ? 'Khỏe' : ck.soreness === 2 ? 'Hơi mỏi' : 'Căng cơ';
  return `<div class="sf-card" id="btn-open-checkin" style="cursor:pointer;border-color:${rd.tone}44">
    <div class="sf-row" style="margin-bottom:6px">
      <div class="readiness-badge" style="border-color:${rd.tone};color:${rd.tone}">${rd.score}%</div>
      <div class="sf-flex">
        <b>Điểm sẵn sàng hôm nay</b>
        <div class="t-muted t-xs">😴 ${ck.sleep_h}h ngủ · ⚡ ${ck.energy}/5 năng lượng · 💪 ${soreTxt}</div>
      </div>
      <span class="t-xs" style="color:var(--blue);font-weight:700">Sửa</span>
    </div>
    <div class="t-xs" style="color:var(--ink-2);line-height:1.45">${rd.tip}</div>
  </div>`;
}

export function openCheckinModal(todayCk, onSave, ctx) {
  let sleepH = todayCk?.sleep_h ?? 7.5;
  let energy = todayCk?.energy ?? 4;
  let soreness = todayCk?.soreness ?? 1;
  const o = document.createElement('div');
  o.className = 'ov';
  const draw = () => {
    const rd = computeReadiness({ sleep_h: sleepH, energy, soreness });
    o.innerHTML = `<div class="cb">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
        <b style="font-size:17px">⚡ Check-in thể trạng hôm nay</b>
        <button id="ck-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
      </div>
      <div style="text-align:center;margin:4px 0 14px">
        <div style="font-size:36px;font-weight:900;color:${rd.tone}">${rd.score}%</div>
        <div class="t-xs t-muted">${rd.tip}</div>
      </div>
      <label class="fld-lbl">😴 Giấc ngủ đêm qua: <b style="color:var(--blue)">${sleepH} giờ</b></label>
      <input type="range" id="ck-sleep" min="3" max="11" step="0.5" value="${sleepH}">
      <label class="fld-lbl">⚡ Mức năng lượng (1 – 5)</label>
      <div class="ctb" style="margin:6px 0 12px">
        ${[1, 2, 3, 4, 5].map((n) => `<button data-ck-en="${n}" class="${energy === n ? 'on' : ''}">${n} ⚡</button>`).join('')}
      </div>
      <label class="fld-lbl">💪 Độ đau mỏi cơ bắp</label>
      <div class="tabs" style="margin:6px 0 16px">
        <button data-ck-sr="1" class="${soreness === 1 ? 'on' : ''}">Khỏe khoắn</button>
        <button data-ck-sr="2" class="${soreness === 2 ? 'on' : ''}">Hơi mỏi</button>
        <button data-ck-sr="3" class="${soreness === 3 ? 'on' : ''}">Căng cơ</button>
      </div>
      <button class="btn-primary btn-full" id="ck-save">Lưu check-in hôm nay</button>
    </div>`;
    o.querySelector('#ck-x').onclick = () => ctx.backOverlay('ckm');
    o.querySelector('#ck-sleep').oninput = (e) => {
      sleepH = +e.target.value;
      draw();
    };
    o.querySelectorAll('[data-ck-en]').forEach((b) =>
      b.addEventListener('click', () => {
        energy = +b.dataset.ckEn;
        draw();
      })
    );
    o.querySelectorAll('[data-ck-sr]').forEach((b) =>
      b.addEventListener('click', () => {
        soreness = +b.dataset.ckSr;
        draw();
      })
    );
    o.querySelector('#ck-save').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try {
        await onSave({ sleep_h: sleepH, energy, soreness, note: '' });
        ctx.backOverlay('ckm');
      } catch (err) {
        alert(err.message || err);
        e.currentTarget.disabled = false;
      }
    };
  };
  ctx.pushOverlay('ckm', () => o.remove());
  document.body.appendChild(o);
  o.onclick = (e) => {
    if (e.target === o) ctx.backOverlay('ckm');
  };
  draw();
}

export function renderWeeklyComparisonHtml(data, uid) {
  const td = Date.parse(data.today);
  const thisMon = td - ((new Date(td).getUTCDay() + 6) % 7) * WKD;
  const prevMon = thisMon - 7 * WKD;
  const sThis = wkD(thisMon);
  const sPrev = wkD(prevMon);
  const ePrev = wkD(thisMon - WKD);

  const calc = (from, to) => {
    const ps = (data.posts || []).filter((p) => p.user_id === uid && p.date >= from && (!to || p.date <= to));
    const ws = (data.walks || []).filter((w) => w.user_id === uid && w.date >= from && (!to || w.date <= to));
    const days = new Set([...ps.map((p) => p.date), ...ws.map((w) => w.date)]).size;
    const km = ws.reduce((s, w) => s + (+w.distance || 0), 0);
    const steps = ws.reduce((s, w) => s + (+w.steps || 0), 0);
    let vol = 0;
    for (const p of ps) {
      try {
        const list = p.workout_json ? JSON.parse(p.workout_json) : [];
        if (Array.isArray(list)) vol += list.reduce((a, x) => a + (x.sets || 1) * (x.reps || 1) * (x.kg || 0), 0);
      } catch (e) {}
    }
    return { days, km, steps, vol: Math.round(vol) };
  };

  const cur = calc(sThis, null);
  const prev = calc(sPrev, ePrev);
  const badge = (a, b) => {
    if (b <= 0) return a > 0 ? '<span class="delta-pill down">Mới ↗</span>' : '<span class="delta-pill flat">—</span>';
    const pct = Math.round(((a - b) / b) * 100);
    if (pct === 0) return '<span class="delta-pill flat">0%</span>';
    return `<span class="delta-pill ${pct > 0 ? 'down' : 'up'}">${pct > 0 ? '+' : ''}${pct}%</span>`;
  };

  return `<div class="sf-card">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
      <div>
        <b>📈 Tuần này vs Tuần trước</b>
        <div class="t-muted t-xs">Tự động so sánh tiến độ hoạt động của bạn</div>
      </div>
    </div>
    <div class="wk-cmp-grid">
      <div class="wk-cmp-item"><small>Ngày tập</small><b>${cur.days}</b>${badge(cur.days, prev.days)}</div>
      <div class="wk-cmp-item"><small>km GPS</small><b>${cur.km.toFixed(1)}</b>${badge(cur.km, prev.km)}</div>
      <div class="wk-cmp-item"><small>Bước chân</small><b>${cur.steps >= 1000 ? (cur.steps / 1000).toFixed(1) + 'k' : cur.steps}</b>${badge(cur.steps, prev.steps)}</div>
      <div class="wk-cmp-item"><small>Tạ (kg)</small><b>${cur.vol >= 1000 ? (cur.vol / 1000).toFixed(1) + 'k' : cur.vol}</b>${badge(cur.vol, prev.vol)}</div>
    </div>
  </div>`;
}

export function renderHeatmapHtml(data, uid) {
  const td = Date.parse(data.today);
  // 12 weeks = 84 days ending on today
  const map = {};
  (data.posts || []).filter((p) => p.user_id === uid).forEach((p) => (map[p.date] = (map[p.date] || 0) + 2));
  (data.walks || []).filter((w) => w.user_id === uid).forEach((w) => (map[w.date] = (map[w.date] || 0) + Math.max(1, Math.round(+w.distance || 1))));

  let cells = '';
  let active84 = 0;
  for (let i = 83; i >= 0; i--) {
    const dt = wkD(td - i * WKD);
    const v = map[dt] || 0;
    if (v > 0) active84++;
    const lvl = v === 0 ? 0 : v <= 2 ? 1 : v <= 5 ? 2 : 3;
    cells += `<i class="hm-c l${lvl}" title="${dt}"></i>`;
  }
  return `<div class="sf-card">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
      <div><b>📊 Chuỗi nhiệt 12 tuần qua</b><div class="t-muted t-xs">${active84} / 84 ngày có hoạt động</div></div>
      <div class="hm-leg"><span>Ít</span><i class="hm-c l0"></i><i class="hm-c l1"></i><i class="hm-c l2"></i><i class="hm-c l3"></i><span>Nhiều</span></div>
    </div>
    <div class="hm-grid">${cells}</div>
  </div>`;
}

export function openGoalsModal(goals, onSave, ctx) {
  const g = goals || { weekly_days: 5, weekly_km: 15, daily_steps: 8000, daily_water: 2000, target_weight: '', age: 24, activity_lvl: 1.55 };
  const o = document.createElement('div');
  o.className = 'ov';
  o.innerHTML = `<div class="cb">
    <h3 style="margin:0 0 12px">🎯 Thiết lập mục tiêu cá nhân</h3>
    <div class="sf-grid-2">
      <div><label class="fld-lbl">Số buổi tập / tuần</label><input id="gl-days" type="number" min="1" max="7" value="${g.weekly_days || 5}"></div>
      <div><label class="fld-lbl">Đi bộ GPS (km / tuần)</label><input id="gl-km" type="number" step="1" min="1" value="${g.weekly_km || 15}"></div>
    </div>
    <div class="sf-grid-2">
      <div><label class="fld-lbl">Nước / ngày (ml)</label><input id="gl-water" type="number" step="100" min="500" value="${g.daily_water || 2000}"></div>
      <div><label class="fld-lbl">Mục tiêu cân (kg)</label><input id="gl-tw" type="number" step="0.1" value="${g.target_weight || ''}" placeholder="Tuỳ chọn"></div>
    </div>
    <div class="sf-grid-2">
      <div><label class="fld-lbl">Tuổi (tính TDEE)</label><input id="gl-age" type="number" min="10" max="100" value="${g.age || 24}"></div>
      <div><label class="fld-lbl">Mức vận động</label>
        <select id="gl-act">
          <option value="1.2" ${g.activity_lvl == 1.2 ? 'selected' : ''}>Ít vận động</option>
          <option value="1.375" ${g.activity_lvl == 1.375 ? 'selected' : ''}>Nhẹ (1–3 buổi)</option>
          <option value="1.55" ${!g.activity_lvl || g.activity_lvl == 1.55 ? 'selected' : ''}>Vừa (3–5 buổi)</option>
          <option value="1.725" ${g.activity_lvl == 1.725 ? 'selected' : ''}>Cao (6–7 buổi)</option>
        </select>
      </div>
    </div>
    <div class="sf-grid-2">
      <button id="gl-no">Huỷ</button>
      <button class="btn-primary" id="gl-ok">Lưu mục tiêu</button>
    </div>
  </div>`;
  ctx.pushOverlay('gl', () => o.remove());
  document.body.appendChild(o);
  o.querySelector('#gl-no').onclick = () => ctx.backOverlay('gl');
  o.querySelector('#gl-ok').onclick = async (e) => {
    e.currentTarget.disabled = true;
    try {
      await onSave({
        weekly_days: +o.querySelector('#gl-days').value || 5,
        weekly_km: +o.querySelector('#gl-km').value || 15,
        daily_water: +o.querySelector('#gl-water').value || 2000,
        target_weight: +o.querySelector('#gl-tw').value || null,
        age: +o.querySelector('#gl-age').value || 24,
        activity_lvl: +o.querySelector('#gl-act').value || 1.55,
      });
      ctx.backOverlay('gl');
    } catch (err) {
      alert(err.message || err);
      e.currentTarget.disabled = false;
    }
  };
}
