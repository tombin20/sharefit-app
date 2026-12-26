// Interactive Body Weight & BMI Chart + 2-Point Comparison + PNG Export
import { getCachedMediaUrlSync } from '../storage/db.js';

const FB = ['#4da3ff', '#ff7a59', '#34d399', '#f5c542', '#c77dff', '#ff5d8f', '#5ce1e6'];
const hsh = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

export function userColor(u) {
  return FB[hsh(u?.id || '0') % FB.length];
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

export function renderChartHtml(S, ctx) {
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
    `<div class="tabs" style="margin:10px 0 6px">` +
    Object.keys(RL)
      .map((rg) => `<button style="font-size:12px;padding:8px 2px" class="${S.rg == rg ? 'on' : ''}" data-rg="${rg}">${RL[rg]}</button>`)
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
    return { u, c: userColor(u), line, vis, last: vis[vis.length - 1] };
  });

  const others = d.users.filter((u) => u.id !== d.me);
  const allOn = others.length > 0 && others.every(on);
  const lg =
    (others.length
      ? `<span data-togall="1" style="border:1px solid #7d8798;cursor:pointer;opacity:${allOn ? 1 : 0.55}">${allOn ? '✓ ' : ''}Tất cả</span>`
      : '') +
    ser
      .map((e, i) => {
        const df = e.line.length > 1 ? e.last.y - e.line[0].y : null;
        const me = e.u.id === d.me;
        const o = on(e.u);
        return `<span ${me ? '' : `data-togu="${i}"`} style="border:1px ${o ? 'solid' : 'dashed'} ${e.c};opacity:${o ? 1 : 0.45};cursor:${me ? 'default' : 'pointer'}"><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${o ? e.c : 'transparent'};border:1px solid ${e.c};margin-right:6px"></i>${ctx.esc(e.u.name)} ${e.last ? fm(e.last.y) : '—'}${df != null && Math.abs(df) >= 0.05 ? ` <small class="m">(${df > 0 ? '+' : '−'}${Math.abs(df).toFixed(1)})</small>` : ''}</span>`;
      })
      .join('');

  const shown = ser.filter((e) => on(e.u));
  const ys = shown.flatMap((s) => s.line.map((p) => p.y));
  const tbf = (hint) =>
    `<div class="ctb"><button class="${S.cmp ? 'on' : ''}" id="ch-cmp-btn">⇄ So sánh 2 điểm</button>${ys.length ? '<button id="ch-share-btn">↓ Lưu ảnh</button>' : ''}</div>` +
    (S.cmp ? `<div class="m xs" style="margin:0 2px 8px">${hint}</div>` : '');

  if (!ys.length) return rt + tbf('Chưa có điểm nào để chọn') + '<p class="m sm">Chưa có dữ liệu trong khoảng thời gian này.</p><div class="lg">' + lg + '</div>';

  let lo = Math.min(...ys),
    hi = Math.max(...ys);
  const ms = met === 'w' ? 2 : 1;
  if (hi - lo < ms) {
    const c = (hi + lo) / 2;
    lo = c - ms / 2;
    hi = c + ms / 2;
  }
  const pad = (hi - lo) * 0.12;
  lo -= pad;
  hi += pad;
  const st = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((s) => s >= (hi - lo) / 4) || 100;
  const y0 = Math.floor(lo / st) * st,
    y1 = Math.ceil(hi / st) * st,
    dc = st < 1 ? 1 : 0;

  const W = 340,
    H = 240,
    L = 44,
    R = 20,
    T = 16,
    B = 30,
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

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">`;
  for (let k = 0; y0 + k * st <= y1 + 1e-9; k++) {
    const y = y0 + k * st;
    svg += `<line x1="${L}" x2="${W - R}" y1="${Y(y)}" y2="${Y(y)}" stroke="rgba(255,255,255,0.07)"/><text x="${L - 6}" y="${Y(y) + 3.5}" fill="#7e8aa1" font-size="10" text-anchor="end">${y.toFixed(dc)}</text>`;
  }
  const nt = S.rg == 7 ? 7 : 4;
  for (let i = 0; i <= nt; i++) {
    const t = x0 + Math.round((i * S.rg) / nt) * DAY;
    svg += `<line x1="${X(t)}" x2="${X(t)}" y1="${T}" y2="${H - B}" stroke="rgba(255,255,255,0.04)"/><text x="${X(t)}" y="${H - 10}" fill="#7e8aa1" font-size="10" text-anchor="middle">${ft(t)}</text>`;
  }
  svg += `<line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" stroke="#2b3547"/><line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="#2b3547"/>`;

  const od = [...shown].sort((a, b) => (a.u.id === d.me) - (b.u.id === d.me));
  const rd = S.rg <= 30 ? 3.5 : 2.3;
  const hr = S.rg <= 30 ? 11 : 7;

  for (const e of od) {
    if (e.line.length > 1) {
      svg += `<polyline fill="none" stroke="${e.c}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" points="${e.line.map((p) => X(p.t).toFixed(1) + ',' + Y(p.y).toFixed(1)).join(' ')}"/>`;
    }
    e.vis.forEach((p) => {
      const idx =
        S.cp.push({
          n: e.u.name,
          d: fl(p.t),
          v: (met === 'w' ? '' : 'BMI ') + fm(p.y),
          c: e.c,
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
    cmpL = null,
    cmpc = '#f4f7fc';
  if (A || Bp) {
    const mk = (o, n) =>
      o
        ? `<circle cx="${X(o.p.t)}" cy="${Y(o.p.y)}" r="10.5" fill="none" stroke="#fff" stroke-width="1.8"/><text x="${X(o.p.t)}" y="${Y(o.p.y) - 14}" fill="#fff" font-size="9" font-weight="700" text-anchor="middle">${n}</text>`
        : '';
    svg += `<g pointer-events="none">${A && Bp ? `<line x1="${X(A.p.t)}" y1="${Y(A.p.y)}" x2="${X(Bp.p.t)}" y2="${Y(Bp.p.y)}" stroke="#fff" stroke-opacity=".75" stroke-width="1.6" stroke-dasharray="5 4"/>` : ''}${mk(A, 1)}${mk(Bp, 2)}</g>`;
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
    cmpc = a.e.c;
    cmpL = [a.e.u.name, l1, l2, l3];
    cmpHtml = `<div class="cmpb"><div style="color:${a.e.c};font-weight:700">${ctx.esc(a.e.u.name)}</div><div class="m sm">${l1}</div><div>${l2}</div><div class="cmpd">${l3}</div></div>`;
  }
  svg += '</svg>';

  const avs = od
    .filter((e) => e.tdi != null)
    .map((e) => {
      const p = e.last;
      S.cav.push({ px: X(p.t), py: Y(p.y), c: e.c, url: getCachedMediaUrlSync(e.u.avatar, true), name: e.u.name });
      return `<div class="cav" data-chpt="${e.tdi}" style="left:${((X(p.t) / W) * 100).toFixed(2)}%;top:${((Y(p.y) / H) * 100).toFixed(2)}%;border-color:${e.c}">${ctx.avatarHtml(e.u, 22)}</div>`;
    })
    .join('');

  S.exp = {
    title: 'ShareFit · ' + (met === 'w' ? 'Cân nặng (kg)' : 'Chỉ số BMI') + ' · ' + RL[S.rg],
    today: fl(tdy),
    legend: shown.map((e) => {
      const k = ctx.stats(e.u.id);
      return { c: e.c, name: e.u.name, val: e.last ? fm(e.last.y) : '—', url: getCachedMediaUrlSync(e.u.avatar, true), cur: k.cur, days: k.days };
    }),
    cmp: cmpL,
    cmpc,
  };

  const hint = A && Bp ? 'Chạm điểm khác để so sánh lại' : A ? 'Đã chọn điểm 1 — chạm điểm thứ 2 (cùng người)' : 'Chạm 2 điểm của cùng một người để xem chênh lệch';
  return rt + tbf(hint) + `<div class="chw" id="ch-wrap">${svg}${avs}</div>${cmpHtml}<div class="lg">${lg}</div>`;
}

export function bindChartEvents(S, ctx) {
  let chSel = -1;
  const wrap = document.getElementById('ch-wrap');

  const showTip = (idx) => {
    if (!wrap) return;
    wrap.querySelectorAll('.ctip,.cg').forEach((n) => n.remove());
    if (idx < 0 || idx === chSel) {
      chSel = -1;
      return;
    }
    chSel = idx;
    const p = (S.cp || [])[idx];
    if (!p) return;
    const sv = wrap.querySelector('svg');
    if (sv) {
      const NS = 'http://www.w3.org/2000/svg';
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'cg');
      g.setAttribute('pointer-events', 'none');
      [
        [p.px, p.py, p.px, p.by],
        [p.px, p.py, p.lx, p.py],
      ].forEach(([a, b, c, d]) => {
        const l = document.createElementNS(NS, 'line');
        l.setAttribute('x1', a);
        l.setAttribute('y1', b);
        l.setAttribute('x2', c);
        l.setAttribute('y2', d);
        l.setAttribute('stroke', p.c);
        l.setAttribute('stroke-width', '1.4');
        l.setAttribute('stroke-dasharray', '4 3');
        g.appendChild(l);
      });
      sv.appendChild(g);
    }
    const tip = document.createElement('div');
    tip.className = 'ctip';
    tip.style.left = p.x + '%';
    tip.style.top = p.y + '%';
    tip.style.borderColor = p.c;
    const tx = p.x < 22 ? '-12%' : p.x > 78 ? '-88%' : '-50%';
    const ty = p.y < 30 ? '18px' : 'calc(-100% - 12px)';
    tip.style.transform = `translate(${tx},${ty})`;
    tip.innerHTML = `<b style="color:${p.c}">${ctx.esc(p.n)}</b><br>${p.d} · <b>${p.v}</b>`;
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
  document.getElementById('ch-share-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const sv = document.querySelector('#ch-wrap svg');
    if (!sv || !S.exp) return;
    btn.disabled = true;
    btn.textContent = 'Đang lưu...';
    try {
      await exportChartPng(sv, S);
      ctx.toast('Đã lưu ảnh biểu đồ!');
    } catch (err) {
      alert('Không lưu được ảnh: ' + (err.message || err));
    }
    btn.disabled = false;
    btn.textContent = '↓ Lưu ảnh';
  });
}

async function exportChartPng(sv, S) {
  const E = S.exp,
    SW = 1000,
    P = 40,
    sc = SW / 340,
    SH = Math.round(240 * sc);
  const F = '"Be Vietnam Pro",system-ui,sans-serif';
  const loadImg = (url) =>
    new Promise((ok) => {
      if (!url) return ok(null);
      const i = new Image();
      i.crossOrigin = 'anonymous';
      i.onload = () => ok(i);
      i.onerror = () => ok(null);
      i.src = url;
    });
  const IM = {};
  for (const u of new Set([...(S.cav || []).map((a) => a.url), ...E.legend.map((l) => l.url)].filter(Boolean))) {
    IM[u] = await loadImg(u);
  }
  const Wc = SW + 2 * P,
    Hc = P + 70 + SH + 120 + (E.cmp ? 170 : 0);
  const cv = document.createElement('canvas');
  cv.width = Wc;
  cv.height = Hc;
  const g = cv.getContext('2d');
  g.fillStyle = '#060910';
  g.fillRect(0, 0, Wc, Hc);
  g.fillStyle = '#111724';
  rr(g, 16, 16, Wc - 32, Hc - 32, 28);
  g.fill();
  g.fillStyle = '#f4f7fc';
  g.font = '800 34px ' + F;
  g.fillText(E.title, P, P + 44);

  const cl = sv.cloneNode(true);
  cl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  cl.setAttribute('width', SW);
  cl.setAttribute('height', SH);
  cl.querySelectorAll('.cg').forEach((n) => n.remove());
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(cl)], { type: 'image/svg+xml;charset=utf-8' }));
  const im = await loadImg(url);
  if (im) g.drawImage(im, P, P + 66, SW, SH);
  URL.revokeObjectURL(url);

  for (const a of S.cav || []) {
    const x = P + a.px * sc,
      y = P + 66 + a.py * sc,
      r = 26;
    g.save();
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.clip();
    if (IM[a.url]) g.drawImage(IM[a.url], x - r, y - r, 2 * r, 2 * r);
    else {
      g.fillStyle = a.c;
      g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    g.restore();
    g.lineWidth = 4;
    g.strokeStyle = a.c;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.stroke();
  }

  g.fillStyle = '#7e8aa1';
  g.font = '600 22px ' + F;
  g.textAlign = 'right';
  g.fillText('ShareFit · ' + E.today, Wc - P, Hc - 34);
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'sharefit-bieu-do-' + E.today.split('/').reverse().join('-') + '.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
