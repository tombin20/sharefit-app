// 3-in-1 Fitness Lab Calculator: 1RM Strength, Visual Barbell Plate Loader & Running Race Pace Predictor
import { hapticLight } from '../services/haptics.js';
import { formatDuration, formatPace } from '../services/walkEngine.js';

const PLATES = [
  { kg: 20, h: 62, col: '#2563eb' },
  { kg: 15, h: 55, col: '#eab308' },
  { kg: 10, h: 48, col: '#22c55e' },
  { kg: 5, h: 40, col: '#f8fafc' },
  { kg: 2.5, h: 34, col: '#38bdf8' },
  { kg: 1.25, h: 28, col: '#94a3b8' },
];

function calcPlatesPerSide(targetKg, barKg) {
  let rem = Math.max(0, (targetKg - barKg) / 2);
  const out = [];
  for (const p of PLATES) {
    while (rem >= p.kg - 0.001) {
      out.push(p);
      rem -= p.kg;
    }
  }
  const actual = barKg + out.reduce((s, p) => s + p.kg * 2, 0);
  return { perSide: out, actual: Math.round(actual * 100) / 100 };
}

export function openFitnessCalcModal(initialTab = '1rm', bestWalk = null, ctx) {
  let tab = initialTab;
  let rmKg = 60,
    rmReps = 8;
  let barTarget = 80,
    barWeight = 20;
  let raceDist = bestWalk && +bestWalk.distance >= 1 ? Math.round(+bestWalk.distance * 100) / 100 : 5;
  let raceMin = bestWalk && +bestWalk.duration >= 120 ? Math.round(+bestWalk.duration / 60) : 28;

  const o = document.createElement('div');
  o.className = 'ov';

  const draw = () => {
    let body = '';
    if (tab === '1rm') {
      const epley = rmReps <= 1 ? rmKg : rmKg * (1 + rmReps / 30);
      const brzycki = rmReps <= 1 ? rmKg : rmKg * (36 / Math.max(1, 37 - rmReps));
      const est = Math.round((epley + brzycki) / 2);
      const zones = [
        { pct: 100, reps: '1 rep', lbl: 'Sức mạnh tối đa' },
        { pct: 90, reps: '3–4 reps', lbl: 'Tăng lực cực đại' },
        { pct: 80, reps: '7–8 reps', lbl: 'Tăng cơ + sức mạnh' },
        { pct: 70, reps: '11–12 reps', lbl: 'Phát triển cơ' },
        { pct: 60, reps: '15–18 reps', lbl: 'Sức bền cơ bắp' },
      ];
      body = `
        <div class="sf-grid-2">
          <div><label class="fld-lbl">Mức tạ nâng (kg)</label><input id="c-rm-kg" type="number" step="0.5" min="1" value="${rmKg}"></div>
          <div><label class="fld-lbl">Số lần (Reps)</label><input id="c-rm-reps" type="number" min="1" max="30" value="${rmReps}"></div>
        </div>
        <div style="text-align:center;background:rgba(56,189,248,0.1);border:1px solid rgba(56,189,248,0.3);border-radius:16px;padding:12px;margin-bottom:12px">
          <div class="t-xs t-muted">ƯỚC TÍNH MỨC TẠ TỐI ĐA (1RM)</div>
          <div style="font-size:34px;font-weight:900;color:var(--blue)">${est} kg</div>
        </div>
        ${zones
          .map(
            (z) => `<div class="gym-ex-row" style="padding:6px 0">
              <span><b>${z.pct}%</b> · ${z.lbl} (${z.reps})</span>
              <b style="color:var(--green)">${Math.round((est * z.pct) / 100)} kg</b>
            </div>`
          )
          .join('')}
      `;
    } else if (tab === 'plates') {
      const res = calcPlatesPerSide(barTarget, barWeight);
      const halfVisual = res.perSide
        .map(
          (p) =>
            `<div style="width:14px;height:${p.h}px;background:${p.col};border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:8px;font-weight:900;color:${p.kg === 5 ? '#080c14' : '#fff'};writing-mode:vertical-rl">${p.kg}</div>`
        )
        .join('');
      const summary = Object.entries(
        res.perSide.reduce((m, p) => {
          m[p.kg] = (m[p.kg] || 0) + 1;
          return m;
        }, {})
      )
        .map(([k, n]) => `${n}×${k}kg`)
        .join(' + ');

      body = `
        <div class="sf-grid-2">
          <div><label class="fld-lbl">Tổng tạ mục tiêu (kg)</label><input id="c-pl-t" type="number" step="2.5" min="20" value="${barTarget}"></div>
          <div><label class="fld-lbl">Thanh đòn (kg)</label>
            <select id="c-pl-b">
              <option value="20" ${barWeight === 20 ? 'selected' : ''}>20 kg (Chuẩn nam)</option>
              <option value="15" ${barWeight === 15 ? 'selected' : ''}>15 kg (Chuẩn nữ)</option>
              <option value="10" ${barWeight === 10 ? 'selected' : ''}>10 kg (Thanh ngắn)</option>
            </select>
          </div>
        </div>
        <div class="barbell-stage">
          <div class="barbell-plates left">${halfVisual}</div>
          <div class="barbell-shaft"><span>${res.actual} kg</span></div>
          <div class="barbell-plates">${halfVisual}</div>
        </div>
        <div class="t-xs" style="text-align:center;color:#bae6fd;font-weight:700;margin-top:8px">
          Mỗi bên thanh đòn cần gắn: <b>${summary || 'Chỉ thanh đòn (0 đĩa)'}</b>
        </div>
      `;
    } else {
      const baseSec = Math.max(60, raceMin * 60);
      const baseDist = Math.max(0.5, raceDist);
      const pred = (dKm) => Math.round(baseSec * Math.pow(dKm / baseDist, 1.06));
      const rows = [
        { lbl: '5K (5 km)', km: 5 },
        { lbl: '10K (10 km)', km: 10 },
        { lbl: 'Half Marathon (21.1 km)', km: 21.0975 },
        { lbl: 'Full Marathon (42.2 km)', km: 42.195 },
      ];
      body = `
        <div class="sf-grid-2">
          <div><label class="fld-lbl">Quãng đường đã chạy (km)</label><input id="c-rc-d" type="number" step="0.1" min="0.5" value="${raceDist}"></div>
          <div><label class="fld-lbl">Thời gian (phút)</label><input id="c-rc-m" type="number" step="1" min="1" value="${raceMin}"></div>
        </div>
        <div class="t-xs t-muted" style="margin-bottom:10px">Pace hiện tại: <b style="color:var(--blue)">${formatPace(Math.round(baseSec / baseDist))} /km</b> · Công thức dự đoán Riegel</div>
        ${rows
          .map((r) => {
            const tSec = pred(r.km);
            return `<div class="gym-ex-row" style="padding:8px 0">
              <span><b>${r.lbl}</b><br><small class="t-muted">Pace ~${formatPace(Math.round(tSec / r.km))}/km</small></span>
              <b style="color:var(--green);font-size:15px">${formatDuration(tSec)}</b>
            </div>`;
          })
          .join('')}
      `;
    }

    o.innerHTML = `<div class="cb" style="max-width:400px">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
        <b style="font-size:17px">🧮 Công cụ tính toán tập luyện</b>
        <button id="fc-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
      </div>
      <div class="tabs" style="margin-bottom:14px">
        <button data-fct="1rm" class="${tab === '1rm' ? 'on' : ''}">1RM Tạ</button>
        <button data-fct="plates" class="${tab === 'plates' ? 'on' : ''}">Xếp đĩa tạ</button>
        <button data-fct="race" class="${tab === 'race' ? 'on' : ''}">Dự đoán 5K/21K</button>
      </div>
      ${body}
    </div>`;

    o.querySelector('#fc-x').onclick = () => ctx.backOverlay('fcalc');
    o.querySelectorAll('[data-fct]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        tab = b.dataset.fct;
        draw();
      })
    );
    o.querySelector('#c-rm-kg')?.addEventListener('change', (e) => {
      rmKg = Math.max(1, +e.target.value || 60);
      draw();
    });
    o.querySelector('#c-rm-reps')?.addEventListener('change', (e) => {
      rmReps = Math.max(1, Math.min(30, +e.target.value || 8));
      draw();
    });
    o.querySelector('#c-pl-t')?.addEventListener('change', (e) => {
      barTarget = Math.max(barWeight, +e.target.value || 60);
      draw();
    });
    o.querySelector('#c-pl-b')?.addEventListener('change', (e) => {
      barWeight = +e.target.value || 20;
      draw();
    });
    o.querySelector('#c-rc-d')?.addEventListener('change', (e) => {
      raceDist = Math.max(0.5, +e.target.value || 5);
      draw();
    });
    o.querySelector('#c-rc-m')?.addEventListener('change', (e) => {
      raceMin = Math.max(1, +e.target.value || 25);
      draw();
    });
  };

  ctx.pushOverlay('fcalc', () => o.remove());
  document.body.appendChild(o);
  o.onclick = (e) => {
    if (e.target === o) ctx.backOverlay('fcalc');
  };
  draw();
}
