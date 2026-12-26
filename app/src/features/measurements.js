// Body Tape Measurements Tracker + Automatic US Navy Body Fat % Estimation

export function estimateBodyFatNavy(gender, heightCm, waistCm, neckCm, hipsCm) {
  const h = +heightCm,
    w = +waistCm,
    n = +neckCm,
    hp = +hipsCm;
  if (!(h > 100) || !(w > 40) || !(n > 20)) return null;
  try {
    if (gender === 'Nữ') {
      if (!(hp > 50) || w + hp - n <= 0) return null;
      const bf = 495 / (1.29579 - 0.35004 * Math.log10(w + hp - n) + 0.221 * Math.log10(h)) - 450;
      return bf > 4 && bf < 60 ? Math.round(bf * 10) / 10 : null;
    }
    if (w - n <= 0) return null;
    const bf = 495 / (1.0324 - 0.19077 * Math.log10(w - n) + 0.15456 * Math.log10(h)) - 450;
    return bf > 3 && bf < 55 ? Math.round(bf * 10) / 10 : null;
  } catch (e) {
    return null;
  }
}

export function renderMeasurementsCardHtml(measurements, latestBody, me, esc) {
  const list = measurements || [];
  const cur = list[0] || null;
  const prev = list[1] || null;

  const tile = (label, key, unit = 'cm') => {
    const v = cur?.[key];
    const pv = prev?.[key];
    let delta = '';
    if (v != null && pv != null) {
      const d = +(v - pv).toFixed(1);
      if (d !== 0) {
        const goodDown = key === 'waist' || key === 'body_fat';
        const col = (goodDown ? d < 0 : d > 0) ? 'var(--green)' : 'var(--amber)';
        delta = `<span style="color:${col};font-size:10.5px;font-weight:800">${d > 0 ? '+' : ''}${d}</span>`;
      }
    }
    return `<div class="meas-tile">
      <small>${label}</small>
      <b>${v != null ? v : '–'}<span>${v != null ? unit : ''}</span></b>
      ${delta || '<span style="font-size:10.5px;color:var(--muted)">—</span>'}
    </div>`;
  };

  return `<div class="sf-card">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
      <div>
        <b>📏 Số đo vòng cơ thể</b>
        <div class="t-muted t-xs">${cur ? `Đo gần nhất: ${cur.date.split('-').reverse().join('/')}` : 'Theo dõi eo, ngực, tay, đùi & % mỡ cơ thể'}</div>
      </div>
      <button class="btn-soft" id="btn-add-meas" style="padding:6px 11px;font-size:12px">+ Đo mới</button>
    </div>
    <div class="sf-grid-3" style="gap:8px">
      ${tile('Vòng eo', 'waist')}
      ${tile('Vòng ngực', 'chest')}
      ${tile('Bắp tay', 'arms')}
      ${tile('Vòng hông', 'hips')}
      ${tile('Vòng đùi', 'thighs')}
      ${tile('% Mỡ', 'body_fat', '%')}
    </div>
  </div>`;
}

export function openAddMeasurementModal(latest, latestBody, me, onSave, ctx) {
  const m = latest || {};
  const hCm = latestBody?.height || 170;
  const o = document.createElement('div');
  o.className = 'ov';
  o.innerHTML = `<div class="cb">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
      <b style="font-size:17px">📏 Ghi số đo cơ thể (cm)</b>
      <button id="ms-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
    </div>
    <div class="sf-grid-2">
      <div><label class="fld-lbl">Vòng eo (cm)</label><input id="ms-waist" type="number" step="0.1" value="${m.waist || ''}" placeholder="VD: 78"></div>
      <div><label class="fld-lbl">Vòng cổ (cm)</label><input id="ms-neck" type="number" step="0.1" value="${m.neck || ''}" placeholder="Tính % mỡ"></div>
    </div>
    <div class="sf-grid-2">
      <div><label class="fld-lbl">Vòng ngực (cm)</label><input id="ms-chest" type="number" step="0.1" value="${m.chest || ''}" placeholder="VD: 95"></div>
      <div><label class="fld-lbl">Vòng hông (cm)</label><input id="ms-hips" type="number" step="0.1" value="${m.hips || ''}" placeholder="VD: 94"></div>
    </div>
    <div class="sf-grid-2">
      <div><label class="fld-lbl">Bắp tay (cm)</label><input id="ms-arms" type="number" step="0.1" value="${m.arms || ''}" placeholder="VD: 34"></div>
      <div><label class="fld-lbl">Vòng đùi (cm)</label><input id="ms-thighs" type="number" step="0.1" value="${m.thighs || ''}" placeholder="VD: 55"></div>
    </div>
    <div id="ms-bf-box" class="t-xs" style="background:rgba(56,189,248,0.1);border-radius:12px;padding:8px 12px;color:#bae6fd;margin-bottom:12px">
      Nhập vòng eo + vòng cổ${me?.gender === 'Nữ' ? ' + vòng hông' : ''} để tự ước tính % Mỡ (US Navy, chiều cao ${hCm}cm).
    </div>
    <div class="sf-grid-2">
      <button id="ms-no">Huỷ</button>
      <button class="btn-primary" id="ms-ok">Lưu số đo</button>
    </div>
  </div>`;

  ctx.pushOverlay('ms', () => o.remove());
  document.body.appendChild(o);

  const calcBf = () => {
    const bf = estimateBodyFatNavy(
      me?.gender,
      hCm,
      o.querySelector('#ms-waist').value,
      o.querySelector('#ms-neck').value,
      o.querySelector('#ms-hips').value
    );
    const box = o.querySelector('#ms-bf-box');
    if (bf != null) box.innerHTML = `✨ Ước tính tỷ lệ mỡ cơ thể (US Navy): <b style="color:var(--green)">${bf}%</b>`;
    else box.textContent = `Nhập vòng eo + vòng cổ${me?.gender === 'Nữ' ? ' + vòng hông' : ''} để tự ước tính % Mỡ (chiều cao ${hCm}cm).`;
    return bf;
  };
  ['#ms-waist', '#ms-neck', '#ms-hips'].forEach((id) => o.querySelector(id).addEventListener('input', calcBf));
  calcBf();

  o.querySelector('#ms-x').onclick = () => ctx.backOverlay('ms');
  o.querySelector('#ms-no').onclick = () => ctx.backOverlay('ms');
  o.querySelector('#ms-ok').onclick = async (e) => {
    e.currentTarget.disabled = true;
    try {
      const bf = calcBf();
      await onSave({
        waist: +o.querySelector('#ms-waist').value || null,
        neck: +o.querySelector('#ms-neck').value || null,
        chest: +o.querySelector('#ms-chest').value || null,
        hips: +o.querySelector('#ms-hips').value || null,
        arms: +o.querySelector('#ms-arms').value || null,
        thighs: +o.querySelector('#ms-thighs').value || null,
        body_fat: bf,
      });
      ctx.backOverlay('ms');
    } catch (err) {
      alert(err.message || err);
      e.currentTarget.disabled = false;
    }
  };
}
