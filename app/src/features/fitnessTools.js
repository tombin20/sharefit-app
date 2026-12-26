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

export function renderWaterCardHtml(waterMl, goalMl) {
  const pct = Math.min(100, Math.round((waterMl / Math.max(500, goalMl)) * 100));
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
    <div class="sf-grid-2" style="gap:8px">
      <button class="btn-soft" id="btn-water-250" style="padding:9px;font-size:13px">+ 250 ml (1 cốc)</button>
      <button class="btn-primary" id="btn-water-500" style="padding:9px;font-size:13px">+ 500 ml (1 chai)</button>
    </div>
  </div>`;
}

export function renderTdeeCardHtml(latestBody, me, goals) {
  if (!latestBody || !(latestBody.weight > 0) || !(latestBody.height > 0)) {
    return `<div class="sf-card">
      <b>🔥 Tính Calo (BMR &amp; TDEE)</b>
      <p class="t-muted t-xs" style="margin:6px 0 0">Nhập cân nặng &amp; chiều cao bên dưới để ShareFit tự tính lượng calo tiêu thụ mỗi ngày và gợi ý giảm cân / giữ cân / tăng cơ.</p>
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

  return `<div class="sf-card">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
      <div>
        <b>🔥 Nhu cầu Calo mỗi ngày</b>
        <div class="t-muted t-xs">BMR ${bmr} kcal · Tuổi ${age} · Hệ số vận động ${act}</div>
      </div>
      <button class="btn-soft" id="btn-edit-goals" style="padding:6px 11px;font-size:12px">Mục tiêu</button>
    </div>
    <div class="sf-grid-3" style="text-align:center;gap:8px">
      <div class="tdee-pill"><small>Giảm cân</small><b style="color:var(--green)">${cut}</b><span>kcal</span></div>
      <div class="tdee-pill on"><small>Giữ cân</small><b style="color:var(--blue)">${tdee}</b><span>kcal</span></div>
      <div class="tdee-pill"><small>Tăng cơ</small><b style="color:var(--amber)">${bulk}</b><span>kcal</span></div>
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
