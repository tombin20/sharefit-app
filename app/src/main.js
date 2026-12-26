import './styles/app.css';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { StatusBar, Style } from '@capacitor/status-bar';

import { APP_CONFIG, getSyncUrl, setSyncUrl, getGithubRepo } from './config.js';
import { getCachedMediaUrlSync, getStorageStats, formatBytes, clearAllLocalData } from './storage/db.js';
import { store, parseImgs, todayVN, yestVN } from './services/sync.js';
import {
  isDriveConnected,
  hasValidDriveToken,
  setDriveAuth,
  clearDriveAuth,
  requestDriveReconnect,
  fullBackupToDrive,
  restoreFromDrive,
} from './services/drive.js';
import { walkEngine, formatDuration, formatPace, formatKm } from './services/walkEngine.js';
import {
  confirmBootSuccess,
  getInstalledVersionInfo,
  checkForUpdate,
  skipUpdateVersion,
  applyUpdateInApp,
} from './services/updater.js';
import {
  renderWalkScreenHtml,
  mountLiveWalkMap,
  unmountLiveWalkMap,
  openWalkSummary,
  formatWalkDateVN,
} from './features/walkView.js';
import { renderChartHtml, bindChartEvents } from './features/charts.js';
import {
  BADGE,
  WKD,
  wkD,
  wkDM,
  wkRel,
  wkStat,
  wkData,
  wkPts,
  openWrapped,
  buildVideoPlan,
  generateProgressVideo,
} from './features/wrapped.js';
import { getStoryGroups, openStoryViewer, openLightbox, openAvatarCropper } from './features/stories.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ic = (p, z = 22) =>
  `<svg viewBox="0 0 24 24" width="${z}" height="${z}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;

const IC = {
  cal: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  walk: '<circle cx="13" cy="4" r="2"/><path d="M10 21l2-6-3-3 1.5-4.5L14 10l3 1"/><path d="M15 21l-1.5-5"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  body: '<path d="M3 3v18h18"/><path d="M7 14l4-4 3 3 5-6"/>',
  rank: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
};

const S = {
  tab: 'cal', // cal | walk | add | body | rank | me
  sub: null, // album | wlist | walkhist | groups
  sel: todayVN(),
  mon: new Date(),
  pd: null,
  bt: 'my', // my | fr
  met: 'w', // w | b
  rg: 30,
  cmp: false,
  cA: null,
  cB: null,
  sh: null,
  rk: 'streak', // streak | days | walk | rec
  rkWalkMode: 'dist', // dist | dur
  cm: {},
  vr: 0,
  vp: null,
  pendingUpdate: null,
  installedVersion: APP_CONFIG.APP_VERSION,
  storageStats: null,
  selectedFiles: [],
};

// Overlay stack for Android back button handling
const overlayStack = [];
function pushOverlay(id, closeFn) {
  overlayStack.push({ id, closeFn });
}
function backOverlay(id) {
  const idx = id ? overlayStack.map((x) => x.id).lastIndexOf(id) : overlayStack.length - 1;
  if (idx >= 0) {
    const item = overlayStack.splice(idx, 1)[0];
    try {
      item.closeFn();
    } catch (e) {}
    return true;
  }
  return false;
}

let toastTimer = null;
function toast(msg) {
  document.querySelectorAll('.toast').forEach((n) => n.remove());
  const d = document.createElement('div');
  d.className = 'toast';
  d.textContent = msg;
  document.body.appendChild(d);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => d.remove(), 2600);
}

const getUser = (id) => store.data.users.find((u) => u.id === id) || { id, name: 'Thành viên', avatar: '' };

function avatarHtml(u, z = 40) {
  const st = `style="width:${z}px;height:${z}px;font-size:${Math.round(z * 0.42)}px"`;
  const src = getCachedMediaUrlSync(u?.avatar, true);
  if (src) return `<img class="av" ${st} src="${esc(src)}" referrerpolicy="no-referrer">`;
  return `<div class="av ini" ${st}>${esc((u?.name || '?')[0].toUpperCase())}</div>`;
}

// Compute active workout days (both posts AND GPS walks count toward streaks!)
function userStats(uid) {
  const d = store.data;
  const ds = [
    ...new Set([
      ...d.posts.filter((p) => p.user_id === uid).map((p) => p.date),
      ...(d.walks || []).filter((w) => w.user_id === uid).map((w) => w.date),
    ]),
  ].sort();
  let best = 0,
    run = 0,
    prev = null;
  for (const dt of ds) {
    run = prev && Date.parse(dt) - Date.parse(prev) === WKD ? run + 1 : 1;
    best = Math.max(best, run);
    prev = dt;
  }
  const t = d.today || todayVN();
  const y = yestVN();
  return { days: ds.length, best, cur: prev === t || prev === y ? run : 0 };
}

function getMyLatestBody() {
  const logs = store.data.logs.filter((l) => l.user_id === store.data.me).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (logs[0]) return logs[0];
  const ps = store.data.posts.filter((p) => p.user_id === store.data.me && p.weight).sort((a, b) => b.created - a.created);
  return ps[0] || null;
}

const ctx = {
  get data() {
    return store.data;
  },
  esc,
  getUser,
  avatarHtml,
  stats: userStats,
  getMyLatestBody,
  render: (keep) => render(keep),
  toast,
  pushOverlay,
  backOverlay,
  openWalkHistory: () => {
    unmountLiveWalkMap();
    S.tab = 'me';
    S.sub = 'walkhist';
    render();
  },
};

/* ===== TOP APP BAR ===== */
function topBarHtml() {
  const d = store.data;
  const me = getUser(d.me);
  const activeGrp = (d.groups || []).find((g) => g.id === d.activeGroupId);
  const grpLabel = activeGrp ? `👥 ${esc(activeGrp.name)}` : '👤 Cá nhân';
  return `<div class="topbar">
    <div class="brand">
      <img src="./icon-192.png" alt="ShareFit">
      <div class="brand-txt">
        <b>ShareFit</b>
        <small>v${esc(S.installedVersion)}${isDriveConnected() ? ' · Drive ✓' : ''}</small>
      </div>
    </div>
    <div class="top-actions">
      <button class="grp-pill ${activeGrp ? '' : 'personal'}" id="btn-grp-switch">${grpLabel} ▾</button>
      <button class="av-btn ${S.tab === 'me' ? 'active' : ''}" id="btn-go-me" title="Hồ sơ">
        ${avatarHtml(me, 34)}
        ${S.pendingUpdate ? '<span class="upd-dot"></span>' : ''}
      </button>
    </div>
  </div>`;
}

/* ===== ONBOARDING (Brand-new standalone app, zero blockers!) ===== */
function renderOnboarding() {
  const syncUrl = getSyncUrl();
  return `<div class="onboard">
    <img class="onboard-logo" src="./icon-192.png" alt="ShareFit">
    <h1 style="font-size:34px;font-weight:900;margin-bottom:8px">ShareFit</h1>
    <p class="m" style="margin:0 0 24px;font-size:15px">Phiên bản hoàn toàn mới — lưu ảnh siêu nhẹ trực tiếp trên máy, theo dõi đi bộ GPS bản đồ tối, đồng bộ Google Drive & tạo nhóm cùng bạn bè.</p>
    <div class="card">
      <label>Tên hiển thị của bạn</label>
      <input id="ob-name" maxlength="30" placeholder="VD: Minh Anh">
      <label>Giới tính (không bắt buộc)</label>
      <select id="ob-gender">
        <option value="">Chọn</option>
        <option value="Nam">Nam</option>
        <option value="Nữ">Nữ</option>
      </select>
      <button class="p w" id="ob-start">Bắt đầu ngay</button>
    </div>
    ${
      syncUrl
        ? `<button class="w" style="margin-top:8px" id="ob-google">Đăng nhập bằng Google &amp; Drive</button>`
        : `<p class="m xs" style="text-align:center;margin-top:12px">Dữ liệu &amp; ảnh được nén siêu nhẹ và lưu thẳng trong app. Bạn có thể kết nối Google Drive hoặc Nhóm bất cứ lúc nào trong Hồ sơ.</p>`
    }
  </div>`;
}

/* ===== HOME / CALENDAR TAB ===== */
function renderWalkMiniCard(w) {
  const u = getUser(w.user_id);
  const likes = (store.data.walk_likes || []).filter((l) => l.walk_id === w.id).length;
  const cmts = (store.data.walk_comments || []).filter((c) => c.walk_id === w.id).length;
  return `<div class="walk-card" data-open-walk="${w.id}">
    <div class="walk-card-top">
      <div class="row" style="gap:9px">
        ${avatarHtml(u, 34)}
        <div>
          <b style="font-size:14.5px;display:block">${formatKm(w.distance, 2)}km ${esc(w.activity || 'Walk')}</b>
          <span class="m xs">${esc(u.name)} · ${formatWalkDateVN(w.started || w.created)}</span>
        </div>
      </div>
      <span class="walk-badge">GPS MAP ›</span>
    </div>
    <div class="walk-stats-mini">
      <div><b>${formatKm(w.distance, 2)}</b><small>km</small></div>
      <div><b>${formatDuration(w.duration)}</b><small>Thời gian</small></div>
      <div><b>${w.steps || 0}</b><small>Bước</small></div>
      <div><b>${w.calories || 0}</b><small>Calo</small></div>
    </div>
    ${likes || cmts ? `<div class="m xs" style="margin-top:8px">❤ ${likes} · 💬 ${cmts}</div>` : ''}
  </div>`;
}

function renderPostCard(p) {
  const d = store.data;
  const u = getUser(p.user_id);
  const imgs = parseImgs(p);
  const isMk = new Date(p.created + 7 * 36e5).toISOString().slice(0, 10) !== p.date;
  const likes = d.likes.filter((l) => l.post_id === p.id);
  const liked = likes.some((l) => l.user_id === d.me);
  const cmts = d.comments.filter((c) => c.post_id === p.id);

  const mediaHtml =
    imgs.length > 1
      ? `<div class="mw"><div class="mm">${imgs
          .map((uRef, idx) => `<img class="ph" loading="lazy" src="${esc(getCachedMediaUrlSync(uRef, false))}" data-lb-post="${p.id}" data-lb-idx="${idx}">`)
          .join('')}</div><span class="cn">${imgs.length} ảnh</span></div>`
      : `<div class="mw"><img class="ph" loading="lazy" src="${esc(getCachedMediaUrlSync(imgs[0], false))}" data-lb-post="${p.id}" data-lb-idx="0"></div>`;

  return `<div class="card">
    <div class="row">
      ${avatarHtml(u, 42)}
      <div class="f">
        <b>${esc(u.name)}</b>
        <div class="chips">
          <span>${new Date(p.created).toTimeString().slice(0, 5)}</span>
          ${isMk ? '<span>⏪ Đăng bù</span>' : ''}
          ${p.weight ? `<span>${p.weight} kg</span>` : ''}
          ${p.height ? `<span>${p.height} cm</span>` : ''}
        </div>
      </div>
      ${
        p.user_id === d.me
          ? `<button data-edit-post="${p.id}" style="padding:6px 11px;font-size:12.5px">Sửa</button>
             <button data-del-post="${p.id}" style="padding:6px 11px;font-size:12.5px" class="dng">Xoá</button>`
          : ''
      }
    </div>
    ${p.title ? `<div class="pt">${esc(p.title)}</div>` : ''}
    ${p.note ? `<div class="pn">${esc(p.note)}</div>` : ''}
    ${mediaHtml}
    <div class="act">
      <button class="${liked ? 'on' : ''}" data-like-post="${p.id}">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="${liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 21s-7-4.6-9.3-9A5.3 5.3 0 0 1 12 6a5.3 5.3 0 0 1 9.3 6c-2.3 4.4-9.3 9-9.3 9z"/></svg>
        ${likes.length}
      </button>
      <button data-tg-cmt="${p.id}">
        ${ic('<path d="M21 12a8 8 0 0 1-11.7 7L3 21l2-5.5A8 8 0 1 1 21 12z"/>', 18)}
        ${cmts.length}
      </button>
    </div>
    ${
      likes.length
        ? `<div class="m xs" style="margin-top:8px">❤ ${likes
            .slice(0, 3)
            .map((l) => esc(getUser(l.user_id).name))
            .join(', ')}${likes.length > 3 ? ` và ${likes.length - 3} người khác` : ''}</div>`
        : ''
    }
    ${
      S.cm[p.id]
        ? `<div class="cm">
            ${cmts
              .map((c) => {
                const cu = getUser(c.user_id);
                return `<div class="r">${avatarHtml(cu, 30)}<div class="bb"><b>${esc(cu.name)}</b><br>${esc(c.text)}</div>${
                  c.user_id === d.me || p.user_id === d.me ? `<button data-del-cmt="${c.id}" style="padding:4px 10px">×</button>` : ''
                }</div>`;
              })
              .join('')}
            <div class="row" style="margin-top:8px">
              <input id="ci-${p.id}" maxlength="300" placeholder="Viết bình luận..." style="margin:0">
              <button class="p" data-send-cmt="${p.id}">Gửi</button>
            </div>
          </div>`
        : ''
    }
  </div>`;
}

function renderCalTab() {
  const d = store.data;
  const m = S.mon,
    y = m.getFullYear(),
    mo = m.getMonth();
  const f = new Date(y, mo, 1).getDay();
  const n = new Date(y, mo + 1, 0).getDate();

  const wkSeen = (() => {
    try {
      return localStorage.fswseen === String(wkRel() - 7 * WKD);
    } catch (e) {
      return false;
    }
  })();

  const sGroups = getStoryGroups(d);
  const storiesHtml = `<div class="sts">
    <div class="st" id="open-wrapped-0"><div class="rg${wkSeen ? ' sn' : ''}"><div class="bdg">${BADGE(50)}</div></div><span>Wrapped</span></div>
    ${sGroups
      .map(
        (g, i) =>
          `<div class="st" data-open-story="${i}"><div class="rg${g.un ? '' : ' sn'}">${avatarHtml(getUser(g.id), 56)}</div><span>${esc(g.id === d.me ? 'Bạn' : getUser(g.id).name)}</span></div>`
      )
      .join('')}
  </div>`;

  const whoHtml = `<div class="who">${d.users
    .map((u) => ({ u, ...userStats(u.id) }))
    .sort((a, b) => (a.u.id === d.me ? -1 : b.u.id === d.me ? 1 : b.cur - a.cur || b.days - a.days))
    .map((e) => `<div class="u">${avatarHtml(e.u, 36)}<div><b>${esc(e.u.name)}</b><div class="s"><span class="fl">🔥 ${e.cur}</span> · ${e.days} ngày</div></div></div>`)
    .join('')}</div>`;

  let cells = '';
  for (let day = 1; day <= n; day++) {
    const k = `${y}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const ps = d.posts.filter((p) => p.date === k);
    const ws = (d.walks || []).filter((w) => w.date === k);
    const uids = [...new Set([...ps.map((p) => p.user_id), ...ws.map((w) => w.user_id)])];
    const done = uids.length > 0;
    cells += `<div class="c${k === S.sel ? ' sel' : ''}${k === d.today ? ' td' : ''}${done ? ' dn' : ''}" data-sel-day="${k}">
      <b>${day}</b>
      ${ws.length ? '<span class="wdot" title="Có buổi đi bộ GPS"></span>' : ''}
      <div class="th">${uids.slice(0, 3).map((id) => avatarHtml(getUser(id), 18)).join('')}</div>
    </div>`;
  }

  const selPosts = d.posts.filter((p) => p.date === S.sel);
  const selWalks = (d.walks || []).filter((w) => w.date === S.sel);
  const canMk = S.sel === yestVN() && !d.posts.some((p) => p.user_id === d.me && p.date === S.sel);

  return `
    ${topBarHtml()}
    ${
      d.hidden_new_items > 0
        ? `<div class="card card-glow" style="padding:11px 14px;font-size:13px">✨ Có ${d.hidden_new_items} nội dung từ tính năng mới chưa hiển thị trên phiên bản này. <a href="#" id="inline-upd-link" style="color:var(--ac);font-weight:700">Cập nhật ngay</a></div>`
        : ''
    }
    ${storiesHtml}
    ${whoHtml}
    <div class="cal-box">
      <div class="hd">
        <button id="cal-prev">‹</button>
        <b>Tháng ${mo + 1}, ${y}</b>
        <button id="cal-next">›</button>
      </div>
      <div class="g">
        ${'CN,T2,T3,T4,T5,T6,T7'.split(',').map((x) => `<i>${x}</i>`).join('')}
        ${'<div></div>'.repeat(f)}
        ${cells}
      </div>
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;margin:18px 0 8px">
      <h3 style="margin:0">Ngày ${S.sel.split('-').reverse().join('/')}</h3>
      <span class="m xs">${selWalks.length ? selWalks.length + ' buổi đi bộ · ' : ''}${selPosts.length} bài đăng</span>
    </div>

    ${canMk ? `<button class="p w" style="margin-bottom:10px" id="btn-mkup">⏪ Đăng bù ngày này để giữ chuỗi</button>` : ''}
    ${selWalks.map(renderWalkMiniCard).join('')}
    ${selPosts.map(renderPostCard).join('')}
    ${
      !selWalks.length && !selPosts.length
        ? `<div class="card m" style="text-align:center;padding:24px 16px">
            Chưa có hoạt động nào trong ngày này.<br>
            <div class="two" style="margin-top:14px">
              <button class="p" id="empty-go-add">+ Đăng ảnh tập</button>
              <button class="p-pink" id="empty-go-walk">🏃 Đi bộ GPS</button>
            </div>
          </div>`
        : ''
    }
  `;
}

/* ===== ADD POST TAB ===== */
function renderAddTab() {
  const T = todayVN(),
    Y = yestVN();
  const haveY = store.data.posts.some((p) => p.user_id === store.data.me && p.date === Y);
  if (S.pd !== Y || haveY) S.pd = T;
  const mk = S.pd === Y;
  const fd = (dt) => dt.split('-').reverse().join('/');
  return `
    ${topBarHtml()}
    <h2>Đăng bài tập</h2>
    <div class="tabs">
      <button id="pd0" class="${mk ? '' : 'on'}">Hôm nay</button>
      <button id="pd1" class="${mk ? 'on' : ''}" ${haveY ? 'disabled' : ''}>Hôm qua (đăng bù)</button>
    </div>
    <div class="card m sm" style="margin-top:0">
      Đăng cho ngày: <b style="color:var(--tx)">${fd(S.pd)}</b>
      <div class="xs" style="margin-top:4px">Ảnh sẽ tự động nén chuẩn WebP siêu nhẹ (~60–120KB/ảnh) và lưu trực tiếp trong app${isDriveConnected() ? ' + đồng bộ Google Drive' : ''}.</div>
    </div>
    <label class="drop" for="post-files">
      <div id="pvs" class="pvs">${S.selectedFiles.map((f) => `<img src="${URL.createObjectURL(f)}">`).join('')}</div>
      <span id="pt" ${S.selectedFiles.length ? 'hidden' : ''}>
        ${ic(IC.add, 34)}
        <b>Chạm để chọn ảnh</b>
        <small>Tối đa 10 ảnh · Tự động tối ưu dung lượng</small>
      </span>
    </label>
    <input id="post-files" type="file" accept="image/*" multiple hidden>
    <label>Tiêu đề</label>
    <input id="ti" maxlength="80" placeholder="VD: Tập lưng xô · 5km buổi sáng">
    <label>Ghi chú</label>
    <textarea id="no" rows="3" maxlength="500" placeholder="Cảm nhận buổi tập hôm nay..."></textarea>
    <div class="two">
      <div><label>Cân nặng (kg)</label><input id="pw" type="number" step="0.1" placeholder="Không bắt buộc"></div>
      <div><label>Chiều cao (cm)</label><input id="ph" type="number" step="0.1" placeholder="Không bắt buộc"></div>
    </div>
    <button class="p w" id="btn-submit-post">Đăng bài</button>
    <p id="post-st" class="m sm" style="text-align:center"></p>
  `;
}

/* ===== BODY & CHARTS TAB ===== */
function renderBodyTab() {
  const d = store.data;
  const me = getUser(d.me);
  const L = d.logs.filter((l) => l.user_id === me.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  const t = L.find((l) => l.date === d.today);
  const l0 = L[0];
  const fd = (dt) => dt.split('-').reverse().join('/');
  const bmi = l0 ? (l0.weight / (l0.height / 100) ** 2).toFixed(1) : '–';

  let content = '';
  if (S.bt === 'my') {
    const weekAgo = wkD(Date.parse(d.today) - 6 * WKD);
    content = `
      <div class="card card-glow">
        <div class="m sm">${l0 ? 'Lần nhập gần nhất · ' + fd(l0.date) : 'Chưa có dữ liệu cơ thể'}</div>
        <div class="big">${l0 ? l0.weight : '–'}<small class="m" style="font-size:18px;font-weight:600"> kg</small></div>
        <div class="chips" style="margin-top:8px">
          <span>BMI ${bmi}</span>
          <span>${l0 ? l0.height : '–'} cm</span>
          ${me.gender ? `<span>${esc(me.gender)}</span>` : ''}
        </div>
      </div>
      <h3>Cập nhật hôm nay · ${fd(d.today)}</h3>
      ${t ? `<p class="m sm">Hôm nay bạn đã nhập ${t.weight} kg. Lưu mới sẽ cập nhật lại.</p>` : ''}
      <div class="card">
        <label>Giới tính</label>
        <select id="bg">
          <option value="">Chọn</option>
          <option value="Nam" ${me.gender === 'Nam' ? 'selected' : ''}>Nam</option>
          <option value="Nữ" ${me.gender === 'Nữ' ? 'selected' : ''}>Nữ</option>
        </select>
        <div class="two">
          <div><label>Chiều cao (cm)</label><input id="bh" type="number" step="0.1" value="${l0?.height || ''}"></div>
          <div><label>Cân nặng (kg)</label><input id="bw" type="number" step="0.1" value="${t?.weight || ''}"></div>
        </div>
        <button class="p w" id="btn-save-body">Lưu hôm nay</button>
      </div>
      <h3>Lịch sử 7 ngày gần nhất</h3>
      ${
        L.filter((l) => l.date >= weekAgo)
          .map((l) => `<div class="card row" style="padding:11px 14px;margin:7px 0"><span class="f">${fd(l.date)}</span><b>${l.weight} kg</b><span class="m sm">${l.height} cm</span></div>`)
          .join('') || '<p class="m sm">Chưa có dữ liệu trong 7 ngày qua.</p>'
      }
    `;
  } else {
    content = `
      <div class="tabs">
        <button class="${S.met === 'w' ? 'on' : ''}" id="met-w">Cân nặng</button>
        <button class="${S.met === 'b' ? 'on' : ''}" id="met-b">Chỉ số BMI</button>
      </div>
      <div class="card">
        <b>${S.met === 'w' ? 'Biểu đồ Cân nặng (kg)' : 'Biểu đồ Chỉ số BMI'}</b>
        ${renderChartHtml(S, ctx)}
      </div>
    `;
  }

  return `
    ${topBarHtml()}
    <h2>Cơ thể &amp; Thống kê</h2>
    <div class="tabs">
      <button class="${S.bt === 'my' ? 'on' : ''}" id="bt-my">Của tôi</button>
      <button class="${S.bt === 'fr' ? 'on' : ''}" id="bt-fr">Biểu đồ &amp; Nhóm</button>
    </div>
    ${content}
  `;
}

/* ===== LEADERBOARD & RECORDS TAB (Req 1: Walk Leaderboard + Longest/Farthest Records Clickable!) ===== */
function buildRecords() {
  const d = store.data;
  const us = d.users;
  const R = [];
  const rcDM = (dt) => dt.split('-').reverse().join('/');
  const rcS = (dt) => rcDM(dt).slice(0, 5);

  const byU = us.map((u) => {
    const ds = [
      ...new Set([
        ...d.posts.filter((p) => p.user_id === u.id).map((p) => p.date),
        ...(d.walks || []).filter((w) => w.user_id === u.id).map((w) => w.date),
      ]),
    ].sort();
    let st = { n: 0 },
      run = 0,
      s0 = null,
      prev = null;
    for (const dt of ds) {
      if (prev && Date.parse(dt) - Date.parse(prev) === WKD) run++;
      else {
        run = 1;
        s0 = dt;
      }
      if (run > st.n) st = { n: run, s: s0, e: dt };
      prev = dt;
    }
    const wk = {};
    ds.forEach((dt) => {
      const t = Date.parse(dt),
        mon = wkD(t - ((new Date(t).getUTCDay() + 6) % 7) * WKD);
      (wk[mon] = wk[mon] || new Set()).add(dt);
    });
    let bw = { n: 0 };
    Object.keys(wk)
      .sort()
      .forEach((mon) => {
        if (wk[mon].size > bw.n) bw = { n: wk[mon].size, m: mon };
      });
    const W = wkPts(d, u.id),
      a = W[0],
      b = W[W.length - 1];
    return { u, days: ds.length, st, bw, a, b, loss: W.length > 1 && b.t > a.t ? a.y - b.y : 0 };
  });

  const top = (f) => {
    const mx = Math.max(0, ...byU.map(f));
    return mx > 0 ? byU.filter((x) => f(x) === mx) : [];
  };

  // NEW Walk Records (Clickable to view full map & summary!)
  const allWalks = d.walks || [];
  if (allWalks.length) {
    const farthest = [...allWalks].sort((a, b) => (+b.distance || 0) - (+a.distance || 0))[0];
    if (farthest && +farthest.distance > 0) {
      R.push({
        ic: '🗺️',
        t: 'Đi bộ xa nhất (chạm xem bản đồ)',
        v: formatKm(farthest.distance, 2) + ' km',
        s: `${rcDM(farthest.date)} · ${formatDuration(farthest.duration)} · ${farthest.steps || 0} bước`,
        who: [getUser(farthest.user_id)],
        d: farthest.date,
        wid: farthest.id,
      });
    }
    const longest = [...allWalks].sort((a, b) => (+b.duration || 0) - (+a.duration || 0))[0];
    if (longest && +longest.duration > 0) {
      R.push({
        ic: '⏱️',
        t: 'Đi bộ lâu nhất (chạm xem bản đồ)',
        v: formatDuration(longest.duration),
        s: `${rcDM(longest.date)} · ${formatKm(longest.distance, 2)} km · ${longest.calories || 0} calo`,
        who: [getUser(longest.user_id)],
        d: longest.date,
        wid: longest.id,
      });
    }
  }

  let h = top((x) => x.st.n);
  if (h.length) {
    const f = [...h].sort((a, b) => a.st.e.localeCompare(b.st.e))[0];
    R.push({ ic: '🔥', t: 'Chuỗi dài nhất', v: f.st.n + ' ngày', s: rcS(f.st.s) + ' – ' + rcDM(f.st.e), who: h.map((x) => x.u), d: f.st.e });
  }
  h = top((x) => x.bw.n);
  if (h.length) {
    const f = [...h].sort((a, b) => a.bw.m.localeCompare(b.bw.m))[0];
    const sun = wkD(Date.parse(f.bw.m) + 6 * WKD);
    R.push({ ic: '📅', t: 'Tuần tập nhiều nhất', v: f.bw.n + '/7 buổi', s: 'Tuần ' + rcS(f.bw.m) + ' – ' + rcDM(sun), who: h.map((x) => x.u), d: sun });
  }
  h = top((x) => x.days);
  if (h.length) R.push({ ic: '💪', t: 'Tổng ngày tập nhiều nhất', v: h[0].days + ' ngày', s: 'Tính từ lúc bắt đầu', who: h.map((x) => x.u), d: null });

  h = top((x) => (x.loss > 0.049 ? x.loss : 0));
  if (h.length) {
    const f = h[0];
    R.push({
      ic: '⚖️',
      t: 'Giảm cân nhiều nhất',
      v: '−' + f.loss.toFixed(1) + ' kg',
      s: `${f.a.y.toFixed(1)} → ${f.b.y.toFixed(1)} kg`,
      who: h.map((x) => x.u),
      d: wkD(f.b.t),
    });
  }

  const lc = {};
  d.likes.forEach((l) => (lc[l.post_id] = (lc[l.post_id] || 0) + 1));
  const lp = d.posts.filter((p) => lc[p.id]).sort((a, b) => lc[b.id] - lc[a.id] || a.created - b.created)[0];
  if (lp) R.push({ ic: '❤️', t: 'Bài nhiều tim nhất', v: lc[lp.id] + ' tim', s: rcDM(lp.date) + (lp.title ? ' · ' + lp.title : ''), who: [getUser(lp.user_id)], d: lp.date, pid: lp.id });

  const dm = {};
  d.posts.forEach((p) => (dm[p.date] = dm[p.date] || new Set()).add(p.user_id));
  const bd = Object.keys(dm)
    .sort()
    .reduce((b, dt) => (!b || dm[dt].size > dm[b].size ? dt : b), null);
  if (bd) {
    const cnt = dm[bd].size;
    R.push({ ic: '🎉', t: 'Ngày đông vui nhất', v: cnt === us.length && cnt > 1 ? 'Cả nhóm' : cnt + ' người', s: rcDM(bd) + ' · cùng tập', who: [...dm[bd]].map(getUser), d: bd });
  }
  return R;
}

function renderRankTab() {
  const d = store.data;
  let bodyHtml = '';

  if (S.rk === 'rec') {
    const R = buildRecords();
    const isNew = (dt) => {
      if (!dt) return false;
      const diff = Date.parse(d.today) - Date.parse(dt);
      return diff >= 0 && diff <= 6 * WKD;
    };
    bodyHtml = R.length
      ? R.map((r) => {
          const nm = r.who.length === 1 ? r.who[0].name : r.who.length <= 3 ? r.who.map((u) => u.name).join(', ') : r.who.length + ' người';
          const clickAttr = r.wid ? `data-open-walk="${r.wid}"` : r.pid ? `data-lb-post="${r.pid}" data-lb-idx="0"` : '';
          return `<div class="card rc ${clickAttr ? 'clickable' : ''}" ${clickAttr}>
            <div class="ri">${r.ic}</div>
            <div class="t"><small>${r.t}${isNew(r.d) ? '<em>MỚI</em>' : ''}</small><b>${esc(r.v)}</b><span class="s">${esc(r.s)}</span></div>
            <div class="rh"><div class="ra">${r.who.slice(0, 3).map((u) => avatarHtml(u, 32)).join('')}</div><span>${esc(nm)}</span></div>
          </div>`;
        }).join('')
      : '<p class="m sm">Chưa có kỷ lục nào. Hãy bắt đầu tập hoặc đi bộ GPS ngay!</p>';
  } else if (S.rk === 'walk') {
    const ws = [...(d.walks || [])].sort((a, b) => (S.rkWalkMode === 'dist' ? (+b.distance || 0) - (+a.distance || 0) : (+b.duration || 0) - (+a.duration || 0)));
    bodyHtml = `
      <div class="ctb" style="margin-top:0">
        <button class="${S.rkWalkMode === 'dist' ? 'on' : ''}" id="rkw-dist">Xa nhất (km)</button>
        <button class="${S.rkWalkMode === 'dur' ? 'on' : ''}" id="rkw-dur">Lâu nhất (thời gian)</button>
      </div>
      <p class="m xs" style="margin:4px 0 10px">Chạm vào từng buổi đi bộ để xem bản đồ lộ trình &amp; thống kê chi tiết.</p>
      ${
        ws.length
          ? ws
              .map((w, i) => {
                const u = getUser(w.user_id);
                return `<div class="card rk clickable${i === 0 ? ' top' : ''}" data-open-walk="${w.id}">
                  <div class="n">${['🥇', '🥈', '🥉'][i] || i + 1}</div>
                  ${avatarHtml(u, 40)}
                  <div class="t">
                    <b>${esc(u.name)} · ${esc(w.activity || 'Walk')}</b>
                    <span class="s">${w.date.split('-').reverse().join('/')} · ${w.steps || 0} bước · ${w.calories || 0} calo</span>
                  </div>
                  <div class="v">
                    ${S.rkWalkMode === 'dist' ? formatKm(w.distance, 2) + ' km' : formatDuration(w.duration)}
                    <small>${S.rkWalkMode === 'dist' ? formatDuration(w.duration) : formatKm(w.distance, 2) + ' km'}</small>
                  </div>
                </div>`;
              })
              .join('')
          : '<div class="card m" style="text-align:center;padding:24px">Chưa có buổi đi bộ GPS nào. Vào tab Đi bộ để ghi buổi đầu tiên!</div>'
      }
    `;
  } else {
    const L = d.users
      .map((u) => ({ u, ...userStats(u.id) }))
      .sort((a, b) => (S.rk === 'streak' ? b.best - a.best || b.days - a.days : b.days - a.days || b.best - a.best));
    let rk0 = 0;
    const kk = S.rk === 'streak' ? 'best' : 'days';
    L.forEach((e, i) => {
      if (i === 0 || e[kk] !== L[i - 1][kk]) rk0 = i + 1;
      e.r = rk0;
    });
    bodyHtml = L.map(
      (e) => `<div class="card rk${e.r === 1 ? ' top' : ''}">
        <div class="n">${['🥇', '🥈', '🥉'][e.r - 1] || e.r}</div>
        ${avatarHtml(e.u, 40)}
        <div class="t"><b>${esc(e.u.name)}</b><span class="s">Hiện tại 🔥 ${e.cur} · Dài nhất ${e.best} · ${e.days} ngày</span></div>
        <div class="v">${S.rk === 'streak' ? e.best : e.days}</div>
      </div>`
    ).join('');
  }

  return `
    ${topBarHtml()}
    <h2>Xếp hạng &amp; Kỷ lục</h2>
    <div class="tabs">
      <button class="${S.rk === 'streak' ? 'on' : ''}" data-rk="streak">Chuỗi</button>
      <button class="${S.rk === 'days' ? 'on' : ''}" data-rk="days">Ngày tập</button>
      <button class="${S.rk === 'walk' ? 'on' : ''}" data-rk="walk">Đi bộ</button>
      <button class="${S.rk === 'rec' ? 'on' : ''}" data-rk="rec">Kỷ lục</button>
    </div>
    ${bodyHtml}
  `;
}

/* ===== PROFILE TAB & SUBPAGES (Groups, Drive Auto-Sync, Storage, OTA Update, Album, Wrapped, Video) ===== */
function renderProfileTab() {
  const d = store.data;
  if (S.sub === 'album') {
    const ps = d.posts.filter((p) => p.user_id === d.me).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
    const totalImgs = ps.reduce((s, p) => s + parseImgs(p).length, 0);
    return `
      <div class="sbh"><button id="sub-back">‹</button><h2>Album của bạn</h2></div>
      <p class="m sm" style="margin:0 0 12px">${ps.length} bài · ${totalImgs} ảnh</p>
      ${
        ps.length
          ? `<div class="alg pg">${ps
              .map((p) => {
                const a = parseImgs(p);
                return `<div class="alt" data-lb-post="${p.id}" data-lb-idx="0"><img loading="lazy" src="${esc(getCachedMediaUrlSync(a[0], true))}">${
                  a.length > 1
                    ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#fff" stroke-width="2"><rect x="8" y="3" width="13" height="13" rx="3"/><path d="M5 8v9a3 3 0 0 0 3 3h9"/></svg>'
                    : ''
                }</div>`;
              })
              .join('')}</div>`
          : '<p class="m">Bạn chưa đăng ảnh nào.</p>'
      }
    `;
  }

  if (S.sub === 'wlist') {
    const mk = Math.min(wkData(d, 0).maxK, 52);
    const rel = wkRel();
    let tiles = '';
    for (let k = 1; k <= mk; k++) {
      const s = rel - 7 * WKD - k * 7 * WKD;
      const st = wkStat(d, d.me, s);
      tiles += `<div class="wlt wc${k % 6}" data-open-wrapped="${k}"><span class="bd">${BADGE(26)}</span><b>${st.sess}/7</b><small>buổi tập</small><i>${wkDM(s)} – ${wkDM(s + 6 * WKD)}</i></div>`;
    }
    return `
      <div class="sbh"><button id="sub-back">‹</button><h2>Wrapped cũ</h2></div>
      ${tiles ? `<p class="m sm">Chạm một tuần để xem lại thẻ tổng kết</p><div class="alg pg">${tiles}</div>` : '<p class="m sm">Chưa có Wrapped cũ. Wrapped mới được tạo mỗi sáng thứ 2 hàng tuần.</p>'}
    `;
  }

  if (S.sub === 'walkhist') {
    const ws = (d.walks || []).filter((w) => w.user_id === d.me).sort((a, b) => b.started - a.started);
    const totKm = ws.reduce((s, w) => s + (+w.distance || 0), 0);
    const totSteps = ws.reduce((s, w) => s + (+w.steps || 0), 0);
    return `
      <div class="sbh"><button id="sub-back">‹</button><h2>Lịch sử đi bộ GPS</h2></div>
      <div class="card card-glow two" style="text-align:center">
        <div><b style="font-size:26px">${formatKm(totKm, 2)} km</b><div class="m xs">Tổng quãng đường</div></div>
        <div><b style="font-size:26px">${totSteps.toLocaleString('vi-VN')}</b><div class="m xs">Tổng số bước</div></div>
      </div>
      ${ws.length ? ws.map(renderWalkMiniCard).join('') : '<p class="m sm">Chưa có buổi đi bộ GPS nào.</p>'}
    `;
  }

  if (S.sub === 'groups') {
    const grps = d.groups || [];
    const syncUrl = getSyncUrl();
    return `
      <div class="sbh"><button id="sub-back">‹</button><h2>Nhóm ShareFit</h2></div>
      <p class="m sm" style="margin:0 0 12px">Tạo nhóm để nhận mã mời, hoặc nhập mã nhóm của bạn bè để cùng xem bài đăng, chuỗi tập, kỷ lục, bản đồ đi bộ &amp; thống kê cân nặng của nhau.</p>

      <div class="card">
        <b>Tạo nhóm mới</b>
        <input id="grp-new-name" maxlength="40" placeholder="VD: Hội chạy bộ sáng" style="margin-top:8px">
        <button class="p w" id="btn-create-grp">Tạo nhóm &amp; lấy mã mời</button>
      </div>

      <div class="card">
        <b>Tham gia bằng mã nhóm</b>
        <input id="grp-join-code" maxlength="10" placeholder="Nhập mã 6 ký tự (VD: SF7K9X)" style="margin-top:8px;text-transform:uppercase;letter-spacing:0.1em">
        <button class="w" id="btn-join-grp">Tham gia nhóm</button>
      </div>

      <h3>Không gian của bạn</h3>
      <div class="card row" style="cursor:pointer;${!d.activeGroupId ? 'border-color:var(--ac)' : ''}" data-switch-grp="">
        <div class="f"><b>👤 Chế độ Cá nhân</b><div class="m xs">Chỉ hiển thị dữ liệu của riêng bạn</div></div>
        <span class="m sm">${!d.activeGroupId ? '✓ Đang dùng' : 'Chọn'}</span>
      </div>
      ${grps
        .map(
          (g) => `<div class="card" style="${d.activeGroupId === g.id ? 'border-color:var(--ac)' : ''}">
            <div class="row">
              <div class="f" data-switch-grp="${g.id}" style="cursor:pointer">
                <b>👥 ${esc(g.name)}</b>
                <div class="m xs">${g.member_count || 1} thành viên ${g.localOnly ? '· (Chưa kết nối máy chủ nhóm)' : ''}</div>
              </div>
              <button style="padding:6px 12px;font-size:12px" data-switch-grp="${g.id}">${d.activeGroupId === g.id ? '✓ Đang xem' : 'Chuyển tới'}</button>
            </div>
            <div class="code-box">
              <div><div class="m xs">Mã mời nhóm</div><code>${esc(g.code)}</code></div>
              <button style="padding:8px 12px;font-size:12.5px" data-copy-code="${esc(g.code)}">Sao chép mã</button>
            </div>
            <button class="dng w" style="padding:9px;font-size:12.5px;margin-top:6px" data-leave-grp="${g.id}">Rời nhóm</button>
          </div>`
        )
        .join('')}

      <div class="card" style="margin-top:16px">
        <b>Máy chủ đồng bộ Nhóm &amp; Google Drive</b>
        <p class="m xs" style="margin:6px 0 10px">Để bạn bè khác điện thoại tham gia mã nhóm theo thời gian thực &amp; đăng nhập Google Drive, dán URL ShareFit Sync Server (Cloudflare Worker trong repo).</p>
        <input id="cfg-sync-url" placeholder="https://sharefit-sync.xxx.workers.dev" value="${esc(syncUrl)}" style="margin-bottom:8px">
        <div class="two">
          <button class="p" id="btn-save-sync">Lưu máy chủ</button>
          <button id="btn-google-signin" ${syncUrl ? '' : 'disabled'}>Đăng nhập Google</button>
        </div>
      </div>
    `;
  }

  const u = getUser(d.me);
  const myPosts = d.posts.filter((p) => p.user_id === d.me);
  const myWalks = (d.walks || []).filter((w) => w.user_id === d.me);
  const fr = buildVideoPlan(d, S.vr);
  const st = S.storageStats;
  const lastDrive = localStorage.getItem('sf_drive_last_sync');

  return `
    ${topBarHtml()}
    <h2>Hồ sơ</h2>
    <div class="card row">
      ${avatarHtml(u, 64)}
      <div class="f">
        <label>Ảnh đại diện (kéo &amp; thu phóng)</label>
        <input type="file" id="av-file" accept="image/*" style="margin:4px 0 6px;padding:8px">
        ${u.avatar ? '<button id="btn-del-av" style="padding:6px 12px;font-size:12px">Xoá ảnh đại diện</button>' : ''}
      </div>
    </div>

    <div class="card">
      <label>Tên hiển thị</label>
      <div class="row">
        <input id="prof-name" value="${esc(u.name)}" maxlength="30" style="margin:0">
        <button class="p" id="btn-save-name">Lưu</button>
      </div>
    </div>

    <div class="card lnk" id="go-groups"><b>👥 Nhóm ShareFit (Tạo / Nhập mã)</b><span class="m sm">${(d.groups || []).length} nhóm ›</span></div>
    <div class="card lnk" id="go-walkhist"><b>🗺️ Lịch sử đi bộ GPS</b><span class="m sm">${myWalks.length} buổi ›</span></div>
    <div class="card lnk" id="go-album"><b>🖼️ Album ảnh</b><span class="m sm">${myPosts.length} bài ›</span></div>
    <div class="card lnk" id="go-wlist"><b>🏅 Wrapped cũ</b><span class="m sm">${wkData(d, 0).maxK} tuần ›</span></div>

    <div class="card">
      <b>💾 Bộ nhớ ứng dụng (Siêu nhẹ)</b>
      <p class="m xs" style="margin:6px 0 8px">Ảnh đăng lên được nén WebP tối ưu và lưu thẳng trong app giúp mở siêu nhanh &amp; tiết kiệm dung lượng.</p>
      <div class="two" style="background:var(--bg-elev);border-radius:14px;padding:10px;text-align:center">
        <div><b>${st ? formatBytes(st.totalBytes) : '...'}</b><div class="m xs">Tổng dung lượng</div></div>
        <div><b>${st ? st.mediaCount : 0} ảnh</b><div class="m xs">Lưu trong máy</div></div>
      </div>
    </div>

    <div class="card">
      <b>☁️ Đồng bộ tự động Google Drive</b>
      <p class="m xs" style="margin:6px 0 10px">Tự động tạo thư mục "ShareFit Data" trên Google Drive của bạn. Thêm hoặc xoá ảnh/bài sẽ tự động thêm &amp; xoá trên Drive.</p>
      <div class="m xs" style="margin-bottom:10px">Trạng thái: <b style="color:${isDriveConnected() ? 'var(--green)' : 'var(--mu)'}">${
        isDriveConnected() ? (hasValidDriveToken() ? 'Đã kết nối & tự động đồng bộ' : 'Đã bật (cần làm mới phiên)') : 'Chưa kết nối'
      }</b>${lastDrive ? ' · ' + new Date(+lastDrive).toLocaleString('vi-VN') : ''}</div>
      <div class="two">
        <button class="p" id="btn-drive-connect">${isDriveConnected() ? 'Kết nối lại Drive' : 'Kết nối Drive'}</button>
        <button id="btn-drive-backup">Đồng bộ ngay</button>
      </div>
      <button class="w" style="margin-top:8px" id="btn-drive-restore">Khôi phục từ Google Drive</button>
      <div id="drive-st" class="m xs" style="margin-top:8px"></div>
    </div>

    <div class="card">
      <b>🎬 Video quá trình tập</b>
      <p class="m xs" style="margin:6px 0 10px">Ghép ảnh các ngày tập thành video ngắn kèm ngày tháng &amp; cân nặng chạy theo.</p>
      <div class="ctb" style="margin:0 0 8px">
        <button class="${S.vr === 7 ? 'on' : ''}" data-vr="7">7 ngày</button>
        <button class="${S.vr === 30 ? 'on' : ''}" data-vr="30">30 ngày</button>
        <button class="${S.vr === 0 ? 'on' : ''}" data-vr="0">Tất cả</button>
      </div>
      <div class="m xs" style="margin-bottom:8px">${fr.length} ngày có ảnh${fr.length < 2 ? ' (cần tối thiểu 2 ngày)' : ''}</div>
      <button class="p w" id="btn-gen-vid" ${fr.length < 2 ? 'disabled' : ''}>Tạo video quá trình</button>
      <div id="vid-st" class="m xs" style="margin-top:6px"></div>
    </div>

    <div class="card">
      <b>🚀 Cập nhật ứng dụng (OTA)</b>
      <p class="m xs" style="margin:6px 0 10px">Phiên bản hiện tại: <b style="color:var(--tx)">v${esc(S.installedVersion)}</b>${getGithubRepo() ? ' · ' + esc(getGithubRepo()) : ''}. Cập nhật trực tiếp ngay trong app, không lưu rác file APK.</p>
      <button class="w ${S.pendingUpdate ? 'p' : ''}" id="btn-check-upd">${S.pendingUpdate ? `Cập nhật ngay lên v${esc(S.pendingUpdate.version)}` : 'Kiểm tra phiên bản mới'}</button>
    </div>

    <button class="w dng" style="margin-top:16px" id="btn-reset-all">Xoá toàn bộ dữ liệu trên máy</button>
  `;
}

/* ===== UPDATE AVAILABLE MODAL (Requirement 6) ===== */
function openUpdateModal(info) {
  const o = document.createElement('div');
  o.className = 'ov';
  o.innerHTML = `<div class="cb">
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
      <img src="./icon-192.png" style="width:42px;height:42px;border-radius:12px">
      <div>
        <b style="font-size:17px">Có phiên bản mới v${esc(info.version)}</b>
        <div class="m xs">Hiện tại: v${esc(info.currentVersion || S.installedVersion)}</div>
      </div>
    </div>
    <div style="background:var(--bg-elev);border-radius:14px;padding:12px;font-size:13px;white-space:pre-wrap;margin-bottom:12px;max-height:160px;overflow-y:auto">${esc(info.notes || 'Cập nhật tính năng mới & tối ưu hiệu năng.')}</div>
    <div style="background:rgba(255,159,67,0.1);border:1px solid rgba(255,159,67,0.3);border-radius:14px;padding:10px 12px;font-size:12px;color:#ffd29d;line-height:1.45;margin-bottom:14px">
      <b>Lưu ý khi bỏ qua:</b> Nếu bạn chọn <b>Bỏ qua</b>, bạn vẫn có thể sử dụng app và chia sẻ với mọi người trong nhóm bình thường, nhưng các nội dung liên quan đến tính năng mới do thành viên khác đăng sẽ <b>không được hiển thị</b> cho đến khi bạn cập nhật.
    </div>
    <div id="upd-prog-wrap" style="display:none">
      <div class="prog-bar"><div id="upd-bar"></div></div>
      <div id="upd-msg" class="m xs" style="text-align:center;margin-bottom:10px">Đang chuẩn bị...</div>
    </div>
    <div class="two" id="upd-btns">
      <button id="upd-skip">Bỏ qua</button>
      <button class="p" id="upd-now">Cập nhật ngay</button>
    </div>
  </div>`;

  const close = () => o.remove();
  pushOverlay('upd', close);
  document.body.appendChild(o);

  o.querySelector('#upd-skip').onclick = () => {
    skipUpdateVersion(info.version);
    backOverlay('upd');
    toast('Đã bỏ qua bản cập nhật này. Bạn vẫn dùng app & nhóm bình thường.');
  };
  o.querySelector('#upd-now').onclick = async () => {
    o.querySelector('#upd-btns').style.display = 'none';
    o.querySelector('#upd-prog-wrap').style.display = 'block';
    const bar = o.querySelector('#upd-bar');
    const msg = o.querySelector('#upd-msg');
    try {
      await applyUpdateInApp(info, (pct, text) => {
        bar.style.width = Math.min(100, Math.max(4, pct)) + '%';
        msg.textContent = text;
      });
    } catch (e) {
      o.querySelector('#upd-btns').style.display = 'grid';
      msg.textContent = 'Lỗi cập nhật: ' + (e.message || e);
    }
  };
}

/* ===== EDIT POST MODAL ===== */
function openEditPostModal(id) {
  const p = store.data.posts.find((x) => x.id === id && x.user_id === store.data.me);
  if (!p) return;
  let keep = [...parseImgs(p)];
  let add = [];
  const o = document.createElement('div');
  o.className = 'ov';
  o.innerHTML = `<div class="cb">
    <h3 style="margin:0 0 12px">Sửa bài đăng</h3>
    <label>Ảnh (tối đa 10)</label>
    <div id="ep" class="ep"></div>
    <input id="ef" type="file" accept="image/*" multiple hidden>
    <label>Tiêu đề</label>
    <input id="et" maxlength="80" value="${esc(p.title || '')}">
    <label>Ghi chú</label>
    <textarea id="en" rows="3" maxlength="500">${esc(p.note || '')}</textarea>
    <div class="two">
      <div><label>Cân nặng (kg)</label><input id="ew" type="number" step="0.1" value="${p.weight || ''}"></div>
      <div><label>Chiều cao (cm)</label><input id="eh" type="number" step="0.1" value="${p.height || ''}"></div>
    </div>
    <p id="es" class="m xs"></p>
    <div class="two"><button id="ep-no">Huỷ</button><button class="p" id="ep-ok">Lưu thay đổi</button></div>
  </div>`;
  document.body.appendChild(o);
  pushOverlay('ep', () => o.remove());

  const drawImgs = () => {
    o.querySelector('#ep').innerHTML =
      keep.map((u, i) => `<div class="et"><img src="${esc(getCachedMediaUrlSync(u, true))}"><button data-k="${i}">×</button></div>`).join('') +
      add.map((f, i) => `<div class="et"><img src="${URL.createObjectURL(f)}"><button data-a="${i}">×</button></div>`).join('') +
      (keep.length + add.length < 10 ? `<label class="et ad" for="ef">+</label>` : '');
  };
  o.querySelector('#ep').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.k != null) keep.splice(+b.dataset.k, 1);
    else add.splice(+b.dataset.a, 1);
    drawImgs();
  };
  o.querySelector('#ef').onchange = (e) => {
    add.push(...[...e.target.files].slice(0, 10 - keep.length - add.length));
    e.target.value = '';
    drawImgs();
  };
  o.querySelector('#ep-no').onclick = () => backOverlay('ep');
  o.querySelector('#ep-ok').onclick = async (e) => {
    const btn = e.currentTarget;
    const es = o.querySelector('#es');
    btn.disabled = true;
    try {
      await store.editPost(
        id,
        {
          keepImgs: keep,
          newFiles: add,
          title: o.querySelector('#et').value,
          note: o.querySelector('#en').value,
          weight: +o.querySelector('#ew').value || null,
          height: +o.querySelector('#eh').value || null,
        },
        (msg) => (es.textContent = msg)
      );
      backOverlay('ep');
      render(true);
      toast('Đã cập nhật bài đăng!');
    } catch (err) {
      es.textContent = 'Lỗi: ' + (err.message || err);
      btn.disabled = false;
    }
  };
  drawImgs();
}

/* ===== BOTTOM NAV ===== */
function bottomNavHtml() {
  const items = [
    { id: 'cal', label: 'Lịch', icon: IC.cal },
    { id: 'walk', label: 'Đi bộ', icon: IC.walk },
    { id: 'add', label: '', icon: IC.add, cls: 'add' },
    { id: 'body', label: 'Cơ thể', icon: IC.body },
    { id: 'rank', label: 'Xếp hạng', icon: IC.rank },
  ];
  return `<nav class="bnav">${items
    .map((t) => {
      const active = S.tab === t.id ? (t.id === 'walk' ? ' walk-on' : ' on') : '';
      return `<button class="${t.cls || ''}${active}" data-nav="${t.id}">${ic(t.icon, t.cls ? 24 : 21)}${t.label ? `<span>${t.label}</span>` : ''}</button>`;
    })
    .join('')}</nav>`;
}

/* ===== RENDER & EVENT BINDING ===== */
function render(keepScroll = false) {
  const A = $('#app');
  const isWalk = S.tab === 'walk';
  document.body.classList.toggle('walk-mode', isWalk);
  A.classList.toggle('full-bleed', isWalk);

  if (!isWalk) unmountLiveWalkMap();

  if (!store.data.me) {
    A.innerHTML = renderOnboarding();
    $('#ob-start')?.addEventListener('click', async () => {
      const nm = $('#ob-name').value.trim() || 'Bạn';
      await store.createLocalProfile(nm, $('#ob-gender').value);
      render();
      toast('Chào mừng đến với ShareFit!');
    });
    $('#ob-google')?.addEventListener('click', () => triggerGoogleAuth());
    return;
  }

  let viewHtml = '';
  if (S.tab === 'cal') viewHtml = renderCalTab();
  else if (S.tab === 'walk') viewHtml = renderWalkScreenHtml(walkEngine.getSnapshot());
  else if (S.tab === 'add') viewHtml = renderAddTab();
  else if (S.tab === 'body') viewHtml = renderBodyTab();
  else if (S.tab === 'rank') viewHtml = renderRankTab();
  else if (S.tab === 'me') viewHtml = renderProfileTab();

  A.innerHTML = viewHtml + bottomNavHtml();
  if (!keepScroll && !isWalk) window.scrollTo(0, 0);

  // Common bindings
  document.querySelectorAll('[data-nav]').forEach((b) =>
    b.addEventListener('click', () => {
      S.tab = b.dataset.nav;
      S.sub = null;
      render();
    })
  );
  $('#btn-go-me')?.addEventListener('click', () => {
    S.tab = 'me';
    S.sub = null;
    refreshStorageStats();
    render();
  });
  $('#btn-grp-switch')?.addEventListener('click', () => {
    S.tab = 'me';
    S.sub = 'groups';
    render();
  });
  $('#sub-back')?.addEventListener('click', () => {
    S.sub = null;
    render();
  });

  // Walk opens from anywhere (Calendar, Leaderboard, Records, Walk History)
  document.querySelectorAll('[data-open-walk]').forEach((el) =>
    el.addEventListener('click', () => {
      const w = (store.data.walks || []).find((x) => String(x.id) === String(el.dataset.openWalk));
      if (w) openWalkSummary(w, ctx);
    })
  );
  document.querySelectorAll('[data-lb-post]').forEach((el) =>
    el.addEventListener('click', () => {
      const p = store.data.posts.find((x) => String(x.id) === String(el.dataset.lbPost));
      if (p) openLightbox(p, +el.dataset.lbIdx || 0, ctx);
    })
  );

  if (isWalk) {
    mountLiveWalkMap(ctx);
    return;
  }

  // Tab-specific bindings
  if (S.tab === 'cal') bindCalEvents();
  else if (S.tab === 'add') bindAddEvents();
  else if (S.tab === 'body') bindBodyEvents();
  else if (S.tab === 'rank') bindRankEvents();
  else if (S.tab === 'me') bindProfileEvents();
}

function bindCalEvents() {
  $('#inline-upd-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (S.pendingUpdate) openUpdateModal(S.pendingUpdate);
  });
  $('#open-wrapped-0')?.addEventListener('click', () => openWrapped(store.data, 0, ctx));
  document.querySelectorAll('[data-open-story]').forEach((el) => el.addEventListener('click', () => openStoryViewer(+el.dataset.openStory, ctx)));
  $('#cal-prev')?.addEventListener('click', () => {
    S.mon = new Date(S.mon.getFullYear(), S.mon.getMonth() - 1, 1);
    render(true);
  });
  $('#cal-next')?.addEventListener('click', () => {
    S.mon = new Date(S.mon.getFullYear(), S.mon.getMonth() + 1, 1);
    render(true);
  });
  document.querySelectorAll('[data-sel-day]').forEach((el) =>
    el.addEventListener('click', () => {
      S.sel = el.dataset.selDay;
      render(true);
    })
  );
  $('#btn-mkup')?.addEventListener('click', () => {
    S.pd = yestVN();
    S.tab = 'add';
    render();
  });
  $('#empty-go-add')?.addEventListener('click', () => {
    S.tab = 'add';
    render();
  });
  $('#empty-go-walk')?.addEventListener('click', () => {
    S.tab = 'walk';
    render();
  });
  document.querySelectorAll('[data-like-post]').forEach((b) =>
    b.addEventListener('click', async () => {
      await store.toggleLike(+b.dataset.likePost);
      render(true);
    })
  );
  document.querySelectorAll('[data-tg-cmt]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = +b.dataset.tgCmt;
      S.cm[id] = !S.cm[id];
      render(true);
    })
  );
  document.querySelectorAll('[data-send-cmt]').forEach((b) =>
    b.addEventListener('click', async () => {
      const id = +b.dataset.sendCmt;
      const inp = $('#ci-' + id);
      if (!inp?.value.trim()) return;
      await store.addComment(id, inp.value.trim());
      render(true);
    })
  );
  document.querySelectorAll('[data-del-cmt]').forEach((b) =>
    b.addEventListener('click', async () => {
      await store.deleteComment(+b.dataset.delCmt);
      render(true);
    })
  );
  document.querySelectorAll('[data-edit-post]').forEach((b) => b.addEventListener('click', () => openEditPostModal(+b.dataset.editPost)));
  document.querySelectorAll('[data-del-post]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('Xoá bài đăng này? Ảnh trong máy & trên Google Drive cũng sẽ được xoá.')) return;
      await store.deletePost(+b.dataset.delPost);
      render(true);
      toast('Đã xoá bài đăng!');
    })
  );
}

function bindAddEvents() {
  $('#pd0')?.addEventListener('click', () => {
    S.pd = todayVN();
    render(true);
  });
  $('#pd1')?.addEventListener('click', () => {
    S.pd = yestVN();
    render(true);
  });
  $('#post-files')?.addEventListener('change', (e) => {
    S.selectedFiles = [...e.target.files].slice(0, 10);
    render(true);
  });
  $('#btn-submit-post')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const st = $('#post-st');
    if (!S.selectedFiles.length) {
      st.textContent = 'Hãy chọn ít nhất 1 ảnh';
      return;
    }
    btn.disabled = true;
    try {
      const d = S.pd === yestVN() ? yestVN() : todayVN();
      const res = await store.addPost(
        {
          date: d,
          files: S.selectedFiles,
          title: $('#ti').value,
          note: $('#no').value,
          weight: +$('#pw').value || null,
          height: +$('#ph').value || null,
        },
        (msg) => (st.textContent = msg)
      );
      S.selectedFiles = [];
      S.pd = null;
      S.sel = d;
      S.mon = new Date(d + 'T00:00');
      S.tab = 'cal';
      render();
      toast(res.totalSaved > 10240 ? `Đã đăng! Tiết kiệm ${formatBytes(res.totalSaved)} dung lượng.` : 'Đã đăng bài tập thành công!');
    } catch (err) {
      st.textContent = 'Lỗi: ' + (err.message || err);
      btn.disabled = false;
    }
  });
}

function bindBodyEvents() {
  $('#bt-my')?.addEventListener('click', () => {
    S.bt = 'my';
    render(true);
  });
  $('#bt-fr')?.addEventListener('click', () => {
    S.bt = 'fr';
    render(true);
  });
  $('#met-w')?.addEventListener('click', () => {
    S.met = 'w';
    render(true);
  });
  $('#met-b')?.addEventListener('click', () => {
    S.met = 'b';
    render(true);
  });
  $('#btn-save-body')?.addEventListener('click', async () => {
    try {
      await store.saveBody({ weight: +$('#bw').value, height: +$('#bh').value, gender: $('#bg').value });
      render(true);
      toast('Đã lưu chỉ số cơ thể hôm nay!');
    } catch (e) {
      alert(e.message || e);
    }
  });
  if (S.bt === 'fr') bindChartEvents(S, ctx);
}

function bindRankEvents() {
  document.querySelectorAll('[data-rk]').forEach((b) =>
    b.addEventListener('click', () => {
      S.rk = b.dataset.rk;
      render(true);
    })
  );
  $('#rkw-dist')?.addEventListener('click', () => {
    S.rkWalkMode = 'dist';
    render(true);
  });
  $('#rkw-dur')?.addEventListener('click', () => {
    S.rkWalkMode = 'dur';
    render(true);
  });
}

function bindProfileEvents() {
  if (S.sub === 'wlist') {
    document.querySelectorAll('[data-open-wrapped]').forEach((el) => el.addEventListener('click', () => openWrapped(store.data, +el.dataset.openWrapped, ctx)));
    return;
  }
  if (S.sub === 'groups') {
    $('#btn-create-grp')?.addEventListener('click', async () => {
      try {
        const g = await store.createGroup($('#grp-new-name').value);
        render(true);
        toast(`Đã tạo nhóm! Mã mời: ${g.code}`);
      } catch (e) {
        alert(e.message || e);
      }
    });
    $('#btn-join-grp')?.addEventListener('click', async () => {
      try {
        const g = await store.joinGroup($('#grp-join-code').value);
        render(true);
        toast(`Đã tham gia nhóm "${g.name}"!`);
      } catch (e) {
        alert(e.message || e);
      }
    });
    document.querySelectorAll('[data-switch-grp]').forEach((el) =>
      el.addEventListener('click', async () => {
        const val = el.dataset.switchGrp ? +el.dataset.switchGrp : null;
        await store.switchGroup(val);
        render(true);
        toast(val ? 'Đã chuyển sang không gian nhóm!' : 'Đã chuyển sang chế độ Cá nhân');
      })
    );
    document.querySelectorAll('[data-copy-code]').forEach((b) =>
      b.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(b.dataset.copyCode);
          toast('Đã sao chép mã nhóm: ' + b.dataset.copyCode);
        } catch (e) {
          alert('Mã nhóm của bạn: ' + b.dataset.copyCode);
        }
      })
    );
    document.querySelectorAll('[data-leave-grp]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm('Bạn chắc chắn muốn rời nhóm này?')) return;
        await store.leaveGroup(+b.dataset.leaveGrp);
        render(true);
        toast('Đã rời nhóm');
      })
    );
    $('#btn-save-sync')?.addEventListener('click', () => {
      setSyncUrl($('#cfg-sync-url').value);
      render(true);
      toast('Đã lưu địa chỉ máy chủ đồng bộ!');
    });
    $('#btn-google-signin')?.addEventListener('click', () => triggerGoogleAuth());
    return;
  }

  $('#go-groups')?.addEventListener('click', () => {
    S.sub = 'groups';
    render();
  });
  $('#go-walkhist')?.addEventListener('click', () => {
    S.sub = 'walkhist';
    render();
  });
  $('#go-album')?.addEventListener('click', () => {
    S.sub = 'album';
    render();
  });
  $('#go-wlist')?.addEventListener('click', () => {
    S.sub = 'wlist';
    render();
  });

  $('#av-file')?.addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const blob = await openAvatarCropper(f);
    e.target.value = '';
    if (blob) {
      await store.updateProfile({ avatarBlob: blob });
      refreshStorageStats();
      render(true);
      toast('Đã cập nhật ảnh đại diện!');
    }
  });
  $('#btn-del-av')?.addEventListener('click', async () => {
    if (!confirm('Xoá ảnh đại diện?')) return;
    await store.updateProfile({ removeAvatar: true });
    render(true);
  });
  $('#btn-save-name')?.addEventListener('click', async () => {
    await store.updateProfile({ name: $('#prof-name').value });
    render(true);
    toast('Đã lưu tên hiển thị!');
  });

  $('#btn-drive-connect')?.addEventListener('click', async () => {
    try {
      await requestDriveReconnect();
    } catch (e) {
      alert(e.message || e);
    }
  });
  $('#btn-drive-backup')?.addEventListener('click', async () => {
    const st = $('#drive-st');
    try {
      await fullBackupToDrive(store.data, (m) => (st.textContent = m));
      render(true);
    } catch (e) {
      st.textContent = '';
      alert(e.message || e);
    }
  });
  $('#btn-drive-restore')?.addEventListener('click', async () => {
    const st = $('#drive-st');
    try {
      const data = await restoreFromDrive((m) => (st.textContent = m));
      const res = await store.mergeRestoredDriveData(data);
      refreshStorageStats();
      render(true);
      alert(`Khôi phục thành công!\n• +${res.addedPosts} bài đăng\n• +${res.addedWalks} buổi đi bộ\n• +${res.addedLogs} mốc cân nặng`);
    } catch (e) {
      st.textContent = '';
      alert(e.message || e);
    }
  });

  document.querySelectorAll('[data-vr]').forEach((b) =>
    b.addEventListener('click', () => {
      S.vr = +b.dataset.vr;
      render(true);
    })
  );
  $('#btn-gen-vid')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const st = $('#vid-st');
    btn.disabled = true;
    try {
      await generateProgressVideo(store.data, S.vr, (m) => (st.textContent = m));
      st.textContent = 'Đã xuất video thành công!';
    } catch (err) {
      st.textContent = 'Lỗi: ' + (err.message || err);
    }
    btn.disabled = false;
  });

  $('#btn-check-upd')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Đang kiểm tra GitHub...';
    try {
      const info = await checkForUpdate(true);
      if (info.available) {
        S.pendingUpdate = info;
        openUpdateModal(info);
      } else {
        toast(`Bạn đang dùng phiên bản mới nhất (v${S.installedVersion})!`);
      }
    } catch (err) {
      toast('Không kiểm tra được cập nhật: ' + (err.message || err));
    }
    render(true);
  });

  $('#btn-reset-all')?.addEventListener('click', async () => {
    if (!confirm('Xoá toàn bộ dữ liệu ShareFit trên thiết bị này? Thao tác này không thể hoàn tác.')) return;
    await clearAllLocalData();
    clearDriveAuth();
    location.reload();
  });
}

async function triggerGoogleAuth() {
  const syncUrl = getSyncUrl();
  if (!syncUrl) {
    alert('Hãy nhập URL Máy chủ đồng bộ (ShareFit Sync Server) trước khi đăng nhập Google.');
    return;
  }
  const url = `${syncUrl}/auth/mobile?mode=login`;
  if (Capacitor.isNativePlatform()) {
    await Browser.open({ url, presentationStyle: 'popover' });
  } else {
    window.open(url, '_blank');
  }
}

async function refreshStorageStats() {
  try {
    S.storageStats = await getStorageStats();
    if (S.tab === 'me' && !S.sub) render(true);
  } catch (e) {}
}

/* ===== BOOTSTRAP ===== */
async function bootstrap() {
  if (Capacitor.isNativePlatform()) {
    try {
      await StatusBar.setStyle({ style: Style.Dark });
      await StatusBar.setBackgroundColor({ color: '#060910' });
    } catch (e) {}

    // Handle Android hardware Back Button cleanly
    CapApp.addListener('backButton', ({ canGoBack }) => {
      if (overlayStack.length) {
        backOverlay();
        return;
      }
      if (S.sub) {
        S.sub = null;
        render();
        return;
      }
      if (S.tab !== 'cal') {
        S.tab = 'cal';
        render();
        return;
      }
      CapApp.exitApp();
    });

    // Handle Deep Link callback from Google Sign-In / Drive OAuth Chrome Custom Tab
    CapApp.addListener('appUrlOpen', async ({ url }) => {
      if (!url || !url.startsWith('sharefit://auth-callback')) return;
      try {
        await Browser.close();
      } catch (e) {}
      const hash = url.split('#')[1] || url.split('?')[1] || '';
      const params = new URLSearchParams(hash);
      const token = params.get('token');
      const dTok = params.get('drive_token');
      const dExp = +(params.get('drive_exp') || 0);
      if (dTok) setDriveAuth(dTok, dExp || Date.now() + 3500 * 1000);
      if (token) {
        try {
          await store.setCloudSession(token);
          toast('Đăng nhập Google & kết nối Drive thành công!');
        } catch (e) {
          alert('Lỗi đồng bộ tài khoản: ' + (e.message || e));
        }
      } else if (dTok) {
        toast('Đã kết nối Google Drive thành công!');
      }
      render();
    });
  }

  const vInfo = await getInstalledVersionInfo();
  S.installedVersion = vInfo.version;

  await store.init();
  S.sel = store.data.today || todayVN();
  render();
  refreshStorageStats();

  // Confirm OTA bundle booted cleanly (prevents automatic rollback)
  confirmBootSuccess();

  // Background check for GitHub Releases update
  setTimeout(async () => {
    try {
      const upd = await checkForUpdate(false);
      if (upd.available) {
        S.pendingUpdate = upd;
        if (!upd.skipped) openUpdateModal(upd);
        else render(true);
      }
    } catch (e) {}
  }, 2500);
}

bootstrap();
