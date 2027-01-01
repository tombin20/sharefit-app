import './styles/app.css';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { StatusBar } from '@capacitor/status-bar';

import { APP_CONFIG, getSyncUrl, getGithubRepo } from './config.js';
import { formatBytes } from './storage/compress.js';
import { store, parseImgs, todayVN, yestVN } from './services/sync.js';
import { hasValidDriveToken, setDriveAuth, openDriveRefreshFlow } from './services/drive.js';
import {
  confirmBootSuccess,
  getInstalledVersionInfo,
  checkForUpdate,
  skipUpdateVersion,
  applyUpdateInApp,
} from './services/updater.js';
import { renderChartHtml, renderChartFooterControls, bindChartEvents } from './features/charts.js';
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
import { hapticLight, hapticMedium } from './services/haptics.js';
import { sharePostCardPng } from './features/shareCards.js';
import { openBeforeAfterModal } from './features/beforeAfter.js';
import { buildNotifications, openNotificationsModal } from './features/notifications.js';
import { openGroupInviteModal } from './features/socialShare.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ic = (p, z = 22) =>
  `<svg viewBox="0 0 24 24" width="${z}" height="${z}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;

const IC = {
  cal: '<rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  body: '<path d="M3 3v18h18"/><path d="M7 14l4-4 3 3 5-6"/>',
  rank: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
};

const S = {
  tab: 'cal',
  sub: null,
  sel: todayVN(),
  mon: new Date(),
  pd: null,
  met: 'w',
  rg: 30,
  cmp: false,
  cA: null,
  cB: null,
  sh: null,
  rk: 'streak',
  cm: {},
  vr: 0,
  pendingUpdate: null,
  installedVersion: APP_CONFIG.APP_VERSION,
  selectedFiles: [],
  albumQuery: '',
  bodyHistRange: 7,
  oledMode: localStorage.getItem('sf_oled') === '1',
  loading: false,
};

function applyThemeMode() {
  document.documentElement.dataset.theme = S.oledMode ? 'oled' : 'dark';
  if (Capacitor.isNativePlatform()) {
    StatusBar.setBackgroundColor({ color: S.oledMode ? '#000000' : '#080c14' }).catch(() => {});
  }
}
applyThemeMode();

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
  if (u?.avatar) return `<img class="av" ${st} src="${esc(u.avatar)}" referrerpolicy="no-referrer">`;
  return `<div class="av ini" ${st}>${esc((u?.name || '?')[0].toUpperCase())}</div>`;
}

function userStats(uid) {
  const d = store.data;
  const ds = [...new Set(d.posts.filter((p) => p.user_id === uid).map((p) => p.date))].sort();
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
};

function handleDriveError(err) {
  const msg = String(err?.message || err || '');
  if (msg.includes('DRIVE_TOKEN_EXPIRED')) {
    if (confirm('Phiên kết nối Google Drive đã hết hạn (sau 1 giờ). Bấm OK để xác nhận nhanh Google Drive rồi thử lại nhé!')) {
      openDriveRefreshFlow().catch((e) => alert(e.message || e));
    }
    return true;
  }
  return false;
}

/* ===== MANDATORY GOOGLE SIGN-IN SCREEN ===== */
function renderLoginScreen() {
  return `<div class="login-shell">
    <div class="login-hero">
      <img src="./icon-192.png" alt="ShareFit">
      <h1>ShareFit</h1>
      <p>Cùng nhau giữ lịch tập &amp; chia sẻ tiến trình mỗi ngày</p>
    </div>
    <div class="login-card">
      <h3 style="margin:0 0 8px;font-size:17px;color:var(--ink)">Đăng nhập để bắt đầu</h3>
      <p class="t-muted t-sm" style="margin:0 0 18px;line-height:1.55">
        ShareFit sử dụng tài khoản Google để tự động lưu toàn bộ ảnh và dữ liệu tập luyện trực tiếp lên <b>Google Drive của riêng bạn</b> (không làm nặng bộ nhớ máy) và đồng bộ nhóm với bạn bè.
      </p>

      <div class="sf-link-row" style="cursor:default;box-shadow:none;background:var(--surface-soft)">
        <div class="sf-ico emerald">☁️</div>
        <div class="sf-row-mid"><b>Lưu trực tiếp Google Drive</b><span>Tự động thêm &amp; xoá ảnh chuẩn WebP siêu nhẹ</span></div>
      </div>
      <div class="sf-link-row" style="cursor:default;box-shadow:none;background:var(--surface-soft);margin-bottom:18px">
        <div class="sf-ico amber">👥</div>
        <div class="sf-row-mid"><b>Chia sẻ nhóm bằng mã mời</b><span>Xem lịch tập, ảnh, chuỗi ngày &amp; cân nặng cùng bạn bè</span></div>
      </div>

      <button class="google-btn" id="btn-google-login">
        <svg viewBox="0 0 24 24" width="20" height="20"><path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"/></svg>
        Đăng nhập bằng Google
      </button>
      <p class="t-muted t-xs" style="text-align:center;margin:12px 0 0;line-height:1.45">
        Chỉ cấp quyền <code>drive.file</code> (ShareFit chỉ truy cập duy nhất thư mục dữ liệu do chính app tạo ra).
      </p>
    </div>
  </div>`;
}

/* ===== TOP APP BAR ===== */
function topBarHtml() {
  const d = store.data;
  const me = getUser(d.me);
  const activeGrp = (d.groups || []).find((g) => g.id === d.activeGroupId);
  const grpLabel = activeGrp ? `👥 ${esc(activeGrp.name)}` : '👤 Cá nhân';
  const notifs = buildNotifications(d, getUser);
  const lastSeen = +(localStorage.getItem('sf_notif_seen') || 0);
  const hasUnread = notifs.some((n) => (n.ts || 0) > lastSeen);
  return `<div class="topbar">
    <div class="brand">
      <img src="./icon-192.png" alt="ShareFit">
      <div class="brand-txt">
        <b>ShareFit</b>
        <small>v${esc(S.installedVersion)} · Drive ${hasValidDriveToken() ? '✓' : '↻'}</small>
      </div>
    </div>
    <div class="top-actions">
      <button class="grp-pill ${activeGrp ? '' : 'personal'}" id="btn-grp-switch">${grpLabel} ▾</button>
      <button class="bell-btn" id="btn-open-notifs" title="Thông báo hoạt động">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
        ${hasUnread ? '<span class="bell-dot"></span>' : ''}
      </button>
      <button class="av-btn ${S.tab === 'me' ? 'active' : ''}" id="btn-go-me" title="Hồ sơ">
        ${avatarHtml(me, 34)}
        ${S.pendingUpdate ? '<span class="upd-dot"></span>' : ''}
      </button>
    </div>
  </div>`;
}

/* ===== POST CARD ===== */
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
      ? `<div class="media-wrap"><div class="media-strip">${imgs
          .map((uRef, idx) => `<img class="post-img" loading="lazy" referrerpolicy="no-referrer" src="${esc(uRef)}" data-lb-post="${p.id}" data-lb-idx="${idx}">`)
          .join('')}</div><span class="media-count">${imgs.length} ảnh</span></div>`
      : `<div class="media-wrap"><img class="post-img" loading="lazy" referrerpolicy="no-referrer" src="${esc(imgs[0])}" data-lb-post="${p.id}" data-lb-idx="0"></div>`;

  return `<div class="sf-card">
    <div class="sf-row">
      ${avatarHtml(u, 42)}
      <div class="sf-flex">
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
          ? `<button data-edit-post="${p.id}" style="padding:6px 11px;font-size:12px">Sửa</button>
             <button data-del-post="${p.id}" style="padding:6px 11px;font-size:12px" class="btn-danger">Xoá</button>`
          : ''
      }
    </div>
    ${p.title ? `<div class="post-title">${esc(p.title)}</div>` : ''}
    ${p.note ? `<div class="post-note">${esc(p.note)}</div>` : ''}
    ${mediaHtml}
    ${(() => {
      const rxList = (d.reactions || []).filter((r) => r.target_type === 'post' && r.target_id === p.id);
      const emojis = ['❤️', '🔥', '💪', '👏'];
      return `<div class="rx-bar">
        ${emojis
          .map((em) => {
            const byEm = rxList.filter((r) => r.emoji === em);
            const cnt = em === '❤️' ? byEm.length + likes.filter((l) => !byEm.some((r) => r.user_id === l.user_id)).length : byEm.length;
            const on = em === '❤️' ? byEm.some((r) => r.user_id === d.me) || liked : byEm.some((r) => r.user_id === d.me);
            return `<button class="rx-btn ${on ? 'on' : ''}" data-rx-post="${p.id}" data-rx-em="${em}">${em}${cnt ? `<span>${cnt}</span>` : ''}</button>`;
          })
          .join('')}
        <button class="rx-btn" style="margin-left:auto" data-tg-cmt="${p.id}">
          ${ic('<path d="M21 12a8 8 0 0 1-11.7 7L3 21l2-5.5A8 8 0 1 1 21 12z"/>', 16)}
          <span>${cmts.length}</span>
        </button>
        <button class="rx-btn" data-share-post="${p.id}" title="Lưu thẻ ảnh Story PNG">📤</button>
      </div>`;
    })()}
    ${
      likes.length
        ? `<div class="t-muted t-xs" style="margin-top:8px">❤ ${likes
            .slice(0, 3)
            .map((l) => esc(getUser(l.user_id).name))
            .join(', ')}${likes.length > 3 ? ` và ${likes.length - 3} người khác` : ''}</div>`
        : ''
    }
    ${
      S.cm[p.id]
        ? `<div class="cmt-list">
            ${cmts
              .map((c) => {
                const cu = getUser(c.user_id);
                return `<div class="cmt-row">${avatarHtml(cu, 30)}<div class="cmt-bubble"><b>${esc(cu.name)}</b><br>${esc(c.text)}</div>${
                  c.user_id === d.me || p.user_id === d.me ? `<button data-del-cmt="${c.id}" style="padding:4px 10px">×</button>` : ''
                }</div>`;
              })
              .join('')}
            <div class="sf-row" style="margin-top:8px">
              <input id="ci-${p.id}" maxlength="300" placeholder="Viết bình luận..." style="margin:0">
              <button class="btn-primary" data-send-cmt="${p.id}">Gửi</button>
            </div>
          </div>`
        : ''
    }
  </div>`;
}

/* ===== HOME / CALENDAR TAB (MINIMAL & CLEAN!) ===== */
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
    <div class="st-item" id="open-wrapped-0"><div class="rg${wkSeen ? ' sn' : ''}"><div class="bdg">${BADGE(48)}</div></div><span>Wrapped</span></div>
    ${sGroups
      .map(
        (g, i) =>
          `<div class="st-item" data-open-story="${i}"><div class="rg${g.un ? '' : ' sn'}">${avatarHtml(getUser(g.id), 54)}</div><span>${esc(g.id === d.me ? 'Bạn' : getUser(g.id).name)}</span></div>`
      )
      .join('')}
  </div>`;

  const whoHtml =
    d.users.length > 1
      ? `<div class="who">${d.users
          .map((u) => ({ u, ...userStats(u.id) }))
          .sort((a, b) => (a.u.id === d.me ? -1 : b.u.id === d.me ? 1 : b.cur - a.cur || b.days - a.days))
          .map((e) => `<div class="u">${avatarHtml(e.u, 36)}<div><b>${esc(e.u.name)}</b><div class="sub-s"><span class="fl">🔥 ${e.cur}</span> · ${e.days} ngày</div></div></div>`)
          .join('')}</div>`
      : '';

  let cells = '';
  for (let day = 1; day <= n; day++) {
    const k = `${y}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const ps = d.posts.filter((p) => p.date === k);
    const uids = [...new Set(ps.map((p) => p.user_id))];
    cells += `<div class="cal-cell${k === S.sel ? ' sel' : ''}${k === d.today ? ' td' : ''}${uids.length ? ' dn' : ''}" data-sel-day="${k}">
      <b>${day}</b>
      <div class="cal-th">${uids.slice(0, 3).map((id) => avatarHtml(getUser(id), 18)).join('')}</div>
    </div>`;
  }

  const selPosts = d.posts.filter((p) => p.date === S.sel);
  const canMk = S.sel === yestVN() && !d.posts.some((p) => p.user_id === d.me && p.date === S.sel);

  return `
    ${topBarHtml()}

    ${
      d.hidden_new_items > 0
        ? `<div class="sf-card" style="background:var(--surface-tint);border-color:rgba(56,189,248,0.35);padding:12px 14px;font-size:13px">✨ Có ${d.hidden_new_items} nội dung từ phiên bản mới chưa hiển thị. <a href="#" id="inline-upd-link" style="color:var(--blue);font-weight:800">Cập nhật ngay</a></div>`
        : ''
    }

    ${storiesHtml}
    ${whoHtml}

    <div class="cal-box">
      <div class="cal-hd">
        <button id="cal-prev">‹</button>
        <b>Tháng ${mo + 1}, ${y}</b>
        <button id="cal-next">›</button>
      </div>
      <div class="cal-grid">
        ${'CN,T2,T3,T4,T5,T6,T7'.split(',').map((x) => `<i>${x}</i>`).join('')}
        ${'<div></div>'.repeat(f)}
        ${cells}
      </div>
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;margin:18px 0 8px">
      <h3 style="margin:0">Ngày ${S.sel.split('-').reverse().join('/')}</h3>
      <span class="t-muted t-xs">${selPosts.length} bài đăng</span>
    </div>

    ${canMk ? `<button class="btn-primary btn-full" style="margin-bottom:10px" id="btn-mkup">⏪ Đăng bù ngày này để giữ chuỗi</button>` : ''}
    ${selPosts.map(renderPostCard).join('')}
    ${
      !selPosts.length
        ? `<div class="sf-card" style="text-align:center;padding:22px 16px">
            <div class="t-muted t-sm">Chưa có bài đăng nào trong ngày này.</div>
            <button class="btn-primary" id="empty-go-add" style="margin-top:14px">+ Đăng ảnh tập</button>
          </div>`
        : ''
    }
  `;
}

/* ===== ADD POST TAB (SIMPLE & CLEAN!) ===== */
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
    <div class="sf-card t-sm" style="margin-top:0;background:var(--surface-tint);border-color:rgba(56,189,248,0.28)">
      Đăng cho ngày: <b>${fd(S.pd)}</b>
      <div class="t-xs t-muted" style="margin-top:4px">Ảnh sẽ được nén WebP siêu nhẹ và lưu thẳng lên thư mục <b>ShareFit Data</b> trên Google Drive của bạn.</div>
    </div>
    <label class="drop-zone" for="post-files">
      <div id="pvs" class="drop-pvs">${S.selectedFiles.map((f) => `<img src="${URL.createObjectURL(f)}">`).join('')}</div>
      <span id="pt" class="drop-prompt" ${S.selectedFiles.length ? 'hidden' : ''}>
        ${ic(IC.add, 34)}
        <b>Chạm để chọn ảnh</b>
        <small class="t-muted">Chọn tối đa 10 ảnh · Lưu trực tiếp lên Google Drive</small>
      </span>
    </label>
    <input id="post-files" type="file" accept="image/*" multiple hidden>

    <div class="sf-card">
      <label class="fld-lbl">Tiêu đề</label>
      <input id="ti" maxlength="80" placeholder="VD: Buổi tập hôm nay">
      <label class="fld-lbl">Ghi chú</label>
      <textarea id="no" rows="3" maxlength="500" placeholder="Cảm nhận buổi tập hôm nay..."></textarea>
      <div class="sf-grid-2">
        <div><label class="fld-lbl">Cân nặng (kg)</label><input id="pw" type="number" step="0.1" placeholder="Tuỳ chọn"></div>
        <div><label class="fld-lbl">Chiều cao (cm)</label><input id="ph" type="number" step="0.1" placeholder="Tuỳ chọn"></div>
      </div>
      <button class="btn-primary btn-full" id="btn-submit-post">Đăng bài lên Drive</button>
      <p id="post-st" class="t-muted t-xs" style="text-align:center;margin:10px 0 0"></p>
    </div>
  `;
}

/* ===== BODY & PROGRESSION TAB (PURE WEIGHT & BMI!) ===== */
function renderBodyTab() {
  const d = store.data;
  const me = getUser(d.me);
  const L = d.logs.filter((l) => l.user_id === me.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  const t = L.find((l) => l.date === d.today);
  const l0 = L[0];
  const fd = (dt) => dt.split('-').reverse().join('/');
  const bmi = l0 ? (l0.weight / (l0.height / 100) ** 2).toFixed(1) : '–';
  const bmiStatus = l0
    ? +bmi < 18.5
      ? 'Thiếu cân'
      : +bmi < 23
        ? 'Cân đối'
        : +bmi < 25
          ? 'Hơi thừa cân'
          : 'Thừa cân'
    : 'Chưa có dữ liệu';

  return `
    ${topBarHtml()}
    <div class="prog-hero">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <b style="font-size:19px;font-weight:900">Tiến trình cơ thể</b>
        <div class="tabs" style="margin:0;width:160px">
          <button class="${S.met === 'w' ? 'on' : ''}" id="met-w" style="padding:6px 4px;font-size:11.5px">Cân nặng</button>
          <button class="${S.met === 'b' ? 'on' : ''}" id="met-b" style="padding:6px 4px;font-size:11.5px">BMI</button>
        </div>
      </div>
      ${renderChartHtml(S, ctx, true)}
    </div>

    <div class="prog-float-grid">
      <div class="prog-stat-card">
        <div class="lbl">⚖️ Cân nặng</div>
        <div class="val">${l0 ? l0.weight : '–'}<span style="font-size:14px;font-weight:700;color:var(--muted)"> kg</span></div>
        <div class="sub">${l0 ? fd(l0.date) : 'Chưa nhập'}</div>
      </div>
      <div class="prog-stat-card">
        <div class="lbl">💙 Chỉ số BMI</div>
        <div class="val">${bmi}</div>
        <div class="sub">${bmiStatus}${l0 ? ' · ' + l0.height + 'cm' : ''}</div>
      </div>
    </div>

    ${renderChartFooterControls(S, ctx)}

    <h3>Cập nhật hôm nay · ${fd(d.today)}</h3>
    <div class="sf-card">
      ${t ? `<p class="t-muted t-xs" style="margin:0 0 10px">Hôm nay bạn đã ghi ${t.weight} kg. Nhập mới sẽ cập nhật lại.</p>` : ''}
      <label class="fld-lbl">Giới tính</label>
      <select id="bg">
        <option value="">Chọn</option>
        <option value="Nam" ${me.gender === 'Nam' ? 'selected' : ''}>Nam</option>
        <option value="Nữ" ${me.gender === 'Nữ' ? 'selected' : ''}>Nữ</option>
      </select>
      <div class="sf-grid-2">
        <div><label class="fld-lbl">Chiều cao (cm)</label><input id="bh" type="number" step="0.1" value="${l0?.height || ''}"></div>
        <div><label class="fld-lbl">Cân nặng (kg)</label><input id="bw" type="number" step="0.1" value="${t?.weight || ''}"></div>
      </div>
      <button class="btn-primary btn-full" id="btn-save-body">Lưu chỉ số hôm nay</button>
    </div>

    <div class="sf-row" style="justify-content:space-between;margin:18px 0 8px">
      <h3 style="margin:0">Lịch sử cân nặng</h3>
      <div class="ctb" style="margin:0">
        <button data-bhr="7" class="${S.bodyHistRange === 7 ? 'on' : ''}" style="padding:4px 10px;font-size:11px">7 ngày</button>
        <button data-bhr="30" class="${S.bodyHistRange === 30 ? 'on' : ''}" style="padding:4px 10px;font-size:11px">30 ngày</button>
        <button data-bhr="0" class="${S.bodyHistRange === 0 ? 'on' : ''}" style="padding:4px 10px;font-size:11px">Tất cả</button>
      </div>
    </div>
    ${(() => {
      const cutoff = S.bodyHistRange ? wkD(Date.parse(d.today) - (S.bodyHistRange - 1) * WKD) : '';
      const filtered = S.bodyHistRange ? L.filter((l) => l.date >= cutoff) : L;
      if (!filtered.length) return '<div class="sf-card t-muted t-sm" style="text-align:center;padding:20px">Chưa có mốc cân nặng nào trong giai đoạn này.</div>';
      return filtered
        .map((l) => {
          const origIdx = L.indexOf(l);
          const prev = L[origIdx + 1];
          let deltaHtml = '';
          if (prev && prev.weight) {
            const diff = +(l.weight - prev.weight).toFixed(1);
            const cls = diff < 0 ? 'down' : diff > 0 ? 'up' : 'flat';
            const txt = diff === 0 ? '0.0' : `${diff > 0 ? '+' : ''}${diff} kg`;
            deltaHtml = `<span class="delta-pill ${cls}">${txt}</span>`;
          }
          return `<div class="sf-card sf-row" style="padding:12px 16px;margin:8px 0">
            <span class="sf-flex" style="font-weight:700">${fd(l.date)}</span>
            ${deltaHtml}
            <b style="color:var(--blue)">${l.weight} kg</b>
            <span class="t-muted t-sm">${l.height} cm</span>
          </div>`;
        })
        .join('');
    })()}
  `;
}

/* ===== LEADERBOARD & RECORDS TAB (3 CLEAN TABS!) ===== */
function buildRecords() {
  const d = store.data;
  const us = d.users;
  const R = [];
  const rcDM = (dt) => dt.split('-').reverse().join('/');
  const rcS = (dt) => rcDM(dt).slice(0, 5);

  const byU = us.map((u) => {
    const ds = [...new Set(d.posts.filter((p) => p.user_id === u.id).map((p) => p.date))].sort();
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

  let h = top((x) => x.st.n);
  if (h.length) {
    const f = [...h].sort((a, b) => a.st.e.localeCompare(b.st.e))[0];
    R.push({ ic: '🔥', tone: 'amber', t: 'Chuỗi dài nhất', v: f.st.n + ' ngày', s: rcS(f.st.s) + ' – ' + rcDM(f.st.e), who: h.map((x) => x.u), d: f.st.e });
  }
  h = top((x) => x.bw.n);
  if (h.length) {
    const f = [...h].sort((a, b) => a.bw.m.localeCompare(b.bw.m))[0];
    const sun = wkD(Date.parse(f.bw.m) + 6 * WKD);
    R.push({ ic: '📅', tone: 'sky', t: 'Tuần tập nhiều nhất', v: f.bw.n + '/7 buổi', s: 'Tuần ' + rcS(f.bw.m) + ' – ' + rcDM(sun), who: h.map((x) => x.u), d: sun });
  }
  h = top((x) => x.days);
  if (h.length) R.push({ ic: '💪', tone: 'emerald', t: 'Tổng ngày tập nhiều nhất', v: h[0].days + ' ngày', s: 'Tính từ lúc bắt đầu', who: h.map((x) => x.u), d: null });

  h = top((x) => (x.loss > 0.049 ? x.loss : 0));
  if (h.length) {
    const f = h[0];
    R.push({ ic: '⚖️', tone: 'teal', t: 'Giảm cân nhiều nhất', v: '−' + f.loss.toFixed(1) + ' kg', s: `${f.a.y.toFixed(1)} → ${f.b.y.toFixed(1)} kg`, who: h.map((x) => x.u), d: wkD(f.b.t) });
  }

  const lc = {};
  d.likes.forEach((l) => (lc[l.post_id] = (lc[l.post_id] || 0) + 1));
  const lp = d.posts.filter((p) => lc[p.id]).sort((a, b) => lc[b.id] - lc[a.id] || a.created - b.created)[0];
  if (lp) R.push({ ic: '❤️', tone: 'rose', t: 'Bài nhiều tim nhất', v: lc[lp.id] + ' tim', s: rcDM(lp.date) + (lp.title ? ' · ' + lp.title : ''), who: [getUser(lp.user_id)], d: lp.date, pid: lp.id });

  const dm = {};
  d.posts.forEach((p) => (dm[p.date] = dm[p.date] || new Set()).add(p.user_id));
  const bd = Object.keys(dm)
    .sort()
    .reduce((b, dt) => (!b || dm[dt].size > dm[b].size ? dt : b), null);
  if (bd) {
    const cnt = dm[bd].size;
    R.push({ ic: '🎉', tone: 'amber', t: 'Ngày đông vui nhất', v: cnt === us.length && cnt > 1 ? 'Cả nhóm' : cnt + ' người', s: rcDM(bd) + ' · cùng tập', who: [...dm[bd]].map(getUser), d: bd });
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
          const clickAttr = r.pid ? `data-lb-post="${r.pid}" data-lb-idx="0"` : '';
          return `<div class="rc-card ${clickAttr ? 'clickable' : ''}" ${clickAttr}>
            <div class="sf-ico ${r.tone || 'emerald'}">${r.ic}</div>
            <div class="rc-mid"><small>${r.t}${isNew(r.d) ? '<em>MỚI</em>' : ''}</small><b>${esc(r.v)}</b><span class="rc-sub">${esc(r.s)}</span></div>
            <div class="rc-who"><div class="rc-avs">${r.who.slice(0, 3).map((u) => avatarHtml(u, 30)).join('')}</div><span>${esc(nm)}</span></div>
          </div>`;
        }).join('')
      : '<div class="sf-card t-muted t-sm" style="text-align:center;padding:24px">Chưa có kỷ lục nào. Hãy đăng bài tập đầu tiên ngay!</div>';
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
      (e) => `<div class="rk-card${e.r === 1 ? ' top' : ''}">
        <div class="rk-num">${['🥇', '🥈', '🥉'][e.r - 1] || e.r}</div>
        ${avatarHtml(e.u, 40)}
        <div class="rk-mid"><b>${esc(e.u.name)}</b><span class="rk-sub">Hiện tại 🔥 ${e.cur} · Dài nhất ${e.best} · ${e.days} ngày</span></div>
        <div class="rk-val">${S.rk === 'streak' ? e.best : e.days}</div>
      </div>`
    ).join('');
  }

  return `
    ${topBarHtml()}
    <h2>Xếp hạng &amp; Kỷ lục</h2>
    <div class="tabs">
      <button class="${S.rk === 'streak' ? 'on' : ''}" data-rk="streak">Chuỗi</button>
      <button class="${S.rk === 'days' ? 'on' : ''}" data-rk="days">Ngày tập</button>
      <button class="${S.rk === 'rec' ? 'on' : ''}" data-rk="rec">Kỷ lục</button>
    </div>
    ${bodyHtml}
  `;
}

/* ===== PROFILE TAB & SUBPAGES (CLEAN & ESSENTIAL!) ===== */
function renderProfileTab() {
  const d = store.data;

  if (S.sub === 'album') {
    const q = (S.albumQuery || '').trim().toLowerCase();
    const allPs = d.posts.filter((p) => p.user_id === d.me).sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
    const ps = q
      ? allPs.filter((p) => `${p.title || ''} ${p.note || ''} ${p.date || ''}`.toLowerCase().includes(q))
      : allPs;
    const totalImgs = ps.reduce((s, p) => s + parseImgs(p).length, 0);
    return `
      <div class="sub-hd"><button id="sub-back">‹</button><h2 style="flex:1">Album ảnh (${totalImgs})</h2>${allPs.length >= 2 ? '<button class="btn-soft" id="btn-open-ba" style="width:auto;height:36px;padding:0 11px;font-size:12px">🪞 Trước &amp; Sau</button>' : ''}</div>
      <input id="album-search" placeholder="🔍 Tìm theo tiêu đề, ghi chú, ngày..." value="${esc(S.albumQuery || '')}" style="margin-bottom:12px">
      ${
        ps.length
          ? `<div class="alg">${ps
              .flatMap((p) =>
                parseImgs(p).map(
                  (u, idx) =>
                    `<div class="al-i" data-lb-post="${p.id}" data-lb-idx="${idx}"><img loading="lazy" referrerpolicy="no-referrer" src="${esc(u)}"><span>${p.date.slice(8)}/${p.date.slice(5, 7)}</span></div>`
                )
              )
              .join('')}</div>`
          : '<div class="sf-card t-muted t-sm" style="text-align:center;padding:24px">Chưa có ảnh nào khớp tìm kiếm.</div>'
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
      tiles += `<div class="wlt wc${k % 4}" data-open-wrapped="${k}"><span class="bd">${BADGE(26)}</span><b>${st.sess}/7</b><small>buổi tập</small><i>${wkDM(s)} – ${wkDM(s + 6 * WKD)}</i></div>`;
    }
    return `
      <div class="sub-hd"><button id="sub-back">‹</button><h2>Wrapped cũ</h2></div>
      ${tiles ? `<p class="t-muted t-sm" style="margin:0 0 12px">Chạm vào một tuần để xem lại thẻ tổng kết</p><div class="alg" style="gap:8px">${tiles}</div>` : '<div class="sf-card t-muted t-sm" style="text-align:center;padding:24px">Chưa có Wrapped cũ. Wrapped mới được tạo mỗi sáng thứ 2 hàng tuần.</div>'}
    `;
  }

  if (S.sub === 'groups') {
    const grps = d.groups || [];
    return `
      <div class="sub-hd"><button id="sub-back">‹</button><h2>Nhóm ShareFit</h2></div>
      <p class="t-muted t-sm" style="margin:0 0 12px">Tạo nhóm lấy mã mời 6 ký tự hoặc nhập mã của bạn bè để cùng xem lịch tập, bài đăng, chuỗi ngày &amp; biểu đồ cân nặng của nhau.</p>

      <div class="sf-card">
        <label class="fld-lbl">Tạo nhóm mới</label>
        <input id="grp-new-name" maxlength="40" placeholder="VD: Hội tập gym buổi tối">
        <button class="btn-primary btn-full" id="btn-create-grp">Tạo nhóm &amp; lấy mã mời</button>
      </div>

      <div class="sf-card">
        <label class="fld-lbl">Tham gia bằng mã nhóm</label>
        <input id="grp-join-code" maxlength="10" placeholder="Nhập mã 6 ký tự (VD: SF7K9X)" style="text-transform:uppercase;letter-spacing:0.1em">
        <button class="btn-soft btn-full" id="btn-join-grp">Tham gia nhóm</button>
      </div>

      <h3>Không gian của bạn</h3>
      <div class="sf-link-row" style="${!d.activeGroupId ? 'border-color:var(--blue);background:var(--surface-tint)' : ''}" data-switch-grp="">
        <div class="sf-ico emerald">👤</div>
        <div class="sf-row-mid"><b>Chế độ Cá nhân</b><span>Chỉ hiển thị dữ liệu của riêng bạn</span></div>
        <div class="sf-row-end">${!d.activeGroupId ? '✓ Đang dùng' : 'Chọn ›'}</div>
      </div>

      ${grps
        .map(
          (g) => `<div class="sf-card" style="${d.activeGroupId === g.id ? 'border-color:var(--blue)' : ''}">
            <div class="sf-row">
              <div class="sf-ico teal">👥</div>
              <div class="sf-flex" data-switch-grp="${g.id}" style="cursor:pointer">
                <b>${esc(g.name)}</b>
                <div class="t-muted t-xs">${g.member_count || 1} thành viên</div>
              </div>
              <button class="${d.activeGroupId === g.id ? 'btn-primary' : 'btn-soft'}" style="padding:7px 12px;font-size:12px" data-switch-grp="${g.id}">${d.activeGroupId === g.id ? '✓ Đang xem' : 'Chuyển tới'}</button>
            </div>
            <div class="code-box">
              <div><div class="t-muted t-xs">Mã mời nhóm</div><code>${esc(g.code)}</code></div>
              <div style="display:flex;gap:6px">
                <button class="btn-primary" style="padding:8px 11px;font-size:12px" data-qr-grp="${g.id}">🎟️ Thẻ QR</button>
                <button class="btn-soft" style="padding:8px 10px;font-size:12px" data-copy-code="${esc(g.code)}">Copy</button>
              </div>
            </div>
            <button class="btn-danger btn-full" style="padding:9px;font-size:12.5px" data-leave-grp="${g.id}">Rời nhóm</button>
          </div>`
        )
        .join('')}
    `;
  }

  const u = getUser(d.me);
  const myPosts = d.posts.filter((p) => p.user_id === d.me);
  const mySt = userStats(d.me);
  const fr = buildVideoPlan(d, S.vr);
  const lastDrive = localStorage.getItem('sf_drive_last_sync');

  return `
    ${topBarHtml()}
    <div class="hero-card" style="padding:20px">
      <div class="sf-row">
        ${avatarHtml(u, 64)}
        <div class="sf-flex">
          <div style="font-size:20px;font-weight:900">${esc(u.name)}</div>
          <div style="font-size:12px;opacity:.88;margin-top:2px">Google Drive: ${hasValidDriveToken() ? 'Đã kết nối ✓' : 'Cần làm mới ↻'}</div>
          <div style="display:flex;gap:8px;margin-top:10px">
            <label for="av-file" style="background:rgba(255,255,255,0.22);color:#fff;padding:6px 12px;border-radius:999px;font-size:12px;font-weight:700;cursor:pointer">Đổi ảnh đại diện</label>
            ${u.avatar ? '<button id="btn-del-av" style="background:rgba(0,0,0,0.18);border:0;color:#fff;padding:6px 11px;border-radius:999px;font-size:12px">Xoá ảnh</button>' : ''}
          </div>
          <input type="file" id="av-file" accept="image/*" hidden>
        </div>
      </div>
      <div class="hero-metrics">
        <div><small>Tổng ngày tập</small><b>${mySt.days}</b></div>
        <div><small>Chuỗi hiện tại</small><b>🔥 ${mySt.cur}</b></div>
        <div><small>Chuỗi kỷ lục</small><b>${mySt.best}</b></div>
      </div>
    </div>

    <div class="sf-card">
      <label class="fld-lbl">Tên hiển thị</label>
      <div class="sf-row">
        <input id="prof-name" value="${esc(u.name)}" maxlength="30" style="margin:0">
        <button class="btn-primary" id="btn-save-name">Lưu</button>
      </div>
    </div>

    <div class="sf-link-row" id="go-groups">
      <div class="sf-ico emerald">👥</div>
      <div class="sf-row-mid"><b>Nhóm ShareFit</b><span>Tạo nhóm lấy mã hoặc nhập mã tham gia</span></div>
      <div class="sf-row-end">${(d.groups || []).length} nhóm ›</div>
    </div>

    <div class="sf-link-row" id="go-album">
      <div class="sf-ico sky">🖼️</div>
      <div class="sf-row-mid"><b>Album ảnh</b><span>Toàn bộ ảnh bài tập lưu trên Google Drive</span></div>
      <div class="sf-row-end">${myPosts.length} bài ›</div>
    </div>

    <div class="sf-link-row" id="go-wlist">
      <div class="sf-ico amber">🏅</div>
      <div class="sf-row-mid"><b>Wrapped cũ</b><span>Xem lại tổng kết các tuần trước</span></div>
      <div class="sf-row-end">${wkData(d, 0).maxK} tuần ›</div>
    </div>

    <div class="sf-card">
      <div class="sf-row" style="margin-bottom:8px">
        <div class="sf-ico emerald">☁️</div>
        <div class="sf-flex">
          <b>Lưu trữ Google Drive</b>
          <div class="t-muted t-xs">Thư mục "ShareFit Data"${lastDrive ? ' · ' + new Date(+lastDrive).toLocaleTimeString('vi-VN') : ''}</div>
        </div>
      </div>
      <p class="t-muted t-xs" style="margin:0 0 12px">Mọi ảnh &amp; dữ liệu được lưu trực tiếp lên Google Drive của bạn (không chiếm dung lượng máy). Xoá bài sẽ tự động xoá ảnh trên Drive.</p>
      <div class="sf-grid-2">
        <button class="btn-soft" id="btn-drive-refresh">Làm mới Drive</button>
        <button class="btn-soft" id="btn-drive-restore">Khôi phục từ Drive</button>
      </div>
    </div>

    <div class="sf-card">
      <b>🎬 Video quá trình tập</b>
      <p class="t-muted t-xs" style="margin:5px 0 10px">Ghép ảnh các ngày tập thành video ngắn kèm ngày &amp; cân nặng.</p>
      <div class="ctb" style="margin:0 0 8px">
        <button class="${S.vr === 7 ? 'on' : ''}" data-vr="7">7 ngày</button>
        <button class="${S.vr === 30 ? 'on' : ''}" data-vr="30">30 ngày</button>
        <button class="${S.vr === 0 ? 'on' : ''}" data-vr="0">Tất cả</button>
      </div>
      <div class="t-muted t-xs" style="margin-bottom:8px">${fr.length} ngày có ảnh${fr.length < 2 ? ' (cần tối thiểu 2 ngày)' : ''}</div>
      <button class="btn-primary btn-full" id="btn-gen-vid" ${fr.length < 2 ? 'disabled' : ''}>Tạo video quá trình</button>
      <div id="vid-st" class="t-muted t-xs" style="margin-top:6px"></div>
    </div>

    <div class="sf-link-row" id="btn-toggle-oled">
      <div class="sf-ico sky">🌙</div>
      <div class="sf-row-mid"><b>Chế độ nền đen OLED</b><span>Tiết kiệm pin tối đa trên màn AMOLED Android</span></div>
      <div class="sf-row-end">${S.oledMode ? 'Đang bật ✓' : 'Đang tắt'}</div>
    </div>

    <div class="sf-card">
      <b>🚀 Cập nhật ứng dụng (OTA)</b>
      <p class="t-muted t-xs" style="margin:5px 0 10px">Phiên bản hiện tại: <b>v${esc(S.installedVersion)}</b>${getGithubRepo() ? ' · ' + esc(getGithubRepo()) : ''}. Tự cập nhật trực tiếp trong app, không tạo rác file APK.</p>
      <button class="btn-full ${S.pendingUpdate ? 'btn-primary' : 'btn-soft'}" id="btn-check-upd">${S.pendingUpdate ? `Cập nhật ngay lên v${esc(S.pendingUpdate.version)}` : 'Kiểm tra phiên bản mới'}</button>
    </div>

    <button class="btn-full" style="margin-top:8px" id="btn-logout">Đăng xuất Google</button>
    <button class="btn-full btn-danger" style="margin-top:12px" id="btn-del-acc">Xoá tài khoản &amp; ảnh trên Drive</button>
  `;
}

/* ===== UPDATE MODAL ===== */
function openUpdateModal(info) {
  const o = document.createElement('div');
  o.className = 'ov';
  o.innerHTML = `<div class="cb">
    <div class="sf-row" style="margin-bottom:12px">
      <img src="./icon-192.png" style="width:44px;height:44px;border-radius:14px">
      <div>
        <b style="font-size:17px">Có phiên bản mới v${esc(info.version)}</b>
        <div class="t-muted t-xs">Hiện tại: v${esc(info.currentVersion || S.installedVersion)}</div>
      </div>
    </div>
    <div style="background:var(--surface-soft);border-radius:14px;padding:12px;font-size:13px;white-space:pre-wrap;margin-bottom:12px;max-height:150px;overflow-y:auto">${esc(info.notes || 'Cập nhật giao diện & tối ưu ứng dụng.')}</div>
    <div style="background:rgba(251,191,36,0.12);border:1px solid rgba(251,191,36,0.35);border-radius:14px;padding:10px 12px;font-size:12px;color:#fde68a;line-height:1.45;margin-bottom:14px">
      <b>Lưu ý khi bỏ qua:</b> Bạn vẫn có thể sử dụng app và chia sẻ với nhóm bình thường, nhưng các bài đăng hoặc dữ liệu thuộc tính năng mới từ thành viên khác sẽ <b>không được hiển thị</b> cho đến khi bạn cập nhật.
    </div>
    <div id="upd-prog-wrap" style="display:none">
      <div class="prog-bar"><div id="upd-bar"></div></div>
      <div id="upd-msg" class="t-muted t-xs" style="text-align:center;margin-bottom:10px">Đang tải...</div>
    </div>
    <div class="sf-grid-2" id="upd-btns">
      <button id="upd-skip">Bỏ qua</button>
      <button class="btn-primary" id="upd-now">Cập nhật ngay</button>
    </div>
  </div>`;

  pushOverlay('upd', () => o.remove());
  document.body.appendChild(o);

  o.querySelector('#upd-skip').onclick = () => {
    skipUpdateVersion(info.version);
    backOverlay('upd');
    toast('Đã bỏ qua bản cập nhật v' + info.version);
  };

  o.querySelector('#upd-now').onclick = async () => {
    const btns = o.querySelector('#upd-btns');
    const pw = o.querySelector('#upd-prog-wrap');
    const bar = o.querySelector('#upd-bar');
    const msg = o.querySelector('#upd-msg');
    btns.style.display = 'none';
    pw.style.display = '';
    try {
      await applyUpdateInApp(info, (pct, text) => {
        bar.style.width = Math.min(100, pct) + '%';
        msg.textContent = text;
      });
    } catch (e) {
      btns.style.display = '';
      msg.textContent = 'Lỗi cập nhật: ' + (e.message || e);
    }
  };
}

/* ===== EDIT POST MODAL ===== */
function openEditPostModal(postId) {
  const p = store.data.posts.find((x) => x.id === postId);
  if (!p) return;
  let keep = parseImgs(p);
  let addFiles = [];
  const o = document.createElement('div');
  o.className = 'ov';
  o.innerHTML = `<div class="cb">
    <h3 style="margin:0 0 12px">Sửa bài đăng</h3>
    <div id="ed-imgs" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"></div>
    <label for="ed-add" class="btn-soft btn-full" style="display:block;text-align:center;margin-bottom:12px;cursor:pointer">+ Thêm ảnh mới (lưu Drive)</label>
    <input id="ed-add" type="file" accept="image/*" multiple hidden>
    <label class="fld-lbl">Tiêu đề</label><input id="ed-ti" maxlength="80" value="${esc(p.title || '')}">
    <label class="fld-lbl">Ghi chú</label><textarea id="ed-no" rows="2" maxlength="500">${esc(p.note || '')}</textarea>
    <div class="sf-grid-2">
      <div><label class="fld-lbl">Cân nặng (kg)</label><input id="ed-w" type="number" step="0.1" value="${p.weight || ''}"></div>
      <div><label class="fld-lbl">Chiều cao (cm)</label><input id="ed-h" type="number" step="0.1" value="${p.height || ''}"></div>
    </div>
    <p id="ed-st" class="t-muted t-xs" style="margin:0 0 8px"></p>
    <div class="sf-grid-2"><button id="ed-x">Huỷ</button><button class="btn-primary" id="ed-ok">Lưu thay đổi</button></div>
  </div>`;
  pushOverlay('ed', () => o.remove());
  document.body.appendChild(o);

  const drawImgs = () => {
    const box = o.querySelector('#ed-imgs');
    box.innerHTML =
      keep
        .map(
          (u, i) =>
            `<div style="position:relative;width:68px;height:68px;border-radius:12px;overflow:hidden"><img src="${esc(u)}" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover"><button data-rm-k="${i}" style="position:absolute;top:2px;right:2px;width:22px;height:22px;padding:0;border-radius:50%;background:rgba(0,0,0,.7);color:#fff;border:0">×</button></div>`
        )
        .join('') +
      addFiles
        .map(
          (f, i) =>
            `<div style="position:relative;width:68px;height:68px;border-radius:12px;overflow:hidden;border:2px solid var(--blue)"><img src="${URL.createObjectURL(f)}" style="width:100%;height:100%;object-fit:cover"><button data-rm-n="${i}" style="position:absolute;top:2px;right:2px;width:22px;height:22px;padding:0;border-radius:50%;background:rgba(0,0,0,.7);color:#fff;border:0">×</button></div>`
        )
        .join('');
    box.querySelectorAll('[data-rm-k]').forEach((b) =>
      b.addEventListener('click', () => {
        if (keep.length + addFiles.length <= 1) return alert('Bài phải có ít nhất 1 ảnh');
        keep.splice(+b.dataset.rmK, 1);
        drawImgs();
      })
    );
    box.querySelectorAll('[data-rm-n]').forEach((b) =>
      b.addEventListener('click', () => {
        addFiles.splice(+b.dataset.rmN, 1);
        drawImgs();
      })
    );
  };
  o.querySelector('#ed-add').onchange = (e) => {
    addFiles = [...addFiles, ...e.target.files].slice(0, 10 - keep.length);
    e.target.value = '';
    drawImgs();
  };
  o.querySelector('#ed-x').onclick = () => backOverlay('ed');
  o.querySelector('#ed-ok').onclick = async () => {
    const btn = o.querySelector('#ed-ok');
    const st = o.querySelector('#ed-st');
    btn.disabled = true;
    try {
      await store.editPost(
        postId,
        {
          keepImgs: keep,
          newFiles: addFiles,
          title: o.querySelector('#ed-ti').value,
          note: o.querySelector('#ed-no').value,
          weight: +o.querySelector('#ed-w').value || null,
          height: +o.querySelector('#ed-h').value || null,
        },
        (msg) => (st.textContent = msg)
      );
      backOverlay('ed');
      render(true);
      toast('Đã cập nhật bài đăng!');
    } catch (err) {
      if (!handleDriveError(err)) st.textContent = 'Lỗi: ' + (err.message || err);
      btn.disabled = false;
    }
  };
  drawImgs();
}

/* ===== BOTTOM NAV (4 CLEAN TABS!) ===== */
function bottomNavHtml() {
  const items = [
    { id: 'cal', label: 'Lịch', icon: IC.cal },
    { id: 'add', label: '', icon: IC.add, cls: 'add' },
    { id: 'body', label: 'Cơ thể', icon: IC.body },
    { id: 'rank', label: 'Xếp hạng', icon: IC.rank },
  ];
  return `<nav class="bnav">${items
    .map((t) => `<button class="${t.cls || ''}${S.tab === t.id && !t.cls ? ' on' : ''}" data-nav="${t.id}">${ic(t.icon, t.cls ? 24 : 20)}${t.label ? `<span>${t.label}</span>` : ''}</button>`)
    .join('')}</nav>`;
}

/* ===== MAIN RENDER ===== */
function render(keepScroll = false) {
  const A = $('#app');

  if (!store.isLoggedIn()) {
    A.innerHTML = renderLoginScreen();
    $('#btn-google-login')?.addEventListener('click', () => triggerGoogleLogin());
    return;
  }

  if (S.loading && !store.data.me) {
    A.innerHTML = `<div style="padding-top:24px">
      <div class="sf-row" style="justify-content:center;margin-bottom:14px">
        <img src="./icon-192.png" style="width:46px;height:46px;border-radius:14px">
        <div class="t-muted t-sm">Đang đồng bộ dữ liệu ShareFit...</div>
      </div>
      <div class="skel-card" style="height:240px"></div>
      <div class="skel-card" style="height:140px"></div>
    </div>`;
    return;
  }

  let viewHtml = '';
  if (S.tab === 'cal') viewHtml = renderCalTab();
  else if (S.tab === 'add') viewHtml = renderAddTab();
  else if (S.tab === 'body') viewHtml = renderBodyTab();
  else if (S.tab === 'rank') viewHtml = renderRankTab();
  else if (S.tab === 'me') viewHtml = renderProfileTab();

  A.innerHTML = viewHtml + bottomNavHtml();
  if (!keepScroll) window.scrollTo(0, 0);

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
    render();
  });
  $('#btn-grp-switch')?.addEventListener('click', () => {
    S.tab = 'me';
    S.sub = 'groups';
    render();
  });
  $('#btn-open-notifs')?.addEventListener('click', () => {
    hapticLight();
    openNotificationsModal(store.data, ctx, (it) => {
      if (it.type === 'post') {
        const p = (store.data.posts || []).find((x) => String(x.id) === String(it.id));
        if (p) {
          S.tab = 'cal';
          S.sel = p.date;
          S.mon = new Date(p.date + 'T00:00');
          S.cm[p.id] = true;
          render();
        }
      }
    });
    render(true);
  });
  $('#sub-back')?.addEventListener('click', () => {
    S.sub = null;
    render();
  });

  document.querySelectorAll('[data-lb-post]').forEach((el) =>
    el.addEventListener('click', () => {
      const p = store.data.posts.find((x) => String(x.id) === String(el.dataset.lbPost));
      if (p) openLightbox(parseImgs(p), +el.dataset.lbIdx || 0, ctx);
    })
  );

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
  document.querySelectorAll('[data-rx-post]').forEach((b) =>
    b.addEventListener('click', async () => {
      hapticLight();
      await store.toggleReaction('post', +b.dataset.rxPost, b.dataset.rxEm);
      render(true);
    })
  );
  document.querySelectorAll('[data-share-post]').forEach((b) =>
    b.addEventListener('click', async () => {
      hapticLight();
      const p = store.data.posts.find((x) => String(x.id) === String(b.dataset.sharePost));
      if (!p) return;
      const imgs = parseImgs(p);
      await sharePostCardPng(p, getUser(p.user_id), userStats(p.user_id).cur, imgs[0], toast);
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
      if (!confirm('Xoá bài đăng này? Ảnh trên Google Drive cũng sẽ được tự động xoá.')) return;
      try {
        await store.deletePost(+b.dataset.delPost);
        render(true);
        toast('Đã xoá bài & ảnh trên Drive!');
      } catch (e) {
        alert(e.message || e);
      }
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
          workout_json: null,
        },
        (msg) => (st.textContent = msg)
      );
      S.selectedFiles = [];
      S.pd = null;
      S.sel = d;
      S.mon = new Date(d + 'T00:00');
      S.tab = 'cal';
      render();
      toast(res.totalSaved > 10240 ? `Đã lưu Drive! Tiết kiệm ${formatBytes(res.totalSaved)}` : 'Đã đăng bài lên Google Drive!');
    } catch (err) {
      if (!handleDriveError(err)) st.textContent = 'Lỗi: ' + (err.message || err);
      btn.disabled = false;
    }
  });
}

function bindBodyEvents() {
  $('#met-w')?.addEventListener('click', () => {
    S.met = 'w';
    render(true);
  });
  $('#met-b')?.addEventListener('click', () => {
    S.met = 'b';
    render(true);
  });
  document.querySelectorAll('[data-bhr]').forEach((b) =>
    b.addEventListener('click', () => {
      hapticLight();
      S.bodyHistRange = +b.dataset.bhr;
      render(true);
    })
  );
  $('#btn-save-body')?.addEventListener('click', async () => {
    try {
      await store.saveBody({ weight: +$('#bw').value, height: +$('#bh').value, gender: $('#bg').value });
      render(true);
      toast('Đã lưu chỉ số cơ thể!');
    } catch (e) {
      alert(e.message || e);
    }
  });
  bindChartEvents(S, ctx);
}

function bindRankEvents() {
  document.querySelectorAll('[data-rk]').forEach((b) =>
    b.addEventListener('click', () => {
      S.rk = b.dataset.rk;
      render(true);
    })
  );
}

function bindProfileEvents() {
  if (S.sub === 'album') {
    $('#btn-open-ba')?.addEventListener('click', () => {
      hapticLight();
      const myPs = store.data.posts.filter((p) => p.user_id === store.data.me);
      openBeforeAfterModal(myPs, ctx);
    });
    const inp = $('#album-search');
    if (inp) {
      inp.addEventListener('input', () => {
        S.albumQuery = inp.value;
        const pos = inp.selectionStart;
        render(true);
        const inp2 = $('#album-search');
        if (inp2) {
          inp2.focus();
          inp2.setSelectionRange(pos, pos);
        }
      });
    }
    return;
  }

  if (S.sub === 'wlist') {
    document.querySelectorAll('[data-open-wrapped]').forEach((el) => el.addEventListener('click', () => openWrapped(store.data, +el.dataset.openWrapped, ctx)));
    return;
  }

  if (S.sub === 'groups') {
    $('#btn-create-grp')?.addEventListener('click', async () => {
      const name = $('#grp-new-name').value.trim();
      if (!name) return toast('Nhập tên nhóm trước nhé');
      try {
        const g = await store.createGroup(name);
        render(true);
        alert(`Tạo nhóm "${g.name}" thành công!\n\nMã mời nhóm: ${g.code}\nGửi mã này cho bạn bè để cùng xem lịch tập & tiến trình của nhau.`);
      } catch (e) {
        alert(e.message || e);
      }
    });
    $('#btn-join-grp')?.addEventListener('click', async () => {
      const code = $('#grp-join-code').value.trim().toUpperCase();
      if (!code) return toast('Nhập mã nhóm 6 ký tự');
      try {
        const g = await store.joinGroup(code);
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
    document.querySelectorAll('[data-qr-grp]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        const grp = (store.data.groups || []).find((g) => String(g.id) === String(b.dataset.qrGrp));
        if (grp) openGroupInviteModal(grp, { memberCount: grp.member_count || 1 }, ctx);
      })
    );
    document.querySelectorAll('[data-copy-code]').forEach((b) =>
      b.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(b.dataset.copyCode);
          toast('Đã sao chép mã nhóm: ' + b.dataset.copyCode);
        } catch (e) {
          alert('Mã nhóm: ' + b.dataset.copyCode);
        }
      })
    );
    document.querySelectorAll('[data-leave-grp]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!confirm('Rời khỏi nhóm này?')) return;
        await store.leaveGroup(+b.dataset.leaveGrp);
        render(true);
        toast('Đã rời nhóm');
      })
    );
    return;
  }

  $('#go-groups')?.addEventListener('click', () => {
    S.sub = 'groups';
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
  $('#btn-toggle-oled')?.addEventListener('click', () => {
    hapticLight();
    S.oledMode = !S.oledMode;
    localStorage.setItem('sf_oled', S.oledMode ? '1' : '0');
    applyThemeMode();
    render(true);
    toast(S.oledMode ? 'Đã bật nền đen thuần OLED 🌙' : 'Đã về nền Đen Xám Neon');
  });

  $('#av-file')?.addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const blob = await openAvatarCropper(f);
    e.target.value = '';
    if (blob) {
      try {
        await store.updateProfile({ avatarBlob: blob });
        render(true);
        toast('Đã lưu ảnh đại diện lên Google Drive!');
      } catch (err) {
        if (!handleDriveError(err)) alert(err.message || err);
      }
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

  $('#btn-drive-refresh')?.addEventListener('click', () => openDriveRefreshFlow().catch((e) => alert(e.message || e)));
  $('#btn-drive-restore')?.addEventListener('click', async () => {
    try {
      const r = await store.restoreFromDriveSnapshot();
      render(true);
      alert(`Khôi phục từ Drive xong!\n• +${r.added || 0} bài đăng\n• +${r.logs || 0} mốc cân nặng`);
    } catch (err) {
      if (!handleDriveError(err)) alert('Không khôi phục được: ' + (err.message || err));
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
        toast(`Bạn đang dùng bản mới nhất (v${S.installedVersion})!`);
      }
    } catch (err) {
      toast('Không kiểm tra được cập nhật: ' + (err.message || err));
    }
    render(true);
  });

  $('#btn-logout')?.addEventListener('click', () => {
    if (!confirm('Đăng xuất khỏi tài khoản Google?')) return;
    store.logout();
    S.tab = 'cal';
    S.sub = null;
    render();
  });

  $('#btn-del-acc')?.addEventListener('click', async () => {
    if (!confirm('Xoá tài khoản vĩnh viễn? Toàn bộ bài đăng, ảnh trên Google Drive và dữ liệu cân nặng sẽ bị xoá.')) return;
    try {
      await store.deleteAccount();
      S.tab = 'cal';
      S.sub = null;
      render();
      toast('Đã xoá tài khoản.');
    } catch (e) {
      alert(e.message || e);
    }
  });
}

async function triggerGoogleLogin() {
  const syncUrl = getSyncUrl();
  if (!syncUrl) {
    alert('Chưa cấu hình máy chủ ShareFit Sync.');
    return;
  }
  const authUrl = `${syncUrl}/auth/mobile?mode=login&t=${Date.now()}`;
  if (Capacitor.isNativePlatform()) {
    await Browser.open({ url: authUrl });
  } else {
    window.open(authUrl, '_blank');
  }
}

/* ===== BOOTSTRAP ===== */
async function bootstrap() {
  if (Capacitor.isNativePlatform()) {
    StatusBar.setBackgroundColor({ color: S.oledMode ? '#000000' : '#080c14' }).catch(() => {});

    CapApp.addListener('backButton', () => {
      if (backOverlay()) return;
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

    CapApp.addListener('appUrlOpen', async ({ url }) => {
      if (!url) return;
      if (url.startsWith('sharefit://join/')) {
        const code = url.slice('sharefit://join/'.length).split(/[?#]/)[0].trim().toUpperCase();
        if (code && store.isLoggedIn()) {
          if (confirm(`Tham gia nhóm ShareFit với mã mời "${code}"?`)) {
            try {
              const g = await store.joinGroup(code);
              S.tab = 'cal';
              S.sub = null;
              render();
              toast(`🎉 Đã tham gia nhóm "${g.name}"!`);
            } catch (err) {
              alert('Không tham gia được nhóm: ' + (err.message || err));
            }
          }
        }
        return;
      }
      if (!url.startsWith('sharefit://auth-callback')) return;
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
        S.loading = true;
        render();
        try {
          await store.setSession(token);
          S.sel = store.data.today || todayVN();
          toast('Đăng nhập Google & kết nối Drive thành công!');
        } catch (e) {
          alert('Lỗi đồng bộ: ' + (e.message || e));
        }
        S.loading = false;
      } else if (dTok) {
        toast('Đã làm mới phiên Google Drive!');
      }
      render();
    });
  }

  const vInfo = await getInstalledVersionInfo();
  S.installedVersion = vInfo.version;

  if (import.meta.env.DEV && new URLSearchParams(location.search).get('__qa') === '1') {
    const td = todayVN();
    const yd = yestVN();
    const demoSvg =
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 520"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f2847"/><stop offset="100%" stop-color="#1d4ed8"/></linearGradient></defs><rect width="800" height="520" fill="url(#g)"/><circle cx="640" cy="120" r="140" fill="#38bdf8" fill-opacity="0.16"/><text x="400" y="215" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-size="26" font-weight="800">SHAREFIT</text><text x="400" y="280" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="44" font-weight="900">Buổi tập hôm nay · 67.2 kg</text></svg>`
      );
    store.token = 'dev_qa';
    store.data = {
      me: 'u1',
      activeGroupId: 1,
      today: td,
      now: Date.now(),
      groups: [{ id: 1, code: 'SF8K2M', name: 'Nhóm tập luyện', member_count: 2 }],
      users: [
        { id: 'u1', name: 'Tombin20', avatar: '', gender: 'Nam' },
        { id: 'u2', name: 'Minh Anh', avatar: '', gender: 'Nữ' },
      ],
      posts: [
        {
          id: 101,
          user_id: 'u1',
          date: td,
          img: demoSvg,
          imgs: JSON.stringify([demoSvg]),
          weight: 67.2,
          height: 172,
          title: 'Buổi tập chiều nay',
          note: 'Cảm giác rất tốt, giữ đều chuỗi!',
          created: Date.now() - 1800000,
        },
        {
          id: 102,
          user_id: 'u2',
          date: td,
          img: demoSvg,
          imgs: JSON.stringify([demoSvg]),
          weight: 54.0,
          height: 162,
          title: 'Tập nhẹ cuối ngày',
          note: 'Cùng nhau duy trì lịch tập nhé!',
          created: Date.now() - 900000,
        },
        {
          id: 103,
          user_id: 'u1',
          date: yd,
          img: demoSvg,
          imgs: JSON.stringify([demoSvg]),
          weight: 67.5,
          height: 172,
          title: 'Tập buổi tối',
          note: '',
          created: Date.now() - 86400000,
        },
      ],
      walks: [],
      logs: [
        { user_id: 'u1', date: td, weight: 67.2, height: 172 },
        { user_id: 'u1', date: yd, weight: 67.5, height: 172 },
        { user_id: 'u2', date: td, weight: 54.0, height: 162 },
      ],
      likes: [],
      comments: [{ id: 1, post_id: 101, user_id: 'u2', text: 'Chăm chỉ quá bạn ơi! 🔥', created: Date.now() - 500000 }],
      reactions: [{ target_type: 'post', target_id: 101, user_id: 'u2', emoji: '🔥', created: Date.now() - 300000 }],
      hidden_new_items: 0,
    };
    store.pull = async () => store.data;
    store.api = async (path, opts = {}) => {
      const b = opts.body || {};
      if (path === 'react' && opts.method === 'POST') {
        const idx = store.data.reactions.findIndex(
          (r) => r.target_type === b.target_type && r.target_id === b.target_id && r.user_id === 'u1' && r.emoji === b.emoji
        );
        if (idx >= 0) store.data.reactions.splice(idx, 1);
        else store.data.reactions.push({ ...b, user_id: 'u1', created: Date.now() });
        return { ok: true };
      }
      return { ok: true };
    };
    S.sel = td;
    render();
    return;
  }

  /* Pull-to-refresh gesture */
  (() => {
    let ptrStartY = 0;
    let ptrActive = false;
    const pill = document.createElement('div');
    pill.className = 'ptr-pill';
    pill.textContent = '↓ Kéo để đồng bộ';
    document.body.appendChild(pill);

    window.addEventListener(
      'touchstart',
      (e) => {
        if (window.scrollY <= 0 && !overlayStack.length && store.isLoggedIn()) {
          ptrStartY = e.touches[0].clientY;
          ptrActive = true;
        }
      },
      { passive: true }
    );
    window.addEventListener(
      'touchmove',
      (e) => {
        if (!ptrActive) return;
        const dy = e.touches[0].clientY - ptrStartY;
        if (dy > 38 && window.scrollY <= 0) {
          pill.classList.add('show');
          pill.textContent = dy > 82 ? '↻ Thả ra để đồng bộ ngay' : '↓ Kéo xuống để đồng bộ';
        } else {
          pill.classList.remove('show');
        }
      },
      { passive: true }
    );
    window.addEventListener(
      'touchend',
      async (e) => {
        if (!ptrActive) return;
        ptrActive = false;
        const dy = (e.changedTouches[0]?.clientY || 0) - ptrStartY;
        if (dy > 82 && window.scrollY <= 0) {
          hapticMedium();
          pill.textContent = '↻ Đang đồng bộ...';
          try {
            await store.pull();
            render(true);
            toast('Đã cập nhật dữ liệu mới nhất!');
          } catch (err) {
            toast('Không đồng bộ được: ' + (err.message || err));
          }
        }
        pill.classList.remove('show');
      },
      { passive: true }
    );
  })();

  if (store.isLoggedIn()) {
    S.loading = true;
    render();
    try {
      await store.pull();
      S.sel = store.data.today || todayVN();
    } catch (e) {
      toast(e.message || 'Không kết nối được máy chủ');
    }
    S.loading = false;
  }
  render();

  confirmBootSuccess();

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
