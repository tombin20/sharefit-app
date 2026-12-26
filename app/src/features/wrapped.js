// Weekly Wrapped 1080px PNG Card + Old Wrapped Archive + Progress Timelapse Video
import { getCachedMediaUrlSync } from '../storage/db.js';
import { parseImgs } from '../services/sync.js';
import { userColor, rr } from './charts.js';

export const WKD = 864e5;
export const wkD = (t) => new Date(t).toISOString().slice(0, 10);
export const wkDMY = (t) => wkD(t).split('-').reverse().join('/');
export const wkDM = (t) => wkDMY(t).slice(0, 5);

export const BADGE = (z) =>
  `<svg viewBox="0 0 64 64" width="${z}" height="${z}"><defs><linearGradient id="bgb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4da3ff"/><stop offset="1" stop-color="#7c5cff"/></linearGradient><linearGradient id="bgg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe08a"/><stop offset="1" stop-color="#f5a623"/></linearGradient></defs><circle cx="32" cy="32" r="32" fill="url(#bgb)"/><path d="M21 9h9l5 17-8 3z" fill="#e040fb"/><path d="M43 9h-9l-5 17 8 3z" fill="#f5a8ff"/><circle cx="32" cy="39" r="15" fill="url(#bgg)"/><circle cx="32" cy="39" r="11" fill="none" stroke="#c97a0a" stroke-width="1.5" opacity=".6"/><path d="M32 31.5l2.2 4.8 5.2.6-3.9 3.5 1.1 5.2-4.6-2.7-4.6 2.7 1.1-5.2-3.9-3.5 5.2-.6z" fill="#fff"/></svg>`;

export function wkRel() {
  const vn = Date.now() + 7 * 36e5;
  const d0 = Math.floor(vn / WKD) * WKD;
  let mon = d0 - ((new Date(d0).getUTCDay() + 6) % 7) * WKD;
  if (mon + 6 * 36e5 > vn) mon -= 7 * WKD;
  return mon;
}

export function wkPts(d, uid) {
  const m = {};
  d.posts.filter((p) => p.user_id === uid && p.weight).forEach((p) => (m[p.date] = +p.weight));
  d.logs.filter((l) => l.user_id === uid && l.weight).forEach((l) => (m[l.date] = +l.weight));
  return Object.keys(m)
    .sort()
    .map((dt) => ({ t: Date.parse(dt), y: m[dt] }));
}

export function wkStat(d, uid, s) {
  const e = s + 6 * WKD;
  const ds = [...Array(7)].map((_, i) => wkD(s + i * WKD));
  const mineP = d.posts.filter((p) => p.user_id === uid);
  const mineW = (d.walks || []).filter((w) => w.user_id === uid);
  const ps = mineP.filter((p) => ds.includes(p.date));
  const ws = mineW.filter((w) => ds.includes(w.date));
  const activeDates = new Set([...ps.map((p) => p.date), ...ws.map((w) => w.date)]);
  const prevDates = new Set([
    ...mineP.filter((p) => p.date >= wkD(s - 7 * WKD) && p.date < ds[0]).map((p) => p.date),
    ...mineW.filter((w) => w.date >= wkD(s - 7 * WKD) && w.date < ds[0]).map((w) => w.date),
  ]);
  const allDates = new Set([...mineP.map((p) => p.date), ...mineW.map((w) => w.date)]);
  let t = e,
    run = 0;
  if (!allDates.has(wkD(t))) t -= WKD;
  while (allDates.has(wkD(t))) {
    run++;
    t -= WKD;
  }
  const W = wkPts(d, uid);
  const inw = W.filter((p) => p.t >= s && p.t <= e);
  const bef = W.filter((p) => p.t >= s - 7 * WKD && p.t < s).pop();
  const a = bef || inw[0],
    b = inw[inw.length - 1],
    ok = !!(a && b && a.t !== b.t);
  const walkKm = ws.reduce((sum, w) => sum + (+w.distance || 0), 0);
  return {
    sess: activeDates.size,
    prevS: prevDates.size,
    posts: ps.length,
    photos: ps.reduce((n, p) => n + parseImgs(p).length, 0),
    walkKm,
    streak: run,
    w0: ok ? a.y : null,
    w1: b ? b.y : null,
    d: ok ? b.y - a.y : null,
    ps,
    activeDates,
  };
}

export function wkData(d, k0) {
  const me = d.me,
    rel = wkRel();
  const mine = [
    ...d.posts.filter((p) => p.user_id === me).map((p) => p.date),
    ...(d.walks || []).filter((w) => w.user_id === me).map((w) => w.date),
    ...d.logs.filter((l) => l.user_id === me).map((l) => l.date),
  ].sort();
  const maxK = mine.length ? Math.max(0, Math.floor((rel - WKD - Date.parse(mine[0])) / (7 * WKD))) : 0;
  const k = Math.min(Math.max(0, k0 || 0), maxK);
  const s = rel - 7 * WKD - k * 7 * WKD;
  const st = wkStat(d, me, s);
  const msg =
    st.sess >= 7
      ? 'Tuần hoàn hảo, không bỏ buổi nào! 🔥'
      : st.sess >= 5
        ? 'Một tuần thật chăm chỉ! 💪'
        : st.sess >= 3
          ? 'Giữ nhịp tập rất tốt! 👏'
          : st.sess >= 1
            ? 'Đã khởi động, tuần sau bứt phá nhé! ✨'
            : 'Tuần này nghỉ ngơi, tuần mới bắt đầu thôi! 🌱';
  const withImg = [...st.ps].sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);
  const pick = withImg.length <= 4 ? withImg : [0, 1, 2, 3].map((i) => withImg[Math.round((i * (withImg.length - 1)) / 3)]);
  return {
    k,
    maxK,
    s,
    e: s + 6 * WKD,
    at: s + 7 * WKD,
    st,
    u: d.users.find((u) => u.id === me) || { id: me, name: 'Bạn' },
    msg,
    thumbs: pick.map((p) => getCachedMediaUrlSync(parseImgs(p)[0], true)).filter(Boolean),
  };
}

const ldImg = (url) =>
  new Promise((ok) => {
    if (!url) return ok(null);
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => ok(i);
    i.onerror = () => ok(null);
    i.src = url;
  });

export async function openWrapped(d, k, ctx) {
  const o = document.createElement('div');
  o.className = 'wv';
  o.innerHTML = `<div class="wb">
    <div class="wsu"><button id="wv-x">✕</button><span>Weekly Wrapped</span></div>
    <div class="wim"><div class="m">Đang tạo Weekly Wrapped...</div></div>
    <div class="wfoot"><button class="wbtn p" id="wv-save" disabled>↓ Lưu ảnh</button></div>
  </div>`;
  document.body.appendChild(o);
  document.body.style.overflow = 'hidden';

  const cleanup = () => {
    o.remove();
    document.body.style.overflow = '';
  };
  ctx.pushOverlay('wv', cleanup);
  o.querySelector('#wv-x')?.addEventListener('click', () => ctx.backOverlay('wv'));

  if (k === 0) {
    try {
      localStorage.fswseen = String(wkData(d, 0).s);
    } catch (e) {}
  }

  try {
    const D = wkData(d, k);
    const st = D.st,
      u = D.u;
    const W = 1080,
      M = 56,
      CW = W - 2 * M,
      col = userColor(u);
    const F = '"Be Vietnam Pro",system-ui,sans-serif';
    const [avI, ...th] = await Promise.all([ldImg(getCachedMediaUrlSync(u.avatar, true)), ...D.thumbs.map(ldImg)]);
    const ths = th.filter(Boolean);
    const H = 1480 + (ths.length ? 250 : 0);
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d');

    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0e1a30');
    bg.addColorStop(0.4, '#070a10');
    bg.addColorStop(1, '#05070c');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    const card = (x, y, w, h, r) => {
      rr(g, x, y, w, h, r);
      g.fillStyle = '#111724';
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = '#1e2738';
      g.stroke();
    };
    const txt = (s, x, y, f, c, al = 'left') => {
      g.font = f + ' ' + F;
      g.fillStyle = c;
      g.textAlign = al;
      g.fillText(s, x, y);
    };

    // Header
    g.save();
    g.beginPath();
    g.arc(M + 48, 112, 48, 0, 7);
    g.clip();
    if (avI) g.drawImage(avI, M, 64, 96, 96);
    else {
      g.fillStyle = col;
      g.fillRect(M, 64, 96, 96);
      txt((u.name || '?')[0].toUpperCase(), M + 48, 128, '800 44px', '#fff', 'center');
    }
    g.restore();
    txt(u.name || 'Bạn', M + 120, 108, '800 42px', '#f4f7fc');
    txt(`Weekly Wrapped · ${wkDM(D.s)} – ${wkDMY(D.e)}`, M + 120, 148, '600 26px', '#7e8aa1');
    txt(D.msg, M, 240, '800 46px', '#f4f7fc');

    // Card 1: 7 days
    card(M, 290, CW, 320, 40);
    txt('Buổi tập trong tuần', M + 40, 355, '600 30px', '#7e8aa1');
    txt(`${st.sess}/7`, W - M - 40, 362, '800 58px', '#f4f7fc', 'right');
    const dl = st.sess - st.prevS;
    txt(dl > 0 ? `↑ nhiều hơn tuần trước ${dl} buổi` : dl < 0 ? `↓ ít hơn tuần trước ${-dl} buổi` : 'Bằng với tuần trước', M + 40, 400, '600 26px', dl > 0 ? '#34d399' : dl < 0 ? '#ff9f43' : '#7e8aa1');
    const WKS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    const cw = (CW - 80) / 7;
    for (let i = 0; i < 7; i++) {
      const cx = M + 40 + cw * (i + 0.5);
      const dk = wkD(D.s + i * WKD);
      const on = st.activeDates.has(dk);
      txt(WKS[i], cx, 466, '600 26px', i === 6 ? '#ff5c77' : i === 5 ? '#4da3ff' : '#7e8aa1', 'center');
      g.beginPath();
      g.arc(cx, 536, 42, 0, 7);
      g.fillStyle = on ? '#34d399' : '#1b2232';
      g.fill();
      txt(dk.slice(8), cx, 548, on ? '800 32px' : '600 32px', on ? '#041a10' : '#9aa5b8', 'center');
    }

    // Card 2: Quick 4 stats (including Walk km!)
    const statsCards = [
      ['Chuỗi ngày', '🔥 ' + st.streak],
      ['Đi bộ (km)', st.walkKm.toFixed(1)],
      ['Bài đăng', String(st.posts)],
      ['Số ảnh', String(st.photos)],
    ];
    const bw = (CW - 24) / 2;
    statsCards.forEach((c, idx) => {
      const x = M + (idx % 2) * (bw + 24);
      const y = 640 + Math.floor(idx / 2) * 214;
      card(x, y, bw, 190, 36);
      txt(c[0], x + 36, y + 66, '600 28px', '#7e8aa1');
      txt(c[1], x + 36, y + 148, '800 62px', '#f4f7fc');
    });

    // Weight summary card
    card(M, 1080, CW, 210, 36);
    txt('Cân nặng tuần này', M + 40, 1148, '600 30px', '#7e8aa1');
    const wtTxt =
      st.d != null
        ? `${st.d < -0.049 ? '▼ ' : st.d > 0.049 ? '▲ ' : '= '}${Math.abs(st.d).toFixed(1)} kg (${st.w0.toFixed(1)} → ${st.w1.toFixed(1)} kg)`
        : st.w1 != null
          ? `${st.w1.toFixed(1)} kg`
          : 'Chưa có dữ liệu cân nặng';
    txt(wtTxt, M + 40, 1228, '800 44px', st.d < -0.049 ? '#34d399' : '#f4f7fc');

    // Week Photos
    if (ths.length) {
      const sz = (CW - 60) / 4;
      ths.forEach((im, i) => {
        const x = M + i * (sz + 20);
        g.save();
        rr(g, x, 1320, sz, sz, 28);
        g.clip();
        g.drawImage(im, x, 1320, sz, sz);
        g.restore();
      });
    }

    txt('ShareFit · Weekly Wrapped', W / 2, H - 54, '700 26px', '#7e8aa1', 'center');

    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    const url = URL.createObjectURL(blob);
    o.querySelector('.wim').innerHTML = `<img src="${url}">`;
    const saveBtn = o.querySelector('#wv-save');
    saveBtn.disabled = false;
    saveBtn.onclick = () => {
      const a = document.createElement('a');
      a.href = url;
      a.download = 'sharefit-wrapped-' + wkD(D.e) + '.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
    };
  } catch (e) {
    o.querySelector('.wim').innerHTML = `<div class="m">Không tạo được wrapped: ${e.message || e}</div>`;
  }
}

/* ===== Progress Timelapse Video Generator ===== */
export function buildVideoPlan(d, rangeDays) {
  const me = d.me;
  const td = Date.parse(d.today);
  const lim = rangeDays ? wkD(td - (rangeDays - 1) * WKD) : '';
  const by = {};
  d.posts
    .filter((p) => p.user_id === me && p.date >= lim)
    .sort((a, b) => a.created - b.created)
    .forEach((p) => {
      if (!by[p.date]) by[p.date] = p;
    });
  let fr = Object.keys(by)
    .sort()
    .map((dt) => ({ date: dt, u: getCachedMediaUrlSync(parseImgs(by[dt])[0], false) }))
    .filter((f) => f.u);
  if (fr.length > 90) fr = Array.from({ length: 90 }, (_, i) => fr[Math.round((i * (fr.length - 1)) / 89)]);
  const W = wkPts(d, me);
  const wAt = (t) => {
    if (!W.length) return null;
    if (t <= W[0].t) return W[0].y;
    const z = W[W.length - 1];
    if (t >= z.t) return z.y;
    let i = 0;
    while (W[i + 1].t < t) i++;
    const a = W[i],
      b = W[i + 1];
    return a.y + ((b.y - a.y) * (t - a.t)) / (b.t - a.t);
  };
  fr.forEach((f) => (f.w = wAt(Date.parse(f.date))));
  return fr;
}

export async function generateProgressVideo(d, rangeDays, onStatus) {
  const fr0 = buildVideoPlan(d, rangeDays);
  if (fr0.length < 2) throw new Error('Cần ít nhất 2 ngày có ảnh để tạo video');
  if (!window.MediaRecorder) throw new Error('Thiết bị chưa hỗ trợ MediaRecorder');
  const mt = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  if (!mt) throw new Error('Thiết bị chưa hỗ trợ xuất video');

  const imgs = [];
  for (let i = 0; i < fr0.length; i++) {
    onStatus?.(`Đang chuẩn bị ảnh ${i + 1}/${fr0.length}...`);
    imgs.push(await ldImg(fr0[i].u));
  }
  const fr = fr0.map((f, i) => ({ ...f, img: imgs[i] })).filter((f) => f.img);
  if (fr.length < 2) throw new Error('Không tải được ảnh');

  const u = d.users.find((x) => x.id === d.me) || { name: 'Bạn' };
  const W = 720,
    H = 1280,
    F = '"Be Vietnam Pro",system-ui,sans-serif';
  const n = fr.length,
    dur = Math.max(350, Math.min(950, 26000 / n)),
    tr = Math.min(240, dur * 0.45),
    total = n * dur + 800;
  const base = fr[0].w,
    hasW = base != null;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');

  const draw = (x) => {
    const i = Math.min(n - 1, Math.floor(x / dur));
    const l = x - i * dur;
    const p = i < n - 1 && l > dur - tr ? (l - (dur - tr)) / tr : 0;
    const a = fr[i],
      b = p > 0 ? fr[i + 1] : null,
      act = p > 0.5 ? b : a;
    g.fillStyle = '#060910';
    g.fillRect(0, 0, W, H);
    const drawCard = (im, al) => {
      g.globalAlpha = al;
      const bx = 40,
        by = 170,
        bw = 640,
        bh = 760,
        s = Math.min(bw / im.width, bh / im.height);
      const w = im.width * s,
        h = im.height * s,
        xx = bx + (bw - w) / 2,
        yy = by + (bh - h) / 2;
      g.save();
      rr(g, xx, yy, w, h, 28);
      g.clip();
      g.drawImage(im, xx, yy, w, h);
      g.restore();
      g.globalAlpha = 1;
    };
    drawCard(a.img, 1);
    if (b) drawCard(b.img, p);
    g.fillStyle = '#f4f7fc';
    g.font = '800 34px ' + F;
    g.fillText(u.name || 'ShareFit', 40, 96);
    g.fillStyle = '#7e8aa1';
    g.font = '600 22px ' + F;
    g.fillText(`Quá trình tập · Ngày ${fr.indexOf(act) + 1}/${n}`, 40, 130);
    const ds = act.date.split('-').reverse().join('/');
    g.fillStyle = '#f4f7fc';
    g.font = '800 52px ' + F;
    g.fillText(ds, 40, 1010);
    if (hasW) {
      const w = b ? a.w + (b.w - a.w) * p : a.w;
      const diff = w - base;
      g.font = '800 94px ' + F;
      g.fillText(w.toFixed(1) + ' kg', 40, 1114);
      g.font = '700 30px ' + F;
      g.fillStyle = Math.abs(diff) < 0.05 ? '#7e8aa1' : diff < 0 ? '#34d399' : '#ff9f43';
      g.fillText(Math.abs(diff) < 0.05 ? '= so với ngày đầu' : `${diff < 0 ? '▼ ' : '▲ '}${Math.abs(diff).toFixed(1)} kg so với ngày đầu`, 40, 1166);
    }
    g.fillStyle = 'rgba(255,255,255,0.16)';
    rr(g, 40, 1226, 640, 10, 5);
    g.fill();
    g.fillStyle = '#4da3ff';
    rr(g, 40, 1226, Math.max(10, 640 * Math.min(1, (i + p) / (n - 1))), 10, 5);
    g.fill();
  };

  const stream = cv.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: mt, videoBitsPerSecond: 3500000 });
  const chunks = [];
  rec.ondataavailable = (e) => {
    if (e.data?.size) chunks.push(e.data);
  };
  const fin = new Promise((r) => (rec.onstop = r));
  draw(0);
  rec.start(200);
  const t0 = performance.now();
  await new Promise((res) => {
    const step = (now) => {
      const x = Math.min(total, now - t0);
      draw(x);
      onStatus?.(`Đang xuất video... ${Math.round((x / total) * 100)}%`);
      if (x >= total) res();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  await new Promise((r) => setTimeout(r, 200));
  rec.stop();
  await fin;
  const blob = new Blob(chunks, { type: mt.split(';')[0] });
  const ext = mt.startsWith('video/mp4') ? 'mp4' : 'webm';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `sharefit-qua-trinh-${d.today}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return { url, ext };
}
