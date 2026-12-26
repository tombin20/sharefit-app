// Before & After Transformation Photo Slider + PNG Comparison Export
import { parseImgs } from '../services/sync.js';

export function openBeforeAfterModal(posts, ctx) {
  const withImg = (posts || [])
    .filter((p) => parseImgs(p).length > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);

  if (withImg.length < 2) {
    ctx.toast('Cần ít nhất 2 bài đăng có ảnh để so sánh Trước & Sau!');
    return;
  }

  let idxA = 0;
  let idxB = withImg.length - 1;
  let split = 50;

  const o = document.createElement('div');
  o.className = 'ov';
  const fd = (dt) => (dt || '').split('-').reverse().join('/');
  const fdShort = (dt) => {
    const p = (dt || '').split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}` : dt;
  };

  const draw = () => {
    const pA = withImg[idxA];
    const pB = withImg[idxB];
    const imgA = parseImgs(pA)[0];
    const imgB = parseImgs(pB)[0];

    o.innerHTML = `<div class="cb" style="max-width:410px">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
        <b style="font-size:17px">🪞 So sánh Trước &amp; Sau</b>
        <button id="ba-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
      </div>

      <div class="sf-grid-2" style="gap:8px;margin-bottom:10px">
        <div>
          <label class="fld-lbl" style="font-size:11px">Ảnh TRƯỚC</label>
          <select id="ba-sel-a" style="margin:0;padding:7px 9px;font-size:12px">
            ${withImg.map((p, i) => `<option value="${i}" ${i === idxA ? 'selected' : ''}>${fd(p.date)}${p.weight ? ` (${p.weight}kg)` : ''}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="fld-lbl" style="font-size:11px">Ảnh SAU</label>
          <select id="ba-sel-b" style="margin:0;padding:7px 9px;font-size:12px">
            ${withImg.map((p, i) => `<option value="${i}" ${i === idxB ? 'selected' : ''}>${fd(p.date)}${p.weight ? ` (${p.weight}kg)` : ''}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="ba-stage" id="ba-stage">
        <img class="ba-img" src="${ctx.esc(imgB)}" referrerpolicy="no-referrer">
        <div class="ba-clip" id="ba-clip" style="width:${split}%">
          <img class="ba-img" src="${ctx.esc(imgA)}" referrerpolicy="no-referrer">
        </div>
        <div class="ba-line" id="ba-line" style="left:${split}%"><span>⇄</span></div>
        <div class="ba-tag left">TRƯỚC · ${fdShort(pA.date)}${pA.weight ? ` · ${pA.weight}kg` : ''}</div>
        <div class="ba-tag right">SAU · ${fdShort(pB.date)}${pB.weight ? ` · ${pB.weight}kg` : ''}</div>
      </div>

      <input type="range" id="ba-rng" min="5" max="95" value="${split}" style="margin:12px 0 6px">
      <div class="t-xs t-muted" style="text-align:center">Kéo thanh trượt để so sánh sự thay đổi vóc dáng</div>
    </div>`;

    o.querySelector('#ba-x').onclick = () => ctx.backOverlay('bam');
    o.querySelector('#ba-sel-a').onchange = (e) => {
      idxA = +e.target.value;
      draw();
    };
    o.querySelector('#ba-sel-b').onchange = (e) => {
      idxB = +e.target.value;
      draw();
    };
    const rng = o.querySelector('#ba-rng');
    const clip = o.querySelector('#ba-clip');
    const line = o.querySelector('#ba-line');
    rng.oninput = () => {
      split = +rng.value;
      clip.style.width = split + '%';
      line.style.left = split + '%';
    };
  };

  ctx.pushOverlay('bam', () => o.remove());
  document.body.appendChild(o);
  o.onclick = (e) => {
    if (e.target === o) ctx.backOverlay('bam');
  };
  draw();
}
