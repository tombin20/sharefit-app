// Emerald Progression Chart (Screenshot 3 style) + 2-Point Compare + PNG Export

const PALETTE = ['#38bdf8', '#fbbf24', '#34d399', '#f472b6', '#a78bfa', '#fb923c'];
const PALETTE_LIGHT = ['#38bdf8', '#60a5fa', '#fbbf24', '#34d399', '#f472b6', '#a78bfa'];
const hsh = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

export function userColor(u, onDark = false) {
  const arr = onDark ? PALETTE : PALETTE_LIGHT;
  return arr[hsh(u?.id || '0') % arr.length];
}

export function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export function renderChartHtml(S, ctx, onHero = false) {
  S.cp = [];
  S.cav = [];
  S.exp = null;
  if (!S.sh) {
    try {
      S.sh = JSON.parse(localStorage.fsh || '{}');
    } catch (e) {
      S.sh = {};
    }
  }
  const d = ctx.data;
  const on = (u) => u.id === d.me || !!S.sh[u.id];
  const RL = { 7: '1 tuần', 30: '1 tháng', 90: '3 tháng', 180: '6 tháng', 365: '1 năm' };
  const rt =
    `<div class="tabs" style="margin:8px 0 6px">` +
    Object.keys(RL)
      .map((rg) => `<button style="font-size:11.5px;padding:7px 2px" class="${S.rg == rg ? 'on' : ''}" data-rg="${rg}">${RL[rg]}</button>`)
      .join('') +
    `</div>`;

  const pts = (u) => {
    const m = {};
    d.posts.filter((p) => p.user_id === u.id && p.weight).forEach((p) => (m[p.date] = { w: p.weight, h: p.height }));
    d.logs.filter((l) => l.user_id === u.id).forEach((l) => (m[l.date] = { w: l.weight, h: l.height }));
    return Object.keys(m)
      .sort()
      .map((dt) => ({ date: dt, weight: m[dt].w, height: m[dt].h }));
  };

  const met = S.met;
  const val = (p) => (met === 'w' ? p.weight : p.weight / (p.height / 100) ** 2);
  const fm = (y) => (met === 'w' ? y.toFixed(1) + ' kg' : y.toFixed(1));
  const unit = met === 'w' ? ' kg' : '';
  const DAY = 864e5;
  const tdy = Date.parse(d.today);

  const raw = d.users.map((u) => ({
    u,
    all: pts(u)
      .filter((p) => met === 'w' || p.height)
      .map((p) => ({ t: Date.parse(p.date), y: val(p) })),
  }));
  const first = Math.min(tdy, ...raw.filter((r) => r.all.length).map((r) => r.all[0].t));
  const x0 = Math.max(tdy - S.rg * DAY, first);
  const x1 = x0 + S.rg * DAY;

  const ser = raw.map(({ u, all }) => {
    const vis = all.filter((p) => p.t >= x0 && p.t <= x1);
    const bi = all.filter((p) => p.t < x0).pop();
    const ai = all.find((p) => p.t >= x0);
    const line = vis.slice();
    if (bi && ai && ai.t > x0) line.unshift({ t: x0, y: bi.y + ((ai.y - bi.y) * (x0 - bi.t)) / (ai.t - bi.t), edge: 1 });
    return { u, c: u.id === d.me && onHero ? '#ffffff' : userColor(u, onHero), lc: userColor(u, false), line, vis, last: vis[vis.length - 1] };
  });

  const others = d.users.filter((u) => u.id !== d.me);
  const allOn = others.length > 0 && others.every(on);
  const lg =
    (others.length
      ? `<span data-togall="1" style="border:1px solid #94a3b8;cursor:pointer;color:var(--ink);opacity:${allOn ? 1 : 0.6}">${allOn ? '✓ ' : ''}Tất cả</span>`
      : '') +
    ser
      .map((e, i) => {
        const df = e.line.length > 1 ? e.last.y - e.line[0].y : null;
        const me = e.u.id === d.me;
        const o = on(e.u);
        return `<span ${me ? '' : `data-togu="${i}"`} style="border:1.5px ${o ? 'solid' : 'dashed'} ${e.lc};color:var(--ink);opacity:${o ? 1 : 0.5};cursor:${me ? 'default' : 'pointer'}"><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${o ? e.lc : 'transparent'};border:1px solid ${e.lc};margin-right:6px"></i>${ctx.esc(e.u.name)} ${e.last ? fm(e.last.y) : '—'}${df != null && Math.abs(df) >= 0.05 ? ` <small class="t-muted">(${df > 0 ? '+' : '−'}${Math.abs(df).toFixed(1)})</small>` : ''}</span>`;
      })
      .join('');

  const shown = ser.filter((e) => on(e.u));
  const ys = shown.flatMap((s) => s.line.map((p) => p.y));
  const tbf = (hint) =>
    `<div class="ctb"><button class="${S.cmp ? 'on' : ''}" id="ch-cmp-btn">⇄ So sánh 2 điểm</button>${ys.length ? '<button id="ch-share-btn">↓ Lưu ảnh</button>' : ''}</div>` +
    (S.cmp ? `<div class="t-xs" style="opacity:.88;margin:0 2px 6px">${hint}</div>` : '');

  if (!ys.length) return rt + `<p class="t-sm" style="opacity:.85;text-align:center;padding:24px 0">Chưa có dữ liệu cân nặng trong khoảng này. Nhập chỉ số bên dưới để vẽ biểu đồ tiến trình!</p>` + (onHero ? '' : `<div class="lg">${lg}</div>`);

  const targetWeight = met === 'w' && d.goals?.target_weight ? +d.goals.target_weight : null;
  if (targetWeight) ys.push(targetWeight);
  let lo = Math.min(...ys),
    hi = Math.max(...ys);
  const ms = met === 'w' ? 2 : 1;
  if (hi - lo < ms) {
    const c = (hi + lo) / 2;
    lo = c - ms / 2;
    hi = c + ms / 2;
  }
  const pad = (hi - lo) * 0.14;
  lo -= pad;
  hi += pad;
  const st = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((s) => s >= (hi - lo) / 4) || 100;
  const y0 = Math.floor(lo / st) * st,
    y1 = Math.ceil(hi / st) * st,
    dc = st < 1 ? 1 : 0;

  const W = 340,
    H = 220,
    L = 42,
    R = 18,
    T = 16,
    B = 28,
    IN = 12;
  const X = (t) => L + IN + ((t - x0) / (x1 - x0)) * (W - L - R - IN);
  const Y = (y) => T + ((y1 - y) / (y1 - y0)) * (H - T - B);
  const p2 = (n) => String(n).padStart(2, '0');
  const fl = (t) => {
    const dt = new Date(t);
    return p2(dt.getUTCDate()) + '/' + p2(dt.getUTCMonth() + 1) + '/' + dt.getUTCFullYear();
  };
  const ft = (t) => {
    const dt = new Date(t);
    return p2(dt.getUTCDate()) + '/' + p2(dt.getUTCMonth() + 1) + (S.rg >= 180 ? '/' + String(dt.getUTCFullYear()).slice(2) : '');
  };

  const gridStroke = onHero ? 'rgba(255,255,255,0.16)' : 'rgba(15,39,28,0.08)';
  const axisTxt = onHero ? 'rgba(255,255,255,0.82)' : '#768e82';

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">`;
  for (let k = 0; y0 + k * st <= y1 + 1e-9; k++) {
    const y = y0 + k * st;
    svg += `<line x1="${L}" x2="${W - R}" y1="${Y(y)}" y2="${Y(y)}" stroke="${gridStroke}"/><text x="${L - 6}" y="${Y(y) + 3.5}" fill="${axisTxt}" font-size="10" text-anchor="end">${y.toFixed(dc)}</text>`;
  }
  const nt = S.rg == 7 ? 7 : 4;
  for (let i = 0; i <= nt; i++) {
    const t = x0 + Math.round((i * S.rg) / nt) * DAY;
    svg += `<text x="${X(t)}" y="${H - 8}" fill="${axisTxt}" font-size="10" text-anchor="middle">${ft(t)}</text>`;
  }
  if (targetWeight) {
    const ty = Y(targetWeight);
    svg += `<line x1="${L}" x2="${W - R}" y1="${ty}" y2="${ty}" stroke="#34d399" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${W - R}" y="${ty - 4}" fill="#34d399" font-size="9.5" font-weight="700" text-anchor="end">Mục tiêu ${targetWeight}kg</text>`;
  }

  const od = [...shown].sort((a, b) => (a.u.id === d.me) - (b.u.id === d.me));
  const rd = S.rg <= 30 ? 4 : 2.5;
  const hr = S.rg <= 30 ? 12 : 8;

  for (const e of od) {
    if (e.line.length > 1) {
      svg += `<polyline fill="none" stroke="${e.c}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" points="${e.line.map((p) => X(p.t).toFixed(1) + ',' + Y(p.y).toFixed(1)).join(' ')}"/>`;
    }
    e.vis.forEach((p) => {
      const idx =
        S.cp.push({
          n: e.u.name,
          d: fl(p.t),
          v: (met === 'w' ? '' : 'BMI ') + fm(p.y),
          c: e.lc,
          x: (X(p.t) / W) * 100,
          y: (Y(p.y) / H) * 100,
          px: X(p.t),
          py: Y(p.y),
          lx: L,
          by: H - B,
          uid: e.u.id,
          t: p.t,
        }) - 1;
      if (p === e.last) e.tdi = idx;
      svg += `<circle cx="${X(p.t)}" cy="${Y(p.y)}" r="${rd}" fill="${e.c}"/><circle cx="${X(p.t)}" cy="${Y(p.y)}" r="${hr}" fill="transparent" style="cursor:pointer" data-chpt="${idx}"/>`;
    });
  }

  const fa = (sel) => {
    const e = sel && shown.find((x) => x.u.id === sel.uid);
    const p = e && e.vis.find((q) => q.t === sel.t);
    return p ? { e, p } : null;
  };
  const A = S.cmp ? fa(S.cA) : null;
  const Bp = S.cmp ? fa(S.cB) : null;
  let cmpHtml = '',
    cmpL = null;
  if (A || Bp) {
    const mk = (o, n) =>
      o
        ? `<circle cx="${X(o.p.t)}" cy="${Y(o.p.y)}" r="10.5" fill="none" stroke="#fff" stroke-width="2"/><text x="${X(o.p.t)}" y="${Y(o.p.y) - 14}" fill="#fff" font-size="9.5" font-weight="800" text-anchor="middle">${n}</text>`
        : '';
    svg += `<g pointer-events="none">${A && Bp ? `<line x1="${X(A.p.t)}" y1="${Y(A.p.y)}" x2="${X(Bp.p.t)}" y2="${Y(Bp.p.y)}" stroke="#fff" stroke-opacity=".85" stroke-width="1.8" stroke-dasharray="5 4"/>` : ''}${mk(A, 1)}${mk(Bp, 2)}</g>`;
  }
  if (A && Bp) {
    const [a, b] = A.p.t < Bp.p.t ? [A, Bp] : [Bp, A];
    const diff = b.p.y - a.p.y,
      ab = Math.abs(diff),
      days = Math.round((b.p.t - a.p.t) / DAY);
    const dn = diff < -0.0499,
      up = diff > 0.0499;
    const bm = met === 'w' ? '' : 'BMI ';
    const l1 = `Từ ${fl(a.p.t)} đến ${fl(b.p.t)} (${days} ngày)`;
    const l2 = dn || up ? `Từ ${bm}${a.p.y.toFixed(1)}${unit} ${dn ? 'xuống' : 'lên'} ${b.p.y.toFixed(1)}${unit}` : `Giữ nguyên ${bm}${b.p.y.toFixed(1)}${unit}`;
    const l3 = (dn ? 'Giảm ' : up ? 'Tăng ' : 'Chênh lệch ') + `${ab.toFixed(1)}${unit}` + (days > 1 && (dn || up) ? ` (≈ ${(ab / days).toFixed(2)}${unit}/ngày)` : '');
    cmpL = [a.e.u.name, l1, l2, l3];
    cmpHtml = `<div class="cmpb"><div style="color:var(--green-deep);font-weight:800">${ctx.esc(a.e.u.name)}</div><div class="t-muted t-xs">${l1}</div><div class="t-sm">${l2}</div><div class="cmpd">${l3}</div></div>`;
  }
  svg += '</svg>';

  const avs = od
    .filter((e) => e.tdi != null)
    .map((e) => {
      const p = e.last;
      S.cav.push({ px: X(p.t), py: Y(p.y), c: e.lc, url: e.u.avatar || '', name: e.u.name });
      return `<div class="cav" data-chpt="${e.tdi}" style="left:${((X(p.t) / W) * 100).toFixed(2)}%;top:${((Y(p.y) / H) * 100).toFixed(2)}%;border-color:${e.c}">${ctx.avatarHtml(e.u, 22)}</div>`;
    })
    .join('');

  S.exp = {
    title: 'ShareFit · ' + (met === 'w' ? 'Cân nặng (kg)' : 'Chỉ số BMI') + ' · ' + RL[S.rg],
    today: fl(tdy),
    cmp: cmpL,
  };

  const hint = A && Bp ? 'Chạm điểm khác để so sánh lại' : A ? 'Đã chọn điểm 1 — chạm điểm thứ 2 (cùng người)' : 'Chạm 2 điểm của cùng người để xem chênh lệch';
  return rt + `<div class="chw" id="ch-wrap">${svg}${avs}</div>` + (onHero ? '' : tbf(hint) + cmpHtml + `<div class="lg">${lg}</div>`);
}

export function renderChartFooterControls(S, ctx) {
  const d = ctx.data;
  if (!S.sh) {
    try {
      S.sh = JSON.parse(localStorage.fsh || '{}');
    } catch (e) {
      S.sh = {};
    }
  }
  const on = (u) => u.id === d.me || !!S.sh[u.id];
  const others = d.users.filter((u) => u.id !== d.me);
  const allOn = others.length > 0 && others.every(on);
  const lg =
    (others.length
      ? `<span data-togall="1" style="border:1px solid #94a3b8;cursor:pointer;color:var(--ink);opacity:${allOn ? 1 : 0.6}">${allOn ? '✓ ' : ''}Tất cả</span>`
      : '') +
    d.users
      .map((u, i) => {
        const me = u.id === d.me;
        const o = on(u);
        const c = userColor(u, false);
        return `<span ${me ? '' : `data-togu="${i}"`} style="border:1.5px ${o ? 'solid' : 'dashed'} ${c};color:var(--ink);opacity:${o ? 1 : 0.5};cursor:${me ? 'default' : 'pointer'}"><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${o ? c : 'transparent'};border:1px solid ${c};margin-right:6px"></i>${ctx.esc(u.name)}</span>`;
      })
      .join('');
  return `<div class="sf-card">
    <div class="ctb" style="margin-top:0">
      <button class="${S.cmp ? 'on' : ''}" id="ch-cmp-btn">⇄ So sánh 2 điểm</button>
      <button id="ch-share-btn">↓ Lưu ảnh biểu đồ</button>
    </div>
    ${S.cmp ? '<div class="t-muted t-xs" style="margin:4px 0 6px">Chạm vào 2 chấm trên biểu đồ phía trên để tính mức tăng/giảm.</div>' : ''}
    <div class="lg">${lg}</div>
  </div>`;
}

export function bindChartEvents(S, ctx) {
  let chSel = -1;
  const wrap = document.getElementById('ch-wrap');

  const showTip = (idx) => {
    if (!wrap) return;
    wrap.querySelectorAll('.ctip').forEach((n) => n.remove());
    if (idx < 0 || idx === chSel) {
      chSel = -1;
      return;
    }
    chSel = idx;
    const p = (S.cp || [])[idx];
    if (!p) return;
    const tip = document.createElement('div');
    tip.className = 'ctip';
    tip.style.left = p.x + '%';
    tip.style.top = p.y + '%';
    const tx = p.x < 22 ? '-12%' : p.x > 78 ? '-88%' : '-50%';
    const ty = p.y < 30 ? '18px' : 'calc(-100% - 12px)';
    tip.style.transform = `translate(${tx},${ty})`;
    tip.innerHTML = `<b>${ctx.esc(p.n)}</b><br>${p.d} · <b>${p.v}</b>`;
    wrap.appendChild(tip);
  };

  wrap?.addEventListener('click', (e) => {
    const pt = e.target.closest('[data-chpt]');
    if (!pt) {
      showTip(-1);
      return;
    }
    e.stopPropagation();
    const i = +pt.dataset.chpt;
    if (S.cmp) {
      const p = (S.cp || [])[i];
      if (!p) return;
      const sel = { uid: p.uid, t: p.t };
      if (!S.cA || S.cB) {
        S.cA = sel;
        S.cB = null;
      } else if (S.cA.uid !== sel.uid) S.cA = sel;
      else if (S.cA.t === sel.t) S.cA = null;
      else S.cB = sel;
      ctx.render(true);
    } else {
      showTip(i);
    }
  });

  document.querySelectorAll('[data-rg]').forEach((b) =>
    b.addEventListener('click', () => {
      S.rg = +b.dataset.rg;
      ctx.render(true);
    })
  );
  document.getElementById('ch-cmp-btn')?.addEventListener('click', () => {
    S.cmp = !S.cmp;
    S.cA = S.cB = null;
    ctx.render(true);
  });
  document.querySelector('[data-togall]')?.addEventListener('click', () => {
    const others = ctx.data.users.filter((u) => u.id !== ctx.data.me);
    const allOn = others.every((u) => S.sh[u.id]);
    others.forEach((u) => (S.sh[u.id] = !allOn));
    try {
      localStorage.fsh = JSON.stringify(S.sh);
    } catch (e) {}
    ctx.render(true);
  });
  document.querySelectorAll('[data-togu]').forEach((el) =>
    el.addEventListener('click', () => {
      const u = ctx.data.users[+el.dataset.togu];
      if (!u || u.id === ctx.data.me) return;
      S.sh[u.id] = !S.sh[u.id];
      try {
        localStorage.fsh = JSON.stringify(S.sh);
      } catch (e) {}
      ctx.render(true);
    })
  );
  document.getElementById('ch-share-btn')?.addEventListener('click', async () => {
    const sv = document.querySelector('#ch-wrap svg');
    if (!sv || !S.exp) return;
    try {
      const E = S.exp,
        SW = 1000,
        P = 44,
        SH = 650;
      const cv = document.createElement('canvas');
      cv.width = SW + 2 * P;
      cv.height = SH + 200;
      const g = cv.getContext('2d');
      const gr = g.createLinearGradient(0, 0, cv.width, cv.height);
      gr.addColorStop(0, '#0b182c');
      gr.addColorStop(1, '#080c14');
      g.fillStyle = gr;
      g.fillRect(0, 0, cv.width, cv.height);
      g.fillStyle = '#ffffff';
      g.font = '800 34px "Be Vietnam Pro",system-ui,sans-serif';
      g.fillText(E.title, P, 66);
      const cl = sv.cloneNode(true);
      cl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      cl.setAttribute('width', SW);
      cl.setAttribute('height', SH);
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(cl)], { type: 'image/svg+xml;charset=utf-8' }));
      const im = await new Promise((ok) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = () => ok(null);
        i.src = url;
      });
      if (im) g.drawImage(im, P, 92, SW, SH);
      URL.revokeObjectURL(url);
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.font = '600 22px "Be Vietnam Pro",system-ui,sans-serif';
      g.textAlign = 'right';
      g.fillText('ShareFit · ' + E.today, cv.width - P, cv.height - 32);
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'sharefit-bieu-do.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      ctx.toast('Đã lưu ảnh biểu đồ!');
    } catch (err) {
      alert('Không lưu được ảnh: ' + err);
    }
  });
}
