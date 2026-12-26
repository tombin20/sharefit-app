import './styles/app.css';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { StatusBar, Style } from '@capacitor/status-bar';

import { APP_CONFIG, getSyncUrl, getGithubRepo } from './config.js';
import { formatBytes } from './storage/compress.js';
import { store, parseImgs, todayVN, yestVN } from './services/sync.js';
import { hasValidDriveToken, setDriveAuth, openDriveRefreshFlow } from './services/drive.js';
import { walkEngine, WalkTrackerNative, formatDuration, formatKm } from './services/walkEngine.js';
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
import { hapticLight, hapticMedium, hapticSuccess } from './services/haptics.js';
import { computeBadges, renderBadgesPageHtml, openBadgeDetailModal } from './features/badges.js';
import { openRestTimerModal, openGymBuilderModal, renderWorkoutBreakdownHtml, renderGymPrCardHtml } from './features/gymTimer.js';
import { sharePostCardPng } from './features/shareCards.js';
import {
  computeWeeklyProgress,
  renderTripleRingsSvg,
  renderWaterCardHtml,
  openCustomWaterModal,
  renderTdeeCardHtml,
  renderHeatmapHtml,
  openGoalsModal,
  renderReadinessCardHtml,
  openCheckinModal,
  renderWeeklyComparisonHtml,
} from './features/fitnessTools.js';
import { openRoutinesModal, openLiveGymSessionModal } from './features/routines.js';
import { renderMeasurementsCardHtml, openAddMeasurementModal } from './features/measurements.js';
import { renderMuscleMapCardHtml } from './features/muscleMap.js';
import { openFitnessCalcModal } from './features/gymCalc.js';
import { openRecoveryModal } from './features/recoveryTools.js';
import { openBeforeAfterModal } from './features/beforeAfter.js';
import { renderChallengesHtml, openCreateChallengeModal } from './features/challenges.js';
import { buildNotifications, openNotificationsModal } from './features/notifications.js';
import { renderAiCoachHomeCard, openAiCoachModal } from './features/aiCoach.js';
import { renderPowerRankTabHtml, openDuelModal } from './features/powerDuel.js';
import { renderSquadPulseCardHtml, openSquadHubModal, computeSquadPulse, nudgeFriend } from './features/squadHub.js';
import { openGroupInviteModal } from './features/socialShare.js';
import { launchNeonConfetti, renderTrophyCaseHtml, sharePrTrophyPoster } from './features/prCelebrate.js';
import { openSpotlightModal } from './features/spotlight.js';
import { stampFitnessWatermark, renderWeeklyRhythmHtml } from './features/photoStamp.js';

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
  rk: 'power',
  rkWalkMode: 'dist',
  cm: {},
  vr: 0,
  pendingUpdate: null,
  installedVersion: APP_CONFIG.APP_VERSION,
  selectedFiles: [],
  draftWorkout: [],
  draftTitle: '',
  macroMode: 'maint',
  walkFilter: 'ALL',
  walkQuery: '',
  albumQuery: '',
  bodyHistRange: 7,
  themeMode: localStorage.getItem('sf_theme') || (localStorage.getItem('sf_oled') === '1' ? 'oled' : 'dark'),
  loading: false,
};

function applyThemeMode() {
  document.documentElement.dataset.theme = S.themeMode;
  if (Capacitor.isNativePlatform()) {
    const bg = S.themeMode === 'light' ? '#ffffff' : S.themeMode === 'oled' ? '#000000' : '#18191a';
    StatusBar.setBackgroundColor({ color: bg }).catch(() => {});
    StatusBar.setStyle({ style: S.themeMode === 'light' ? Style.Light : Style.Dark }).catch(() => {});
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
  const walkKm = (d.walks || []).filter((w) => w.user_id === uid).reduce((s, w) => s + (+w.distance || 0), 0);
  return { days: ds.length, best, cur: prev === t || prev === y ? run : 0, walkKm };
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
  openWalkTab: () => {
    S.tab = 'walk';
    S.sub = null;
    render();
  },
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

/* ===== MANDATORY GOOGLE SIGN-IN SCREEN (NO GUEST MODE!) ===== */
function renderLoginScreen() {
  return `<div class="login-shell">
    <div class="login-hero">
      <img src="./icon-192.png" alt="ShareFit">
      <h1>ShareFit</h1>
      <p>Cùng nhau giữ lịch tập &amp; theo dõi đi bộ GPS</p>
    </div>
    <div class="login-card">
      <h3 style="margin:0 0 8px;font-size:17px;color:var(--ink)">Đăng nhập để bắt đầu</h3>
      <p class="t-muted t-sm" style="margin:0 0 18px;line-height:1.55">
        ShareFit yêu cầu tài khoản Google để tự động lưu toàn bộ ảnh và dữ liệu tập luyện trực tiếp lên <b>Google Drive của riêng bạn</b> (không làm nặng bộ nhớ máy) và đồng bộ nhóm với bạn bè.
      </p>

      <div class="sf-link-row" style="cursor:default;box-shadow:none;background:var(--surface-soft)">
        <div class="sf-ico emerald">☁️</div>
        <div class="sf-row-mid"><b>Lưu trực tiếp Google Drive</b><span>Tự động thêm &amp; xoá ảnh chuẩn WebP siêu nhẹ</span></div>
      </div>
      <div class="sf-link-row" style="cursor:default;box-shadow:none;background:var(--surface-soft)">
        <div class="sf-ico teal">🗺️</div>
        <div class="sf-row-mid"><b>Đi bộ GPS Google Maps</b><span>Đo quãng đường, tốc độ, bước chân, calo &amp; độ cao</span></div>
      </div>
      <div class="sf-link-row" style="cursor:default;box-shadow:none;background:var(--surface-soft);margin-bottom:18px">
        <div class="sf-ico amber">👥</div>
        <div class="sf-row-mid"><b>Chia sẻ nhóm bằng mã mời</b><span>Xem chuỗi tập, kỷ lục, cân nặng &amp; bản đồ đi bộ</span></div>
      </div>

      <button class="g-btn" id="btn-google-login">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M21.35 11.1H12v2.98h5.35c-.24 1.38-1.45 4.04-5.35 4.04-3.22 0-5.85-2.67-5.85-5.96s2.63-5.96 5.85-5.96c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.68 3.65 14.55 2.7 12 2.7 6.86 2.7 2.7 6.86 2.7 12s4.16 9.3 9.3 9.3c5.37 0 8.93-3.77 8.93-9.08 0-.61-.07-1.08-.15-1.12z"/></svg>
        Đăng nhập bằng Google
      </button>
      <p class="t-muted t-xs" style="text-align:center;margin:12px 0 0">
        Chỉ sử dụng quyền <b>drive.file</b> — ứng dụng chỉ thấy các tệp do chính ShareFit tạo ra.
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
      </div>
    </div>
    <div class="top-actions">
      <button class="grp-pill ${activeGrp ? '' : 'personal'}" id="btn-grp-switch">${grpLabel} ▾</button>
      <button class="bell-btn" id="btn-open-spot" title="Tìm kiếm nhanh">
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>
      </button>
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

/* ===== HOME / CALENDAR TAB ===== */
function renderWalkMiniCard(w) {
  const u = getUser(w.user_id);
  const likes = (store.data.walk_likes || []).filter((l) => l.walk_id === w.id).length;
  const cmts = (store.data.walk_comments || []).filter((c) => c.walk_id === w.id).length;
  return `<div class="walk-card" data-open-walk="${w.id}">
    <div class="walk-card-top">
      <div class="sf-row" style="gap:10px;min-width:0">
        ${avatarHtml(u, 36)}
        <div class="sf-flex">
          <b style="font-size:15px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${formatKm(w.distance, 2)}km ${esc(w.activity || 'Walk')}</b>
          <span class="t-muted t-xs">${esc(u.name)} · ${formatWalkDateVN(w.started || w.created)}</span>
        </div>
      </div>
      <span class="walk-badge">Bản đồ ›</span>
    </div>
    <div class="walk-stats-mini">
      <div><b>${formatKm(w.distance, 2)}</b><small>km</small></div>
      <div><b>${formatDuration(w.duration)}</b><small>Thời gian</small></div>
      <div><b>${w.steps || 0}</b><small>Bước</small></div>
      <div><b>${w.calories || 0}</b><small>Calo</small></div>
    </div>
    ${likes || cmts ? `<div class="t-muted t-xs" style="margin-top:8px">❤ ${likes} · 💬 ${cmts}</div>` : ''}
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
    ${renderWorkoutBreakdownHtml(p.workout_json, esc)}
    ${
      p.user_id !== d.me && p.workout_json
        ? `<button class="btn-soft btn-full" data-clone-post-gym="${p.id}" style="margin:6px 0 8px;padding:7px 10px;font-size:12px">📋 Lưu giáo án Gym này vào Lịch của tôi</button>`
        : ''
    }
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

function renderCalTab() {
  const d = store.data;
  const myStat = userStats(d.me);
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
    const ws = (d.walks || []).filter((w) => w.date === k);
    const uids = [...new Set([...ps.map((p) => p.user_id), ...ws.map((w) => w.user_id)])];
    cells += `<div class="cal-cell${k === S.sel ? ' sel' : ''}${k === d.today ? ' td' : ''}${uids.length ? ' dn' : ''}" data-sel-day="${k}">
      <b>${day}</b>
      ${ws.length ? '<span class="wdot"></span>' : ''}
      <div class="cal-th">${uids.slice(0, 3).map((id) => avatarHtml(getUser(id), 18)).join('')}</div>
    </div>`;
  }

  const selPosts = d.posts.filter((p) => p.date === S.sel);
  const selWalks = (d.walks || []).filter((w) => w.date === S.sel);
  const canMk = S.sel === yestVN() && !d.posts.some((p) => p.user_id === d.me && p.date === S.sel);
  const wp = computeWeeklyProgress(d, d.me);
  const daysPct = wp.days / Math.max(1, wp.goals.weekly_days || 5);
  const kmPct = wp.km / Math.max(1, wp.goals.weekly_km || 15);
  const waterPct = wp.waterMl / Math.max(500, wp.goals.daily_water || 2000);
  const myBadges = computeBadges(d, d.me, myStat);
  const unlockedCount = myBadges.filter((b) => b.unlocked).length;

  const meU = getUser(d.me);
  return `
    ${topBarHtml()}

    <div class="fb-composer">
      <div class="fb-comp-top">
        ${avatarHtml(meU, 38)}
        <button class="fb-comp-input" id="fb-comp-open">Hôm nay bạn tập gì, ${esc((meU.name || 'bạn').split(' ')[0])}?</button>
      </div>
      <div class="fb-comp-actions">
        <button class="fb-comp-btn" id="fb-act-photo">
          ${ic('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>', 17)}
          <span>Ảnh tập</span>
        </button>
        <button class="fb-comp-btn" id="fb-act-walk">
          ${ic(IC.walk, 17)}
          <span>Đi bộ GPS</span>
        </button>
        <button class="fb-comp-btn" id="q-routines">
          ${ic('<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/>', 17)}
          <span>Lịch Gym</span>
        </button>
      </div>
    </div>

    ${storiesHtml}
    ${renderSquadPulseCardHtml(d, ctx, userStats)}

    <div class="fb-summary-card">
      <div class="fb-sum-row" id="hero-rings-tap" style="cursor:pointer">
        <div>
          <b style="font-size:14.5px">Tiến độ tuần này</b>
          <div class="t-muted t-xs">Chuỗi ${myStat.cur} ngày · Kỷ lục ${myStat.best} ngày</div>
        </div>
        <span style="color:var(--blue);font-weight:700;font-size:12.5px">Mục tiêu ›</span>
      </div>
      <div class="fb-sum-metrics">
        <div><b>${wp.days}/${wp.goals.weekly_days || 5}</b><small>Buổi tuần này</small></div>
        <div><b>${wp.km.toFixed(1)} km</b><small>Đi bộ GPS</small></div>
        <div><b>${(wp.waterMl / 1000).toFixed(2)} L</b><small>Nước hôm nay</small></div>
      </div>
      <div class="fb-tool-pills">
        <button id="open-ai-coach">Gợi ý hôm nay</button>
        <button id="q-timer">Nghỉ Gym</button>
        <button id="q-goals">Mục tiêu</button>
        <button id="q-badges">Huy hiệu (${unlockedCount}/${myBadges.length})</button>
      </div>
    </div>

    ${
      d.hidden_new_items > 0
        ? `<div class="sf-card" style="padding:12px 14px;font-size:13px">Có ${d.hidden_new_items} nội dung từ phiên bản mới chưa hiển thị. <a href="#" id="inline-upd-link" style="color:var(--blue);font-weight:700">Cập nhật ngay</a></div>`
        : ''
    }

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
      ${(() => {
        const mPref = `${y}-${String(mo + 1).padStart(2, '0')}-`;
        const mPs = d.posts.filter((p) => p.user_id === d.me && p.date.startsWith(mPref));
        const mWs = (d.walks || []).filter((w) => w.user_id === d.me && w.date.startsWith(mPref));
        const mDays = new Set([...mPs.map((p) => p.date), ...mWs.map((w) => w.date)]).size;
        const mKm = mWs.reduce((s, w) => s + (+w.distance || 0), 0);
        const mSteps = mWs.reduce((s, w) => s + (+w.steps || 0), 0);
        const mCal = mWs.reduce((s, w) => s + (+w.calories || 0), 0);
        return `<div class="month-recap">
          <div><b>${mDays}</b><small>Ngày tập T${mo + 1}</small></div>
          <div><b>${mKm.toFixed(1)}</b><small>km GPS</small></div>
          <div><b>${mSteps >= 1000 ? (mSteps / 1000).toFixed(1) + 'k' : mSteps}</b><small>Bước chân</small></div>
          <div><b>${mCal}</b><small>Calo GPS</small></div>
        </div>`;
      })()}
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;margin:16px 0 8px">
      <h3 style="margin:0">Ngày ${S.sel.split('-').reverse().join('/')}</h3>
      <span class="t-muted t-xs">${selWalks.length ? selWalks.length + ' buổi đi bộ · ' : ''}${selPosts.length} bài đăng</span>
    </div>

    ${canMk ? `<button class="btn-primary btn-full" style="margin-bottom:10px" id="btn-mkup">Đăng bù ngày này để giữ chuỗi</button>` : ''}
    ${selWalks.map(renderWalkMiniCard).join('')}
    ${selPosts.map(renderPostCard).join('')}
    ${
      !selWalks.length && !selPosts.length
        ? `<div class="sf-card" style="text-align:center;padding:20px 16px">
            <div class="t-muted t-sm">Chưa có bài tập hay buổi đi bộ nào trong ngày này.</div>
            <div class="sf-grid-2" style="margin-top:12px">
              <button class="btn-primary" id="empty-go-add">Đăng ảnh tập</button>
              <button class="btn-soft" id="empty-go-walk">Đi bộ GPS</button>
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
    <div class="sf-card t-sm" style="margin-top:0;background:var(--surface-tint);border-color:rgba(56,189,248,0.28)">
      Đăng cho ngày: <b>${fd(S.pd)}</b>
      <div class="t-xs t-muted" style="margin-top:4px">Ảnh sẽ được nén WebP siêu nhẹ và lưu thẳng lên thư mục <b>ShareFit Data</b> trên Google Drive của bạn (không tốn dung lượng app).</div>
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
      <input id="ti" maxlength="80" value="${esc(S.draftTitle || '')}" placeholder="VD: Buổi tập lưng xô / Chạy 5km">
      <label class="fld-lbl">Ghi chú</label>
      <textarea id="no" rows="3" maxlength="500" placeholder="Cảm nhận buổi tập hôm nay..."></textarea>
      <div class="sf-grid-2">
        <div><label class="fld-lbl">Cân nặng (kg)</label><input id="pw" type="number" step="0.1" placeholder="Tuỳ chọn"></div>
        <div><label class="fld-lbl">Chiều cao (cm)</label><input id="ph" type="number" step="0.1" placeholder="Tuỳ chọn"></div>
      </div>
      <div class="sf-grid-2" style="margin-bottom:10px;gap:8px">
        <button class="btn-soft" id="btn-open-routines" style="padding:10px 8px;font-size:12.5px">📋 Mẫu lịch tập</button>
        <button class="btn-soft" id="btn-open-gym-builder" style="padding:10px 8px;font-size:12.5px">🏋️ ${S.draftWorkout.length ? `Sửa bài (${S.draftWorkout.length})` : 'Tự thêm bài Gym'}</button>
      </div>
      ${S.draftWorkout.length ? `<div style="margin-bottom:12px">${renderWorkoutBreakdownHtml(S.draftWorkout, esc)}</div>` : ''}
      <label class="stamp-toggle-row">
        <input type="checkbox" id="chk-stamp-photo" style="width:18px;height:18px;margin:0;accent-color:var(--blue)">
        <span>✨ Đóng dấu ShareFit lên ảnh (Ngày · Chuỗi · Cân nặng)</span>
      </label>
      <button class="btn-primary btn-full" id="btn-submit-post">Đăng bài lên Drive</button>
      <p id="post-st" class="t-muted t-xs" style="text-align:center;margin:10px 0 0"></p>
    </div>
  `;
}

/* ===== BODY & PROGRESSION TAB (Screenshot 3 Emerald Hero + Floating White Cards!) ===== */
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
  const weekAgo = wkD(Date.parse(d.today) - 6 * WKD);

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

    ${renderTdeeCardHtml(l0, me, d.goals, S.macroMode)}

    ${(() => {
      const wp = computeWeeklyProgress(d, d.me);
      return renderWaterCardHtml(wp.waterMl, wp.goals.daily_water || 2000, esc);
    })()}
    ${renderReadinessCardHtml(d.checkins, d.today)}
    ${renderAiCoachHomeCard(d, d.me)}
    ${renderWeeklyComparisonHtml(d, d.me)}

    ${renderMeasurementsCardHtml(d.measurements, l0, me, esc)}

    ${renderMuscleMapCardHtml(d, d.me)}

    <div class="sf-grid-2" style="margin:12px 0 8px;gap:8px">
      <button class="btn-soft" id="btn-body-calc" style="padding:11px 8px;font-size:12.5px">🧮 1RM &amp; Đĩa tạ</button>
      <button class="btn-soft" id="btn-body-recov" style="padding:11px 8px;font-size:12.5px">🧘 Giãn cơ &amp; Thở</button>
    </div>
    <button class="btn-soft btn-full" id="btn-body-ai" style="margin-bottom:12px;padding:11px 12px;font-size:12.5px;border-color:rgba(56,189,248,0.42)">🧠 Phân tích Thể lực AI (CTL/ATL) &amp; Dự báo cân nặng</button>

    ${renderGymPrCardHtml(d.posts, d.me, esc)}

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
      if (!filtered.length) return '<p class="t-muted t-sm">Chưa có dữ liệu cân nặng trong khoảng này.</p>';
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

/* ===== LEADERBOARD & RECORDS TAB ===== */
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

  const allWalks = d.walks || [];
  if (allWalks.length) {
    const farthest = [...allWalks].sort((a, b) => (+b.distance || 0) - (+a.distance || 0))[0];
    if (farthest && +farthest.distance > 0) {
      R.push({
        ic: '🗺️',
        tone: 'emerald',
        t: 'Đi bộ xa nhất (chạm xem bản đồ)',
        v: formatKm(farthest.distance, 2) + ' km',
        s: `${rcS(farthest.date)} · ${formatDuration(farthest.duration)} · ${farthest.steps || 0} bước`,
        who: [getUser(farthest.user_id)],
        d: farthest.date,
        wid: farthest.id,
      });
    }
    const longest = [...allWalks].sort((a, b) => (+b.duration || 0) - (+a.duration || 0))[0];
    if (longest && +longest.duration > 0) {
      R.push({
        ic: '⏱️',
        tone: 'teal',
        t: 'Đi bộ lâu nhất (chạm xem bản đồ)',
        v: formatDuration(longest.duration),
        s: `${rcS(longest.date)} · ${formatKm(longest.distance, 2)} km · ${longest.calories || 0} calo`,
        who: [getUser(longest.user_id)],
        d: longest.date,
        wid: longest.id,
      });
    }
  }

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

  if (S.rk === 'power') {
    bodyHtml = renderPowerRankTabHtml(d, ctx, userStats);
  } else if (S.rk === 'rec') {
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
          return `<div class="rc-card ${clickAttr ? 'clickable' : ''}" ${clickAttr}>
            <div class="sf-ico ${r.tone || 'emerald'}">${r.ic}</div>
            <div class="rc-mid"><small>${r.t}${isNew(r.d) ? '<em>MỚI</em>' : ''}</small><b>${esc(r.v)}</b><span class="rc-sub">${esc(r.s)}</span></div>
            <div class="rc-who"><div class="rc-avs">${r.who.slice(0, 3).map((u) => avatarHtml(u, 30)).join('')}</div><span>${esc(nm)}</span></div>
          </div>`;
        }).join('')
      : '<div class="sf-card t-muted t-sm" style="text-align:center;padding:24px">Chưa có kỷ lục nào. Hãy bắt đầu tập hoặc đi bộ GPS ngay!</div>';
  } else if (S.rk === 'walk') {
    const ws = [...(d.walks || [])].sort((a, b) => (S.rkWalkMode === 'dist' ? (+b.distance || 0) - (+a.distance || 0) : (+b.duration || 0) - (+a.duration || 0)));
    bodyHtml = `
      <div class="ctb" style="margin-top:0">
        <button class="${S.rkWalkMode === 'dist' ? 'on' : ''}" id="rkw-dist">Xa nhất (km)</button>
        <button class="${S.rkWalkMode === 'dur' ? 'on' : ''}" id="rkw-dur">Lâu nhất (thời gian)</button>
      </div>
      <p class="t-muted t-xs" style="margin:4px 0 10px">Chạm vào từng dòng để xem bản đồ lộ trình &amp; thống kê buổi đi bộ.</p>
      ${
        ws.length
          ? ws
              .map((w, i) => {
                const u = getUser(w.user_id);
                return `<div class="rk-card clickable${i === 0 ? ' top' : ''}" data-open-walk="${w.id}">
                  <div class="rk-num">${['🥇', '🥈', '🥉'][i] || i + 1}</div>
                  ${avatarHtml(u, 40)}
                  <div class="rk-mid">
                    <b>${esc(u.name)} · ${esc(w.activity || 'Walk')}</b>
                    <span class="rk-sub">${w.date.slice(8)}/${w.date.slice(5, 7)} · ${w.steps || 0} bước · ${w.calories || 0} calo</span>
                  </div>
                  <div class="rk-val">
                    ${S.rkWalkMode === 'dist' ? formatKm(w.distance, 2) + ' km' : formatDuration(w.duration)}
                    <small>${S.rkWalkMode === 'dist' ? formatDuration(w.duration) : formatKm(w.distance, 2) + ' km'}</small>
                  </div>
                </div>`;
              })
              .join('')
          : '<div class="sf-card t-muted t-sm" style="text-align:center;padding:24px">Chưa có buổi đi bộ GPS nào. Vào tab Đi bộ để bắt đầu!</div>'
      }
    `;
  } else if (S.rk === 'challenges') {
    bodyHtml = renderChallengesHtml(d, ctx);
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
      (e) => `<div class="rk-card clickable${e.r === 1 ? ' top' : ''}" data-duel-uid="${esc(e.u.id)}">
        <div class="rk-num">${['🥇', '🥈', '🥉'][e.r - 1] || e.r}</div>
        ${avatarHtml(e.u, 40)}
        <div class="rk-mid"><b>${esc(e.u.name)}</b><span class="rk-sub">Hiện tại 🔥 ${e.cur} · Dài nhất ${e.best} · ${e.days} ngày</span></div>
        <div class="rk-val">${S.rk === 'streak' ? e.best : e.days}<small>${e.u.id === d.me ? '' : '⚔️ So kèo'}</small></div>
      </div>`
    ).join('');
  }

  return `
    ${topBarHtml()}
    <h2>Xếp hạng &amp; Kỷ lục</h2>
    <div class="tabs tabs-scroll">
      <button class="${S.rk === 'power' ? 'on' : ''}" data-rk="power">⚡ Power</button>
      <button class="${S.rk === 'streak' ? 'on' : ''}" data-rk="streak">Chuỗi</button>
      <button class="${S.rk === 'days' ? 'on' : ''}" data-rk="days">Ngày tập</button>
      <button class="${S.rk === 'walk' ? 'on' : ''}" data-rk="walk">Đi bộ</button>
      <button class="${S.rk === 'rec' ? 'on' : ''}" data-rk="rec">Kỷ lục</button>
      <button class="${S.rk === 'challenges' ? 'on' : ''}" data-rk="challenges">Thử thách</button>
    </div>
    ${bodyHtml}
  `;
}

/* ===== PROFILE TAB & SUBPAGES ===== */
function renderProfileTab() {
  const d = store.data;
  if (S.sub === 'badges') {
    const badges = computeBadges(d, d.me, userStats(d.me));
    return renderBadgesPageHtml(badges, esc);
  }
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
          ? `<div class="alg pg">${ps
              .map((p) => {
                const a = parseImgs(p);
                return `<div class="alt" data-lb-post="${p.id}" data-lb-idx="0"><img loading="lazy" referrerpolicy="no-referrer" src="${esc(a[0])}">${
                  a.length > 1
                    ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#fff" stroke-width="2"><rect x="8" y="3" width="13" height="13" rx="3"/><path d="M5 8v9a3 3 0 0 0 3 3h9"/></svg>'
                    : ''
                }</div>`;
              })
              .join('')}</div>`
          : '<div class="sf-card t-muted t-sm" style="text-align:center;padding:24px">Không tìm thấy ảnh nào phù hợp.</div>'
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

  if (S.sub === 'walkhist') {
    const q = (S.walkQuery || '').trim().toLowerCase();
    const allWs = (d.walks || []).filter((w) => w.user_id === d.me).sort((a, b) => b.started - a.started);
    const ws = allWs.filter((w) => {
      if (S.walkFilter && S.walkFilter !== 'ALL' && (w.activity || 'Walk') !== S.walkFilter) return false;
      if (q && !`${w.activity || ''} ${w.date || ''} ${w.note || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const totKm = ws.reduce((s, w) => s + (+w.distance || 0), 0);
    const totSteps = ws.reduce((s, w) => s + (+w.steps || 0), 0);
    return `
      <div class="sub-hd"><button id="sub-back">‹</button><h2>Lịch sử đi bộ GPS</h2></div>
      <div class="hero-card" style="padding:18px">
        <div class="sf-grid-2" style="text-align:center">
          <div><div style="font-size:28px;font-weight:900">${formatKm(totKm, 2)} km</div><div style="font-size:12px;opacity:.85">Tổng quãng đường</div></div>
          <div><div style="font-size:28px;font-weight:900">${totSteps.toLocaleString('vi-VN')}</div><div style="font-size:12px;opacity:.85">Tổng số bước</div></div>
        </div>
        <button class="btn-soft btn-full" id="btn-walk-race-pred" style="margin-top:12px;padding:9px;font-size:12.5px;background:rgba(8,12,20,0.45)">⏱️ Dự đoán thành tích 5K / 10K / 21K</button>
      </div>
      <div class="ctb" style="margin:0 0 8px">
        ${['ALL', 'Walk', 'Run', 'Hike', 'Cycle']
          .map((a) => `<button data-wf="${a}" class="${(S.walkFilter || 'ALL') === a ? 'on' : ''}">${a === 'ALL' ? 'Tất cả' : a}</button>`)
          .join('')}
      </div>
      <input id="walk-search" placeholder="🔍 Tìm theo ngày, bộ môn, ghi chú..." value="${esc(S.walkQuery || '')}" style="margin-bottom:10px">
      ${ws.length ? ws.map(renderWalkMiniCard).join('') : '<div class="sf-card t-muted t-sm" style="text-align:center;padding:24px">Không có buổi đi bộ nào khớp bộ lọc.</div>'}
    `;
  }

  if (S.sub === 'groups') {
    const grps = d.groups || [];
    return `
      <div class="sub-hd"><button id="sub-back">‹</button><h2>Nhóm ShareFit</h2></div>
      <p class="t-muted t-sm" style="margin:0 0 12px">Tạo nhóm lấy mã mời 6 ký tự hoặc nhập mã của bạn bè để cùng xem bài đăng, chuỗi tập, kỷ lục, bản đồ đi bộ &amp; biểu đồ cân nặng của nhau.</p>

      <div class="sf-card">
        <label class="fld-lbl">Tạo nhóm mới</label>
        <input id="grp-new-name" maxlength="40" placeholder="VD: Hội chạy bộ công viên">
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
            <div class="sf-grid-2" style="gap:8px">
              <button class="btn-soft" style="padding:9px;font-size:12px" data-open-sqhub="${g.id}">👥 Bảng tin Nhóm</button>
              <button class="btn-danger" style="padding:9px;font-size:12px" data-leave-grp="${g.id}">Rời nhóm</button>
            </div>
          </div>`
        )
        .join('')}
    `;
  }

  const u = getUser(d.me);
  const myPosts = d.posts.filter((p) => p.user_id === d.me);
  const myWalks = (d.walks || []).filter((w) => w.user_id === d.me);
  const myLifeKm = myWalks.reduce((s, w) => s + (+w.distance || 0), 0);
  const myLifeCal = myWalks.reduce((s, w) => s + (+w.calories || 0), 0);
  let myLifeVol = 0;
  for (const p of myPosts) {
    try {
      const exs = p.workout_json ? JSON.parse(p.workout_json) : [];
      if (Array.isArray(exs)) myLifeVol += exs.reduce((a, x) => a + (x.sets || 1) * (x.reps || 1) * (x.kg || 0), 0);
    } catch (e) {}
  }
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
      <div class="life-stats-grid">
        <div><b>${userStats(d.me).days}</b><small>Ngày tập</small></div>
        <div><b>${myLifeKm.toFixed(1)}</b><small>km GPS</small></div>
        <div><b>${(myLifeVol / 1000).toFixed(1)}t</b><small>Tấn tạ</small></div>
        <div><b>${myLifeCal}</b><small>Calo GPS</small></div>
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

    ${(() => {
      const bdg = computeBadges(d, d.me, userStats(d.me));
      const un = bdg.filter((x) => x.unlocked).length;
      return `<div class="sf-link-row" id="go-badges">
        <div class="sf-ico amber">🏆</div>
        <div class="sf-row-mid"><b>Thành tích &amp; Huy hiệu</b><span>16 danh hiệu luyện tập &amp; đi bộ GPS</span></div>
        <div class="sf-row-end">${un}/${bdg.length} ›</div>
      </div>`;
    })()}

    <div class="sf-link-row" id="go-goals">
      <div class="sf-ico teal">🎯</div>
      <div class="sf-row-mid"><b>Mục tiêu cá nhân</b><span>${d.goals?.weekly_days || 5} buổi/tuần · ${d.goals?.weekly_km || 15} km · ${(d.goals?.daily_water || 2000) / 1000}L nước</span></div>
      <div class="sf-row-end">Sửa ›</div>
    </div>

    <div class="sf-link-row" id="go-calc">
      <div class="sf-ico sky">🧮</div>
      <div class="sf-row-mid"><b>Máy tính 1RM, Đĩa tạ &amp; 5K/21K</b><span>Tính sức mạnh tối đa, xếp tạ đòn &amp; dự đoán thành tích chạy</span></div>
      <div class="sf-row-end">Mở ›</div>
    </div>

    <div class="sf-link-row" id="go-recov">
      <div class="sf-ico emerald">🧘</div>
      <div class="sf-row-mid"><b>Giãn cơ 5 phút &amp; Thở hạ nhiệt</b><span>6 động tác giãn cơ giọng nói &amp; bài thở 4–4–4–4</span></div>
      <div class="sf-row-end">Tập ›</div>
    </div>

    <div class="sf-link-row" id="go-walkhist">
      <div class="sf-ico teal">🗺️</div>
      <div class="sf-row-mid"><b>Lịch sử đi bộ GPS</b><span>Bản đồ lộ trình, 3D Flyover &amp; thống kê</span></div>
      <div class="sf-row-end">${myWalks.length} buổi ›</div>
    </div>

    <div class="sf-link-row" id="go-heatmap">
      <div class="sf-ico sky">🔥</div>
      <div class="sf-row-mid"><b>Bản đồ nhiệt &amp; Lãnh thổ</b><span>Xem toàn bộ cung đường &amp; ô 250m đã chinh phục</span></div>
      <div class="sf-row-end">Mở ›</div>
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

    ${renderTrophyCaseHtml(d, d.me, userStats(d.me), esc)}
    ${renderHeatmapHtml(d, d.me)}
    ${renderWeeklyRhythmHtml(d, d.me)}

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
      <button class="btn-ghost btn-full" id="btn-export-csv" style="margin-top:8px;font-size:12.5px;border:1px solid var(--line)">📥 Xuất bảng dữ liệu Excel (.CSV)</button>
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
      <div class="sf-ico sky">🎨</div>
      <div class="sf-row-mid"><b>Giao diện ứng dụng</b><span>Chuyển đổi giữa Tối (Facebook), Sáng và Đen OLED</span></div>
      <div class="sf-row-end">${S.themeMode === 'light' ? 'Sáng ☀️' : S.themeMode === 'oled' ? 'OLED 🖤' : 'Tối 🌙'}</div>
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
    <div style="background:var(--surface-soft);border-radius:14px;padding:12px;font-size:13px;white-space:pre-wrap;margin-bottom:12px;max-height:150px;overflow-y:auto">${esc(info.notes || 'Cập nhật giao diện & tính năng mới.')}</div>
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
    toast('Đã bỏ qua bản cập nhật này.');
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
    <label class="fld-lbl">Ảnh (tối đa 10)</label>
    <div id="ep" class="ep-grid"></div>
    <input id="ef" type="file" accept="image/*" multiple hidden>
    <label class="fld-lbl">Tiêu đề</label>
    <input id="et" maxlength="80" value="${esc(p.title || '')}">
    <label class="fld-lbl">Ghi chú</label>
    <textarea id="en" rows="3" maxlength="500">${esc(p.note || '')}</textarea>
    <div class="sf-grid-2">
      <div><label class="fld-lbl">Cân nặng (kg)</label><input id="ew" type="number" step="0.1" value="${p.weight || ''}"></div>
      <div><label class="fld-lbl">Chiều cao (cm)</label><input id="eh" type="number" step="0.1" value="${p.height || ''}"></div>
    </div>
    <p id="es" class="t-muted t-xs"></p>
    <div class="sf-grid-2"><button id="ep-no">Huỷ</button><button class="btn-primary" id="ep-ok">Lưu thay đổi</button></div>
  </div>`;
  document.body.appendChild(o);
  pushOverlay('ep', () => o.remove());

  const drawImgs = () => {
    o.querySelector('#ep').innerHTML =
      keep.map((u, i) => `<div class="ep-thumb"><img referrerpolicy="no-referrer" src="${esc(u)}"><button data-k="${i}">×</button></div>`).join('') +
      add.map((f, i) => `<div class="ep-thumb"><img src="${URL.createObjectURL(f)}"><button data-a="${i}">×</button></div>`).join('') +
      (keep.length + add.length < 10 ? `<label class="ep-thumb add-more" for="ef">+</label>` : '');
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
      toast('Đã cập nhật bài đăng & Drive!');
    } catch (err) {
      if (!handleDriveError(err)) es.textContent = 'Lỗi: ' + (err.message || err);
      btn.disabled = false;
    }
  };
  drawImgs();
}

/* ===== BOTTOM NAV (Clean Flat Facebook-Style 5-Tab Bar) ===== */
function bottomNavHtml() {
  const items = [
    { id: 'cal', label: 'Bảng tin', icon: IC.cal },
    { id: 'walk', label: 'Đi bộ', icon: IC.walk },
    { id: 'add', label: 'Đăng bài', icon: IC.add },
    { id: 'body', label: 'Sức khoẻ', icon: IC.body },
    { id: 'rank', label: 'Xếp hạng', icon: IC.rank },
  ];
  return `<nav class="bnav">${items
    .map((t) => `<button class="${S.tab === t.id ? 'on' : ''}" data-nav="${t.id}">${ic(t.icon, 21)}<span>${t.label}</span></button>`)
    .join('')}</nav>`;
}

/* ===== MAIN RENDER ===== */
function render(keepScroll = false) {
  const A = $('#app');

  if (!store.isLoggedIn()) {
    unmountLiveWalkMap();
    document.body.classList.remove('walk-mode');
    A.classList.remove('full-bleed');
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
      <div class="skel-card" style="height:175px"></div>
      <div class="skel-card" style="height:88px"></div>
      <div class="skel-card" style="height:220px"></div>
    </div>`;
    return;
  }

  const isWalk = S.tab === 'walk';
  document.body.classList.toggle('walk-mode', isWalk);
  A.classList.toggle('full-bleed', isWalk);
  if (!isWalk) unmountLiveWalkMap();

  let viewHtml = '';
  if (S.tab === 'cal') viewHtml = renderCalTab();
  else if (S.tab === 'walk') viewHtml = renderWalkScreenHtml(walkEngine.getSnapshot());
  else if (S.tab === 'add') viewHtml = renderAddTab();
  else if (S.tab === 'body') viewHtml = renderBodyTab();
  else if (S.tab === 'rank') viewHtml = renderRankTab();
  else if (S.tab === 'me') viewHtml = renderProfileTab();

  A.innerHTML = viewHtml + bottomNavHtml();
  if (!keepScroll && !isWalk) window.scrollTo(0, 0);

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
  $('#btn-open-spot')?.addEventListener('click', () => {
    hapticLight();
    openSpotlightModal(store.data, ctx, {
      onTool: async (id) => {
        if (id === 'ai') {
          openAiCoachModal(store.data, store.data.me, userStats(store.data.me), ctx, (cta) => {
            if (cta === 'walk') {
              S.tab = 'walk';
              render();
            } else if (cta === 'recovery') openRecoveryModal(ctx);
          });
        } else if (id === 'heatmap') {
          const { openHeatmapExplorer } = await import('./features/heatmapExplorer.js');
          openHeatmapExplorer(store.data, ctx);
        } else if (id === 'squad') {
          openSquadHubModal(store.data, ctx, userStats);
        } else if (id === 'routines') {
          openRoutinesHelper();
        } else if (id === 'calc') {
          const bestW = (store.data.walks || []).filter((w) => w.user_id === store.data.me && +w.distance >= 1).sort((a, b) => (+a.avg_pace || 9999) - (+b.avg_pace || 9999))[0] || null;
          openFitnessCalcModal('1rm', bestW, ctx);
        } else if (id === 'recovery') {
          openRecoveryModal(ctx);
        } else if (id === 'timer') {
          openRestTimerModal(ctx);
        }
      },
      onDuel: (uid) => openDuelModal(store.data, uid, ctx, userStats),
      onWalk: (w) => openWalkSummary(w, ctx),
      onJumpDate: (dt) => {
        S.tab = 'cal';
        S.sub = null;
        S.sel = dt;
        S.mon = new Date(dt + 'T00:00');
        render();
      },
    });
  });
  $('#btn-open-notifs')?.addEventListener('click', () => {
    hapticLight();
    openNotificationsModal(store.data, ctx, (it) => {
      if (it.type === 'walk') {
        const w = (store.data.walks || []).find((x) => String(x.id) === String(it.id));
        if (w) openWalkSummary(w, ctx);
      } else if (it.type === 'post') {
        const p = (store.data.posts || []).find((x) => String(x.id) === String(it.id));
        if (p) {
          S.tab = 'cal';
          S.sel = p.date;
          S.mon = new Date(p.date + 'T00:00');
          S.cm[p.id] = true;
          render();
        }
      } else if (it.type === 'challenge') {
        S.tab = 'rank';
        S.rk = 'challenges';
        render();
      }
    });
    render(true);
  });
  $('#sub-back')?.addEventListener('click', () => {
    S.sub = null;
    render();
  });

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

  if (S.tab === 'cal') bindCalEvents();
  else if (S.tab === 'add') bindAddEvents();
  else if (S.tab === 'body') bindBodyEvents();
  else if (S.tab === 'rank') bindRankEvents();
  else if (S.tab === 'me') bindProfileEvents();
}

function openGoalsHelper() {
  openGoalsModal(
    store.data.goals,
    async (payload) => {
      await store.saveGoals(payload);
      hapticSuccess();
      render(true);
      toast('Đã lưu mục tiêu cá nhân! 🎯');
    },
    ctx
  );
}

function openRoutinesHelper() {
  openRoutinesModal(
    store.data,
    {
      onLoadToPost: (name, exList) => {
        S.draftTitle = name;
        S.draftWorkout = exList;
        S.tab = 'add';
        render();
        toast(`Đã nạp lịch "${name}" vào bài đăng!`);
      },
      onStartLive: (name, exList) => {
        openLiveGymSessionModal(
          name,
          exList,
          (rName, doneList, mins) => {
            S.draftTitle = `${rName} (${mins}p)`;
            S.draftWorkout = doneList;
            S.tab = 'add';
            render();
            toast(`Hoàn thành buổi tập ${mins} phút! Chọn ảnh để đăng bài ngay 💪`);
          },
          ctx
        );
      },
      onSaveCustom: S.draftWorkout.length
        ? async (name) => {
            await store.saveRoutine(name, S.draftWorkout);
            hapticSuccess();
            toast(`Đã lưu mẫu lịch "${name}"!`);
          }
        : null,
      onDeleteCustom: async (id) => {
        await store.deleteRoutine(id);
        toast('Đã xoá mẫu lịch tập');
      },
    },
    ctx
  );
}

function bindCalEvents() {
  $('#inline-upd-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (S.pendingUpdate) openUpdateModal(S.pendingUpdate);
  });
  $('#fb-comp-open')?.addEventListener('click', () => {
    hapticLight();
    S.tab = 'add';
    render();
  });
  $('#fb-act-photo')?.addEventListener('click', () => {
    hapticLight();
    S.tab = 'add';
    render();
  });
  $('#fb-act-walk')?.addEventListener('click', () => {
    hapticLight();
    S.tab = 'walk';
    render();
  });
  $('#hero-rings-tap')?.addEventListener('click', () => {
    hapticLight();
    openGoalsHelper();
  });
  $('#q-routines')?.addEventListener('click', () => {
    hapticLight();
    openRoutinesHelper();
  });
  $('#q-timer')?.addEventListener('click', () => {
    hapticLight();
    openRestTimerModal(ctx);
  });
  $('#q-goals')?.addEventListener('click', () => {
    hapticLight();
    openGoalsHelper();
  });
  $('#q-badges')?.addEventListener('click', () => {
    hapticLight();
    S.tab = 'me';
    S.sub = 'badges';
    render();
  });
  $('#open-ai-coach')?.addEventListener('click', () => {
    hapticLight();
    openAiCoachModal(store.data, store.data.me, userStats(store.data.me), ctx, (cta) => {
      if (cta === 'walk') {
        S.tab = 'walk';
        render();
      } else if (cta === 'recovery') {
        openRecoveryModal(ctx);
      }
    });
  });
  $('#open-squad-setup')?.addEventListener('click', () => {
    hapticLight();
    S.tab = 'me';
    S.sub = 'groups';
    render();
  });
  $('#sq-open-hub')?.addEventListener('click', () => {
    hapticLight();
    openSquadHubModal(store.data, ctx, userStats);
  });
  $('#sq-invite-btn')?.addEventListener('click', () => {
    hapticLight();
    const pulse = computeSquadPulse(store.data, userStats);
    if (pulse.activeGroup) openGroupInviteModal(pulse.activeGroup, { memberCount: pulse.members.length, totalKm: pulse.teamKm }, ctx);
  });
  document.querySelectorAll('[data-sq-mem]').forEach((btn) =>
    btn.addEventListener('click', () => {
      hapticLight();
      const pulse = computeSquadPulse(store.data, userStats);
      const mem = pulse.members.find((m) => String(m.u.id) === String(btn.dataset.sqMem));
      if (!mem) return;
      if (mem.u.id === store.data.me) {
        openSquadHubModal(store.data, ctx, userStats);
      } else if (!mem.doneToday) {
        nudgeFriend(mem, pulse.activeGroup?.name, ctx);
      } else {
        openDuelModal(store.data, mem.u.id, ctx, userStats);
      }
    })
  );
  document.querySelectorAll('[data-clone-post-gym]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      hapticMedium();
      const p = store.data.posts.find((x) => String(x.id) === String(btn.dataset.clonePostGym));
      if (!p?.workout_json) return;
      try {
        const exs = typeof p.workout_json === 'string' ? JSON.parse(p.workout_json) : p.workout_json;
        if (!Array.isArray(exs) || !exs.length) return;
        const ownerNm = getUser(p.user_id).name || 'Bạn bè';
        const rName = (p.title ? p.title.slice(0, 32) : 'Giáo án') + ' (' + ownerNm + ')';
        await store.saveRoutine(rName, exs);
        hapticSuccess();
        toast('📋 Đã lưu giáo án "' + rName + '" vào Lịch Gym của bạn!');
      } catch (err) {
        toast('Lỗi lưu giáo án: ' + (err.message || err));
      }
    })
  );
  $('#btn-open-checkin')?.addEventListener('click', () => {
    hapticLight();
    const todayCk = (store.data.checkins || []).find((c) => c.date === store.data.today) || null;
    openCheckinModal(
      todayCk,
      async (payload) => {
        await store.saveCheckin(payload);
        hapticSuccess();
        render(true);
        toast('Đã lưu check-in thể trạng hôm nay! ⚡');
      },
      ctx
    );
  });

  const adjustWater = async (delta) => {
    hapticLight();
    const wp = computeWeeklyProgress(store.data, store.data.me);
    const next = Math.max(0, wp.waterMl + delta);
    try {
      await store.setWater(next);
      render(true);
      if (next >= (wp.goals.daily_water || 2000) && wp.waterMl < (wp.goals.daily_water || 2000)) {
        launchNeonConfetti(1800);
        toast('💧 Tuyệt vời! Bạn đã uống đủ nước hôm nay!');
      }
    } catch (err) {
      toast(err.message || 'Lỗi lưu lượng nước');
    }
  };
  document.querySelectorAll('[data-water-add]').forEach((b) =>
    b.addEventListener('click', () => adjustWater(+b.dataset.waterAdd || 250))
  );
  $('#btn-water-custom')?.addEventListener('click', () => {
    hapticLight();
    openCustomWaterModal(
      (ml) => adjustWater(ml),
      () => render(true),
      ctx
    );
  });
  $('#btn-water-minus')?.addEventListener('click', () => adjustWater(-250));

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
  $('#btn-open-routines')?.addEventListener('click', () => {
    hapticLight();
    openRoutinesHelper();
  });
  $('#btn-open-gym-builder')?.addEventListener('click', () => {
    hapticLight();
    openGymBuilderModal(
      S.draftWorkout,
      (list) => {
        S.draftWorkout = list;
        render(true);
      },
      ctx
    );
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
      let uploadFiles = S.selectedFiles;
      if ($('#chk-stamp-photo')?.checked) {
        st.textContent = '✨ Đang đóng dấu thông số ShareFit lên ảnh...';
        const stInfo = userStats(store.data.me);
        const wVal = +$('#pw').value || getMyLatestBody()?.weight || 0;
        const meName = getUser(store.data.me).name || '';
        uploadFiles = [];
        for (const f of S.selectedFiles) {
          uploadFiles.push(await stampFitnessWatermark(f, { date: d, streak: stInfo.cur + 1, weight: wVal, userName: meName }));
        }
      }
      const res = await store.addPost(
        {
          date: d,
          files: uploadFiles,
          title: $('#ti').value,
          note: $('#no').value,
          weight: +$('#pw').value || null,
          height: +$('#ph').value || null,
          workout_json: S.draftWorkout.length ? JSON.stringify(S.draftWorkout) : null,
        },
        (msg) => (st.textContent = msg)
      );
      S.selectedFiles = [];
      S.draftWorkout = [];
      S.draftTitle = '';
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
  $('#btn-edit-goals')?.addEventListener('click', () => {
    hapticLight();
    openGoalsHelper();
  });
  document.querySelectorAll('[data-macro-mode]').forEach((el) =>
    el.addEventListener('click', () => {
      hapticLight();
      S.macroMode = el.dataset.macroMode;
      render(true);
    })
  );
  $('#btn-add-meas')?.addEventListener('click', () => {
    hapticLight();
    const d = store.data;
    openAddMeasurementModal(
      (d.measurements || [])[0] || null,
      getMyLatestBody(),
      getUser(d.me),
      async (payload) => {
        await store.addMeasurement(payload);
        hapticSuccess();
        render(true);
        toast('Đã lưu số đo vòng cơ thể! 📏');
      },
      ctx
    );
  });
  $('#btn-body-calc')?.addEventListener('click', () => {
    hapticLight();
    const bestW = (store.data.walks || []).filter((w) => w.user_id === store.data.me && +w.distance >= 1).sort((a, b) => (+a.avg_pace || 9999) - (+b.avg_pace || 9999))[0] || null;
    openFitnessCalcModal('1rm', bestW, ctx);
  });
  $('#btn-body-recov')?.addEventListener('click', () => {
    hapticLight();
    openRecoveryModal(ctx);
  });
  $('#btn-body-ai')?.addEventListener('click', () => {
    hapticLight();
    openAiCoachModal(store.data, store.data.me, userStats(store.data.me), ctx, (cta) => {
      if (cta === 'walk') {
        S.tab = 'walk';
        render();
      } else if (cta === 'recovery') {
        openRecoveryModal(ctx);
      }
    });
  });
  $('#open-ai-coach')?.addEventListener('click', () => {
    hapticLight();
    openAiCoachModal(store.data, store.data.me, userStats(store.data.me), ctx, (cta) => {
      if (cta === 'walk') {
        S.tab = 'walk';
        render();
      } else if (cta === 'recovery') openRecoveryModal(ctx);
    });
  });
  $('#btn-open-checkin')?.addEventListener('click', () => {
    hapticLight();
    const todayCk = (store.data.checkins || []).find((c) => c.date === store.data.today) || null;
    openCheckinModal(
      todayCk,
      async (payload) => {
        await store.saveCheckin(payload);
        hapticSuccess();
        render(true);
        toast('Đã lưu check-in thể trạng hôm nay!');
      },
      ctx
    );
  });
  const adjustBodyWater = async (delta) => {
    hapticLight();
    const wp = computeWeeklyProgress(store.data, store.data.me);
    const next = Math.max(0, wp.waterMl + delta);
    try {
      await store.setWater(next);
      render(true);
      if (next >= (wp.goals.daily_water || 2000) && wp.waterMl < (wp.goals.daily_water || 2000)) {
        launchNeonConfetti(1800);
        toast('Tuyệt vời! Bạn đã uống đủ nước hôm nay!');
      }
    } catch (err) {
      toast(err.message || 'Lỗi lưu lượng nước');
    }
  };
  document.querySelectorAll('[data-water-add]').forEach((b) =>
    b.addEventListener('click', () => adjustBodyWater(+b.dataset.waterAdd || 250))
  );
  $('#btn-water-custom')?.addEventListener('click', () => {
    hapticLight();
    openCustomWaterModal(
      (ml) => adjustBodyWater(ml),
      () => render(true),
      ctx
    );
  });
  $('#btn-water-minus')?.addEventListener('click', () => adjustBodyWater(-250));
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
  document.querySelectorAll('[data-duel-uid]').forEach((el) =>
    el.addEventListener('click', () => {
      hapticLight();
      openDuelModal(store.data, el.dataset.duelUid, ctx, userStats);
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
  $('#ch-go-groups')?.addEventListener('click', () => {
    S.tab = 'me';
    S.sub = 'groups';
    render();
  });
  $('#btn-new-challenge')?.addEventListener('click', () => {
    hapticLight();
    openCreateChallengeModal(
      store.data.activeGroupId,
      async (payload) => {
        await store.createChallenge(payload);
        hapticSuccess();
        render(true);
        toast('Đã tạo thử thách nhóm mới! 🏁');
      },
      ctx
    );
  });
  document.querySelectorAll('[data-del-ch]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('Xoá thử thách này?')) return;
      await store.deleteChallenge(+b.dataset.delCh);
      render(true);
      toast('Đã xoá thử thách');
    })
  );
}

function bindProfileEvents() {
  if (S.sub === 'badges') {
    const badges = computeBadges(store.data, store.data.me, userStats(store.data.me));
    document.querySelectorAll('[data-badge-id]').forEach((el) =>
      el.addEventListener('click', () => {
        hapticLight();
        const b = badges.find((x) => x.id === el.dataset.badgeId);
        if (b) openBadgeDetailModal(b, ctx);
      })
    );
    return;
  }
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
        const n = $('#album-search');
        if (n) {
          n.focus();
          try { n.setSelectionRange(pos, pos); } catch (e) {}
        }
      });
    }
    return;
  }
  if (S.sub === 'walkhist') {
    $('#btn-walk-race-pred')?.addEventListener('click', () => {
      hapticLight();
      const bestW = (store.data.walks || []).filter((w) => w.user_id === store.data.me && +w.distance >= 1).sort((a, b) => (+a.avg_pace || 9999) - (+b.avg_pace || 9999))[0] || null;
      openFitnessCalcModal('race', bestW, ctx);
    });
    document.querySelectorAll('[data-wf]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        S.walkFilter = b.dataset.wf;
        render(true);
      })
    );
    const inp = $('#walk-search');
    if (inp) {
      inp.addEventListener('input', () => {
        S.walkQuery = inp.value;
        const pos = inp.selectionStart;
        render(true);
        const n = $('#walk-search');
        if (n) {
          n.focus();
          try { n.setSelectionRange(pos, pos); } catch (e) {}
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
    document.querySelectorAll('[data-qr-grp]').forEach((b) =>
      b.addEventListener('click', () => {
        hapticLight();
        const grp = (store.data.groups || []).find((g) => String(g.id) === String(b.dataset.qrGrp));
        if (grp) {
          const pulse = computeSquadPulse(store.data, userStats);
          openGroupInviteModal(grp, { memberCount: grp.member_count || pulse.members.length, totalKm: pulse.teamKm }, ctx);
        }
      })
    );
    document.querySelectorAll('[data-open-sqhub]').forEach((b) =>
      b.addEventListener('click', async () => {
        hapticLight();
        const gid = +b.dataset.openSqhub;
        if (store.data.activeGroupId !== gid) {
          await store.switchGroup(gid);
          render(true);
        }
        openSquadHubModal(store.data, ctx, userStats);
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
  $('#go-badges')?.addEventListener('click', () => {
    hapticLight();
    S.sub = 'badges';
    render();
  });
  $('#go-goals')?.addEventListener('click', () => {
    hapticLight();
    openGoalsHelper();
  });
  $('#go-calc')?.addEventListener('click', () => {
    hapticLight();
    const bestW = (store.data.walks || []).filter((w) => w.user_id === store.data.me && +w.distance >= 1).sort((a, b) => (+a.avg_pace || 9999) - (+b.avg_pace || 9999))[0] || null;
    openFitnessCalcModal('1rm', bestW, ctx);
  });
  $('#go-recov')?.addEventListener('click', () => {
    hapticLight();
    openRecoveryModal(ctx);
  });
  $('#btn-export-csv')?.addEventListener('click', () => {
    hapticLight();
    const d = store.data;
    const rows = ['Loai,Ngay,ChiTiet,GiaTri1,GiaTri2,GiaTri3'];
    for (const w of (d.walks || []).filter((x) => x.user_id === d.me)) {
      rows.push(`GPS,${w.date},${w.activity || 'Walk'},${w.distance || 0}km,${w.steps || 0}buoc,${w.calories || 0}kcal`);
    }
    for (const l of (d.logs || []).filter((x) => x.user_id === d.me)) {
      rows.push(`CoThe,${l.date},CanNang,${l.weight}kg,${l.height}cm,`);
    }
    const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sharefit-export-${d.today || 'data'}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Đã xuất bảng dữ liệu Excel (.CSV)! 📥');
  });
  $('#btn-toggle-oled')?.addEventListener('click', () => {
    hapticLight();
    S.themeMode = S.themeMode === 'dark' ? 'light' : S.themeMode === 'light' ? 'oled' : 'dark';
    localStorage.setItem('sf_theme', S.themeMode);
    applyThemeMode();
    render(true);
    toast(S.themeMode === 'light' ? 'Đã bật giao diện Sáng kiểu Facebook' : S.themeMode === 'oled' ? 'Đã bật nền đen thuần OLED' : 'Đã bật giao diện Tối Facebook');
  });
  $('#btn-share-pr-poster')?.addEventListener('click', () => {
    sharePrTrophyPoster(getUser(store.data.me), store.data, store.data.me, userStats(store.data.me), ctx);
  });
  $('#go-walkhist')?.addEventListener('click', () => {
    S.sub = 'walkhist';
    render();
  });
  $('#go-heatmap')?.addEventListener('click', async () => {
    hapticLight();
    const { openHeatmapExplorer } = await import('./features/heatmapExplorer.js');
    openHeatmapExplorer(store.data, ctx);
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
      alert(`Khôi phục từ Drive xong!\n• +${r.added || 0} bài đăng\n• +${r.walks || 0} buổi đi bộ\n• +${r.logs || 0} mốc cân nặng`);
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
    if (!confirm('Xoá tài khoản vĩnh viễn? Toàn bộ bài đăng, ảnh trên Google Drive, buổi đi bộ và dữ liệu cân nặng sẽ bị xoá.')) return;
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
    alert('Chưa cấu hình máy chủ đăng nhập ShareFit Sync.');
    return;
  }
  const url = `${syncUrl}/auth/mobile?mode=login`;
  if (Capacitor.isNativePlatform()) {
    await Browser.open({ url, presentationStyle: 'popover' });
  } else {
    window.open(url, '_blank');
  }
}

/* ===== BOOTSTRAP ===== */
async function bootstrap() {
  if (Capacitor.isNativePlatform()) {
    try {
      await StatusBar.setStyle({ style: Style.Dark });
      await StatusBar.setBackgroundColor({ color: '#080c14' });
    } catch (e) {}

    CapApp.addListener('backButton', () => {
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

    CapApp.addListener('appStateChange', async ({ isActive }) => {
      if (!store.isLoggedIn()) return;
      if (isActive) {
        const res = await walkEngine.syncFromNative();
        if (res.openWalkRequested) {
          S.tab = 'walk';
          S.sub = null;
          render();
        } else if (!res.active) {
          // App returned to foreground without active workout -> warm live GPS + compass immediately!
          walkEngine.startPreviewGps(getMyLatestBody()?.height);
        }
      } else {
        // App went to background: pause preview GPS ONLY if no active workout is recording!
        if (walkEngine.status === 'idle') {
          walkEngine.stopPreviewGps();
        }
      }
    });

    WalkTrackerNative.addListener('openWalkTab', async () => {
      await walkEngine.syncFromNative();
      if (store.isLoggedIn()) {
        S.tab = 'walk';
        S.sub = null;
        render();
      }
    }).catch(() => {});

    CapApp.addListener('appUrlOpen', async ({ url }) => {
      if (!url) return;
      // 1-Tap Deep Link: sharefit://join/<CODE>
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
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 520"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f2847"/><stop offset="100%" stop-color="#1d4ed8"/></linearGradient></defs><rect width="800" height="520" fill="url(#g)"/><circle cx="640" cy="120" r="140" fill="#38bdf8" fill-opacity="0.16"/><text x="400" y="215" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-size="26" font-weight="800">SHAREFIT WORKOUT</text><text x="400" y="280" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="44" font-weight="900">Push Day · 67.2 kg</text><text x="400" y="332" text-anchor="middle" fill="#cbd5e1" font-family="sans-serif" font-size="22">3 bài tập · 2.940 kg Volume</text></svg>`
      );
    store.token = 'dev_qa';
    store.data = {
      me: 'u1',
      activeGroupId: 1,
      today: td,
      now: Date.now(),
      groups: [{ id: 1, code: 'SF8K2M', name: 'Hội chạy bộ sáng', member_count: 2 }],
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
          title: 'Buổi đẩy ngực & vai cực cháy',
          note: 'Lên tạ mới 60kg Bench Press khá mượt!',
          workout_json: JSON.stringify([
            { name: 'Đẩy ngực ngang (Bench Press)', sets: 4, reps: 8, kg: 60 },
            { name: 'Đẩy vai tạ đơn', sets: 3, reps: 10, kg: 16 },
            { name: 'Ép ngực cáp (Cable Fly)', sets: 3, reps: 12, kg: 15 },
          ]),
          created: Date.now() - 1800000,
        },
        {
          id: 100,
          user_id: 'u1',
          date: '2026-12-18',
          img: demoSvg,
          imgs: JSON.stringify([demoSvg]),
          weight: 68.5,
          height: 172,
          title: 'Khởi động tháng 12 · Squat & Lưng',
          note: 'Bắt đầu chu kỳ siết mỡ mới!',
          workout_json: JSON.stringify([
            { name: 'Squat tạ đòn', sets: 4, reps: 8, kg: 70 },
            { name: 'Kéo xô rộng tay (Lat Pulldown)', sets: 3, reps: 10, kg: 50 },
          ]),
          created: Date.now() - 8 * 86400000,
        },
        {
          id: 102,
          user_id: 'u2',
          date: yd,
          img: demoSvg,
          imgs: JSON.stringify([demoSvg]),
          weight: 54.0,
          height: 163,
          title: 'Cardio nhẹ buổi sáng',
          note: 'Giữ chuỗi 5 ngày liên tiếp!',
          workout_json: null,
          created: Date.now() - 86400000,
        },
      ],
      walks: [
        {
          id: 10,
          user_id: 'u1',
          date: td,
          activity: 'Walk',
          started: Date.now() - 3600000,
          duration: 2140,
          distance: 3.45,
          steps: 4620,
          calories: 215,
          elev_gain: 18,
          avg_pace: 620,
          route: JSON.stringify([
            [21.0285, 105.8542],
            [21.0298, 105.8551],
            [21.031, 105.856],
            [21.0322, 105.8545],
            [21.033, 105.852],
            [21.0312, 105.8515],
            [21.0292, 105.853],
          ]),
          splits: JSON.stringify([
            { km: 1, pace: 605, duration: 605 },
            { km: 2, pace: 582, duration: 582 },
            { km: 3, pace: 645, duration: 645 },
          ]),
          elev_profile: JSON.stringify([
            { km: 0, alt: 12, spd: 5.2 },
            { km: 0.5, alt: 16, spd: 5.8 },
            { km: 1.0, alt: 22, spd: 6.0 },
            { km: 1.5, alt: 19, spd: 6.1 },
            { km: 2.0, alt: 28, spd: 6.2 },
            { km: 2.5, alt: 24, spd: 5.6 },
            { km: 3.0, alt: 30, spd: 5.4 },
            { km: 3.45, alt: 26, spd: 5.5 },
          ]),
          note: 'Đi bộ quanh Hồ Gươm chiều mát',
          created: Date.now() - 1200000,
        },
        {
          id: 11,
          user_id: 'u2',
          date: yd,
          activity: 'Run',
          started: Date.now() - 90000000,
          duration: 1820,
          distance: 5.12,
          steps: 6450,
          calories: 360,
          elev_gain: 24,
          avg_pace: 355,
          route: JSON.stringify([
            [21.0245, 105.8412],
            [21.0275, 105.8435],
            [21.0295, 105.8418],
          ]),
          splits: JSON.stringify([
            { km: 1, pace: 350, duration: 350 },
            { km: 2, pace: 342, duration: 342 },
            { km: 3, pace: 360, duration: 360 },
            { km: 4, pace: 358, duration: 358 },
            { km: 5, pace: 348, duration: 348 },
          ]),
          elev_profile: JSON.stringify([
            { km: 0, alt: 10, spd: 9.8 },
            { km: 2.5, alt: 24, spd: 10.2 },
            { km: 5.12, alt: 18, spd: 10.0 },
          ]),
          note: '',
          created: Date.now() - 88000000,
        },
      ],
      logs: [
        { user_id: 'u1', date: '2026-12-18', weight: 68.5, height: 172 },
        { user_id: 'u1', date: '2026-12-22', weight: 67.9, height: 172 },
        { user_id: 'u1', date: td, weight: 67.2, height: 172 },
      ],
      goals: { weekly_days: 5, weekly_km: 15, daily_steps: 8000, daily_water: 2000, target_weight: 64.5, age: 24, activity_lvl: 1.55 },
      water_logs: [{ date: td, ml: 1250 }],
      reactions: [
        { target_type: 'post', target_id: 101, user_id: 'u2', emoji: '🔥', created: Date.now() - 900000 },
        { target_type: 'post', target_id: 101, user_id: 'u2', emoji: '💪', created: Date.now() - 800000 },
        { target_type: 'walk', target_id: 10, user_id: 'u2', emoji: '👏', created: Date.now() - 600000 },
      ],
      challenges: [
        {
          id: 501,
          group_id: 1,
          creator_id: 'u1',
          title: 'Đua đi bộ 15km tuần cuối năm',
          metric: 'km',
          target: 15,
          start_date: '2026-12-20',
          end_date: '2026-12-31',
          created: Date.now() - 7200000,
        },
      ],
      likes: [],
      comments: [{ id: 1, post_id: 101, user_id: 'u2', text: 'Tạ lên đều quá bạn ơi! 🔥', created: Date.now() - 500000 }],
      walk_likes: [],
      walk_comments: [{ id: 1, walk_id: 10, user_id: 'u2', text: 'Pace đi bộ đẹp ghê!', created: Date.now() - 400000 }],
      routines: [
        {
          id: 901,
          name: 'Lịch tập tối ưa thích',
          exercises: JSON.stringify([
            { name: 'Đẩy ngực ngang (Bench Press)', sets: 4, reps: 8, kg: 60 },
            { name: 'Kéo xô rộng tay (Lat Pulldown)', sets: 3, reps: 10, kg: 45 },
          ]),
          created: Date.now() - 100000,
        },
      ],
      measurements: [
        { id: 2, date: td, waist: 77.5, neck: 37.5, chest: 96, hips: 93, arms: 34.5, thighs: 55.5, body_fat: 14.2, created: Date.now() },
        { id: 1, date: '2026-12-10', waist: 79.0, neck: 37.5, chest: 95, hips: 93.5, arms: 34.0, thighs: 55.0, body_fat: 15.6, created: Date.now() - 16 * 86400000 },
      ],
      checkins: [{ date: td, sleep_h: 7.5, energy: 4, soreness: 1, note: '' }],
      hidden_new_items: 0,
    };
    // DEV-only in-memory API handler so QA clicks work without hitting production server
    store.pull = async () => store.data;
    store.api = async (path, opts = {}) => {
      const b = opts.body || {};
      if (path === 'goals' && opts.method === 'PUT') {
        store.data.goals = { ...store.data.goals, ...b };
        return { ok: true };
      }
      if (path === 'water' && opts.method === 'POST') return { ok: true };
      if (path === 'walks' && opts.method === 'POST') {
        const nid = Date.now();
        store.data.walks.unshift({ id: nid, user_id: 'u1', ...b, created: Date.now() });
        return { ok: true, id: nid };
      }
      if (path === 'checkin' && opts.method === 'POST') {
        store.data.checkins = [{ date: td, ...b }, ...(store.data.checkins || []).filter((c) => c.date !== td)];
        return { ok: true };
      }
      if (path === 'measurements' && opts.method === 'POST') {
        store.data.measurements.unshift({ id: Date.now(), date: td, ...b, created: Date.now() });
        return { ok: true };
      }
      if (path === 'routines' && opts.method === 'POST') {
        store.data.routines.unshift({ id: Date.now(), name: b.name, exercises: JSON.stringify(b.exercises || []), created: Date.now() });
        return { ok: true };
      }
      if (path.startsWith('routines/') && opts.method === 'DELETE') {
        const rid = +path.split('/')[1];
        store.data.routines = store.data.routines.filter((r) => r.id !== rid);
        return { ok: true };
      }
      if (path === 'react' && opts.method === 'POST') {
        const idx = store.data.reactions.findIndex(
          (r) => r.target_type === b.target_type && r.target_id === b.target_id && r.user_id === 'u1' && r.emoji === b.emoji
        );
        if (idx >= 0) store.data.reactions.splice(idx, 1);
        else store.data.reactions.push({ ...b, user_id: 'u1', created: Date.now() });
        return { ok: true };
      }
      if (path === 'challenges' && opts.method === 'POST') {
        store.data.challenges.unshift({
          id: Date.now(),
          group_id: b.group_id,
          creator_id: 'u1',
          title: b.title,
          metric: b.metric,
          target: b.target,
          start_date: td,
          end_date: wkD(Date.parse(td) + (b.duration_days || 7) * WKD),
          created: Date.now(),
        });
        return { ok: true };
      }
      if (path.startsWith('challenges/') && opts.method === 'DELETE') {
        const cid = +path.split('/')[1];
        store.data.challenges = store.data.challenges.filter((c) => c.id !== cid);
        return { ok: true };
      }
      return { ok: true };
    };
    S.sel = td;
    if (new URLSearchParams(location.search).get('__qa_sim') === '1') {
      // Simulate immediate live GPS preview lock upon entering app (before pressing START WORKOUT!)
      walkEngine.currentPos = { lat: 21.0355, lng: 105.7645, alt: 12, accuracy: 8, ts: Date.now(), cached: false };
      walkEngine.accuracy = 8;
      let simStarted = false;
      walkEngine.subscribe((s) => {
        if (s.status === 'running' && !simStarted) {
          simStarted = true;
          const base = Date.now();
          let lat = 21.0355;
          let lng = 105.7645;
          walkEngine.onPoint({ lat, lng, accuracy: 6, speed: 0, ts: base });
          // 12 individual 0.72m PDR footsteps: 5 straight North -> 4 subtle weave (right/left) -> 3 straight North
          const headings = [0, 0, 0, 0, 0, 35, 35, 325, 325, 0, 0, 0];
          headings.forEach((deg, i) => {
            setTimeout(() => {
              const rad = (deg * Math.PI) / 180;
              lat += (0.72 * Math.cos(rad)) / 111320;
              lng += (0.72 * Math.sin(rad)) / (111320 * Math.cos((lat * Math.PI) / 180));
              walkEngine.emitHeading(deg);
              walkEngine.onPoint({ lat, lng, accuracy: 5, speed: 1.3, bearing: deg, provider: 'pdr_fused', ts: base + (i + 1) * 550 });
            }, (i + 1) * 200);
          });
        }
      });
    }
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
        if (window.scrollY <= 0 && S.tab !== 'walk' && !overlayStack.length && store.isLoggedIn()) {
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
    // Immediately warm GPS on app open (in parallel with sync!) so your blue dot is already locked before opening Walk tab!
    walkEngine.startPreviewGps();
    S.loading = true;
    render();
    try {
      await store.pull();
      S.sel = store.data.today || todayVN();
    } catch (e) {
      toast(e.message || 'Không kết nối được máy chủ');
    }
    S.loading = false;
    const nat = await walkEngine.syncFromNative();
    if (nat.openWalkRequested || nat.active) {
      S.tab = 'walk';
      S.sub = null;
    } else {
      walkEngine.startPreviewGps(getMyLatestBody()?.height);
    }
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
