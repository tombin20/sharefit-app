// Guided Post-Workout 5-Min Stretch Timer & Box Breathing (4-4-4-4) Cooldown
import { hapticLight, hapticSuccess, playChime, speakVN } from '../services/haptics.js';

const STRETCHES = [
  { name: 'Giãn gân kheo (Hamstring)', desc: 'Ngồi duỗi chân, vươn tay chạm mũi chân nhẹ nhàng, giữ lưng thẳng.', sec: 35, ic: '🦵' },
  { name: 'Giãn cơ đùi trước (Quad)', desc: 'Đứng kéo gót chân chạm mông, giữ đầu gối sát nhau, đổi bên giữa chừng.', sec: 40, ic: '🏃' },
  { name: 'Mở ngực & vai trước', desc: 'Đan tay sau lưng, ưỡn ngực mở vai và hít thở sâu đều.', sec: 30, ic: '🙆' },
  { name: 'Tư thế em bé giãn lưng dưới', desc: 'Quỳ gối, vươn dài hai tay về phía trước thả lỏng cột sống.', sec: 40, ic: '🧘' },
  { name: 'Giãn bắp chân (Calf)', desc: 'Chống tay vào tường, bước một chân ra sau ép sát gót chân xuống sàn.', sec: 35, ic: '🦶' },
  { name: 'Thả lỏng cổ & vai gáy', desc: 'Nghiêng nhẹ đầu sang từng bên, thả lỏng hoàn toàn hai bờ vai.', sec: 30, ic: '✨' },
];

export function openRecoveryModal(ctx) {
  let tab = 'stretch';
  let idx = 0;
  let rem = STRETCHES[0].sec;
  let running = false;
  let intId = null;

  // Box Breathing state (4s inhale, 4s hold, 4s exhale, 4s hold)
  const PHASES = [
    { lbl: 'Hít vào sâu', col: '#38bdf8', scale: 1.28 },
    { lbl: 'Giữ hơi thở', col: '#a78bfa', scale: 1.28 },
    { lbl: 'Thở ra chậm', col: '#34d399', scale: 0.82 },
    { lbl: 'Thả lỏng nghỉ', col: '#64748b', scale: 0.82 },
  ];
  let brPhase = 0;
  let brSec = 4;
  let brRun = false;

  const o = document.createElement('div');
  o.className = 'ov';

  const stopTimers = () => {
    clearInterval(intId);
    intId = null;
    running = false;
    brRun = false;
  };

  const draw = () => {
    let body = '';
    if (tab === 'stretch') {
      const cur = STRETCHES[idx];
      const pct = Math.max(0, Math.min(100, (rem / cur.sec) * 100));
      const R = 60,
        C = 2 * Math.PI * R;
      body = `
        <div style="text-align:center">
          <div class="t-xs" style="color:var(--blue);font-weight:800;margin-bottom:4px">ĐỘNG TÁC ${idx + 1} / ${STRETCHES.length}</div>
          <div style="font-size:38px;margin:2px 0">${cur.ic}</div>
          <b style="font-size:17px;color:#fff;display:block;margin-bottom:4px">${cur.name}</b>
          <p class="t-muted t-xs" style="margin:0 0 12px;min-height:34px">${cur.desc}</p>
          <div style="position:relative;width:146px;height:146px;margin:0 auto 14px">
            <svg viewBox="0 0 146 146" width="146" height="146" style="transform:rotate(-90deg)">
              <circle cx="73" cy="73" r="${R}" fill="none" stroke="rgba(148,163,184,0.15)" stroke-width="9"/>
              <circle cx="73" cy="73" r="${R}" fill="none" stroke="#34d399" stroke-width="9" stroke-linecap="round" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - pct / 100)).toFixed(1)}" style="transition:stroke-dashoffset 0.35s linear"/>
            </svg>
            <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center">
              <b style="font-size:34px;font-weight:900">${rem}s</b>
            </div>
          </div>
          <div class="sf-grid-3" style="gap:8px">
            <button id="st-prev">‹ Trước</button>
            <button class="btn-primary" id="st-go">${running ? 'Tạm dừng' : 'Bắt đầu'}</button>
            <button id="st-next">Tiếp ›</button>
          </div>
        </div>
      `;
    } else {
      const ph = PHASES[brPhase];
      body = `
        <div style="text-align:center;padding:8px 0">
          <div class="t-xs t-muted" style="margin-bottom:18px">Kỹ thuật Box Breathing 4–4–4–4 giúp hạ nhịp tim và giảm căng thẳng sau khi tập</div>
          <div class="breath-orb" style="transform:scale(${brRun ? ph.scale : 1});border-color:${ph.col};box-shadow:0 0 32px ${ph.col}55">
            <b style="font-size:28px;color:#fff">${brSec}s</b>
            <small style="font-size:12px;color:${ph.col};font-weight:800">${brRun ? ph.lbl : 'Sẵn sàng'}</small>
          </div>
          <button class="btn-primary btn-full" id="br-go" style="margin-top:26px">${brRun ? 'Dừng bài thở' : 'Bắt đầu thở thư giãn'}</button>
        </div>
      `;
    }

    o.innerHTML = `<div class="cb">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
        <b style="font-size:17px">🧘 Giãn cơ &amp; Hạ nhiệt</b>
        <button id="rc-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
      </div>
      <div class="tabs" style="margin-bottom:14px">
        <button data-rct="stretch" class="${tab === 'stretch' ? 'on' : ''}">Giãn cơ 5p</button>
        <button data-rct="breath" class="${tab === 'breath' ? 'on' : ''}">Thở 4-4-4-4</button>
      </div>
      ${body}
    </div>`;

    o.querySelector('#rc-x').onclick = () => ctx.backOverlay('rcov');
    o.querySelectorAll('[data-rct]').forEach((b) =>
      b.addEventListener('click', () => {
        stopTimers();
        tab = b.dataset.rct;
        draw();
      })
    );

    o.querySelector('#st-prev')?.addEventListener('click', () => {
      stopTimers();
      idx = (idx - 1 + STRETCHES.length) % STRETCHES.length;
      rem = STRETCHES[idx].sec;
      draw();
    });
    o.querySelector('#st-next')?.addEventListener('click', () => {
      stopTimers();
      idx = (idx + 1) % STRETCHES.length;
      rem = STRETCHES[idx].sec;
      draw();
    });
    o.querySelector('#st-go')?.addEventListener('click', () => {
      hapticLight();
      if (running) {
        stopTimers();
        draw();
        return;
      }
      running = true;
      speakVN(`Bắt đầu ${STRETCHES[idx].name}`);
      intId = setInterval(() => {
        rem--;
        if (rem <= 0) {
          playChime();
          hapticSuccess();
          if (idx + 1 < STRETCHES.length) {
            idx++;
            rem = STRETCHES[idx].sec;
            speakVN(`Chuyển sang ${STRETCHES[idx].name}`);
          } else {
            stopTimers();
            ctx.toast('🎉 Tuyệt vời! Bạn đã hoàn thành giãn cơ hạ nhiệt!');
          }
        }
        if (o.isConnected) draw();
      }, 1000);
      draw();
    });

    o.querySelector('#br-go')?.addEventListener('click', () => {
      hapticLight();
      if (brRun) {
        stopTimers();
        brPhase = 0;
        brSec = 4;
        draw();
        return;
      }
      brRun = true;
      brPhase = 0;
      brSec = 4;
      intId = setInterval(() => {
        brSec--;
        if (brSec <= 0) {
          brPhase = (brPhase + 1) % 4;
          brSec = 4;
          hapticLight();
        }
        if (o.isConnected) draw();
      }, 1000);
      draw();
    });
  };

  ctx.pushOverlay('rcov', () => {
    stopTimers();
    o.remove();
  });
  document.body.appendChild(o);
  o.onclick = (e) => {
    if (e.target === o) ctx.backOverlay('rcov');
  };
  draw();
}
