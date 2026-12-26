// Local-First State & Group Sync Engine for Brand-New ShareFit v2
// Works 100% standalone & offline immediately on first launch.
// Automatically syncs photos/data to Google Drive (when connected) & Group Cloud Server (when configured).

import { APP_CONFIG, getSyncUrl } from '../config.js';
import {
  kvGet,
  kvSet,
  saveLocalMedia,
  deleteLocalMedia,
  compressImage,
  hydrateMediaCache,
} from '../storage/db.js';
import {
  isDriveConnected,
  hasValidDriveToken,
  uploadPhotoToDrive,
  deletePhotoFromDrive,
  syncDataFileToDrive,
} from './drive.js';

export const todayVN = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
export const yestVN = () => new Date(Date.now() + 7 * 36e5 - 864e5).toISOString().slice(0, 10);

function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function defaultState() {
  return {
    me: null, // local user id or google sub id
    token: null, // optional cloud sync JWT
    activeGroupId: null, // null = personal mode
    groups: [],
    users: [],
    posts: [],
    walks: [],
    logs: [],
    likes: [],
    comments: [],
    walk_likes: [],
    walk_comments: [],
    hidden_new_items: 0,
    today: todayVN(),
    now: Date.now(),
  };
}

class Store {
  constructor() {
    this.data = defaultState();
    this.nextLocalId = Date.now();
  }

  uid() {
    this.nextLocalId += 1;
    return this.nextLocalId;
  }

  async init() {
    await hydrateMediaCache();
    const saved = await kvGet('app_state', null);
    if (saved && saved.me) {
      this.data = { ...defaultState(), ...saved, today: todayVN(), now: Date.now() };
    }
    if (this.hasCloudAuth()) {
      try {
        await this.pullFromCloud();
      } catch (e) {
        console.warn('Offline or sync server unavailable, using local data:', e);
      }
    }
    return this.data;
  }

  hasCloudAuth() {
    return !!getSyncUrl() && !!this.data.token;
  }

  async saveLocal() {
    this.data.today = todayVN();
    this.data.now = Date.now();
    await kvSet('app_state', this.data);
  }

  scheduleDriveSync() {
    if (!isDriveConnected() || !hasValidDriveToken()) return;
    const me = this.data.me;
    const uMe = this.data.users.find((u) => u.id === me);
    syncDataFileToDrive({
      user: uMe || null,
      posts: this.data.posts.filter((p) => p.user_id === me),
      walks: this.data.walks.filter((w) => w.user_id === me),
      logs: this.data.logs.filter((l) => l.user_id === me),
    });
  }

  async createLocalProfile(name, gender = '') {
    const id = 'local_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    this.data = defaultState();
    this.data.me = id;
    this.data.users = [{ id, name: String(name || 'Bạn').trim().slice(0, 30) || 'Bạn', avatar: '', gender }];
    await this.saveLocal();
    return this.data;
  }

  async setCloudSession(token) {
    this.data.token = token;
    await this.pullFromCloud();
    await this.saveLocal();
    return this.data;
  }

  async api(path, opts = {}) {
    const base = getSyncUrl();
    if (!base || !this.data.token) throw new Error('Chưa kết nối máy chủ đồng bộ');
    const res = await fetch(`${base}/api/${path}`, {
      method: opts.method || 'GET',
      headers: {
        Authorization: 'Bearer ' + this.data.token,
        'Content-Type': 'application/json',
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (res.status === 401) {
      this.data.token = null;
      await this.saveLocal();
      throw new Error('Phiên đăng nhập đồng bộ đã hết hạn');
    }
    const j = await res.json();
    if (!res.ok) throw new Error(j.error || 'Lỗi máy chủ');
    return j;
  }

  async pullFromCloud() {
    if (!this.hasCloudAuth()) return this.data;
    const gParam = this.data.activeGroupId ? String(this.data.activeGroupId) : 'personal';
    const remote = await this.api(`all?group_id=${encodeURIComponent(gParam)}&client_ver=${APP_CONFIG.APP_SCHEMA_VER}`);
    this.data.me = remote.me;
    this.data.today = remote.today || todayVN();
    this.data.now = remote.now || Date.now();
    this.data.groups = remote.groups || [];
    this.data.users = remote.users || [];
    this.data.posts = remote.posts || [];
    this.data.logs = remote.logs || [];
    this.data.likes = remote.likes || [];
    this.data.comments = remote.comments || [];
    this.data.walks = remote.walks || [];
    this.data.walk_likes = remote.walk_likes || [];
    this.data.walk_comments = remote.walk_comments || [];
    this.data.hidden_new_items = remote.hidden_new_items || 0;
    await this.saveLocal();
    return this.data;
  }

  /* ===== MEDIA UPLOAD (Ultra-lightweight Local WebP + Auto Drive) ===== */
  async storeCompressedImage(fileOrBlob, maxDim = 1080, quality = 0.72) {
    const comp = await compressImage(fileOrBlob, maxDim, quality);
    const localId = 'img_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    await saveLocalMedia(localId, comp.blob, comp.thumbBlob, null);

    let finalRef = 'local://' + localId;
    let driveId = null;

    // Auto-upload to Google Drive if connected
    if (isDriveConnected() && hasValidDriveToken()) {
      try {
        const dr = await uploadPhotoToDrive(localId, comp.blob, `sf_${localId}.webp`);
        if (dr?.publicUrl) {
          driveId = dr.driveId;
          // If cloud group sync is active, use public Drive URL so group members can view it;
          // locally it is ALSO cached in IndexedDB!
          if (this.hasCloudAuth()) finalRef = dr.publicUrl;
        }
      } catch (e) {
        console.warn('Drive photo upload failed, kept in local app storage:', e);
      }
    }
    return { ref: finalRef, localId, driveId, origSize: comp.origSize, newSize: comp.newSize };
  }

  /* ===== POSTS ===== */
  async addPost({ date, files, title, note, weight, height }, onProgress) {
    const d = date === yestVN() ? yestVN() : todayVN();
    const me = this.data.me;
    if (d === yestVN() && this.data.posts.some((p) => p.user_id === me && p.date === d)) {
      throw new Error('Hôm qua bạn đã có bài đăng, không cần đăng bù');
    }
    const imgs = [];
    let totalSaved = 0;
    for (let i = 0; i < files.length; i++) {
      onProgress?.(`Đang nén & lưu ảnh ${i + 1}/${files.length}...`);
      const res = await this.storeCompressedImage(files[i], 1080, 0.72);
      imgs.push(res.ref);
      totalSaved += Math.max(0, res.origSize - res.newSize);
    }

    if (this.hasCloudAuth() && imgs.every((u) => u.startsWith('https://'))) {
      onProgress?.('Đang đồng bộ bài đăng...');
      await this.api('posts', {
        method: 'POST',
        body: { date: d, imgs, weight: weight || null, height: height || null, title, note, min_ver: 1 },
      });
      await this.pullFromCloud();
    } else {
      const post = {
        id: this.uid(),
        user_id: me,
        date: d,
        img: imgs[0],
        imgs: JSON.stringify(imgs),
        weight: weight > 0 ? +weight : null,
        height: height > 0 ? +height : null,
        created: Date.now(),
        title: String(title || '').slice(0, 80),
        note: String(note || '').slice(0, 500),
        min_ver: 1,
      };
      this.data.posts.push(post);
      await this.saveLocal();
    }
    await hydrateMediaCache();
    this.scheduleDriveSync();
    return { totalSaved };
  }

  async editPost(id, { keepImgs, newFiles, title, note, weight, height }, onProgress) {
    const p = this.data.posts.find((x) => x.id === id && x.user_id === this.data.me);
    if (!p) throw new Error('Không tìm thấy bài');
    const oldImgs = parseImgs(p);
    const finalImgs = [...keepImgs];
    for (let i = 0; i < newFiles.length; i++) {
      onProgress?.(`Đang nén ảnh mới ${i + 1}/${newFiles.length}...`);
      const res = await this.storeCompressedImage(newFiles[i], 1080, 0.72);
      finalImgs.push(res.ref);
    }
    if (!finalImgs.length) throw new Error('Bài cần ít nhất 1 ảnh');

    const removed = oldImgs.filter((u) => !finalImgs.includes(u));
    if (this.hasCloudAuth() && finalImgs.every((u) => u.startsWith('https://'))) {
      const r = await this.api('posts/' + id, {
        method: 'PUT',
        body: { imgs: finalImgs, title, note, weight: weight || null, height: height || null },
      });
      for (const did of r.deleted_drive_ids || []) await deletePhotoFromDrive(did);
      await this.pullFromCloud();
    } else {
      p.img = finalImgs[0];
      p.imgs = JSON.stringify(finalImgs);
      p.title = String(title || '').slice(0, 80);
      p.note = String(note || '').slice(0, 500);
      p.weight = weight > 0 ? +weight : null;
      p.height = height > 0 ? +height : null;
      await this.saveLocal();
    }

    for (const u of removed) await this.cleanupMediaRef(u);
    await hydrateMediaCache();
    this.scheduleDriveSync();
  }

  async deletePost(id) {
    const p = this.data.posts.find((x) => x.id === id && x.user_id === this.data.me);
    if (!p) return;
    const refs = parseImgs(p);
    if (this.hasCloudAuth()) {
      const r = await this.api('posts/' + id, { method: 'DELETE' });
      for (const did of r.deleted_drive_ids || []) await deletePhotoFromDrive(did);
      await this.pullFromCloud();
    } else {
      this.data.posts = this.data.posts.filter((x) => x.id !== id);
      this.data.likes = this.data.likes.filter((x) => x.post_id !== id);
      this.data.comments = this.data.comments.filter((x) => x.post_id !== id);
      await this.saveLocal();
    }
    for (const u of refs) await this.cleanupMediaRef(u);
    this.scheduleDriveSync();
  }

  async cleanupMediaRef(ref) {
    if (!ref) return;
    if (ref.startsWith('local://')) {
      const driveId = await deleteLocalMedia(ref.slice(8));
      if (driveId) await deletePhotoFromDrive(driveId);
    } else {
      const m = ref.match(/lh3\.googleusercontent\.com\/d\/([A-Za-z0-9_-]+)/);
      if (m) await deletePhotoFromDrive(m[1]);
    }
  }

  /* ===== WALKS (GPS TRACKING) ===== */
  async addWalk(walkPayload) {
    const date = new Date((walkPayload.started || Date.now()) + 7 * 36e5).toISOString().slice(0, 10);
    const full = {
      ...walkPayload,
      date,
      route: typeof walkPayload.route === 'string' ? walkPayload.route : JSON.stringify(walkPayload.route || []),
    };
    if (this.hasCloudAuth()) {
      const r = await this.api('walks', { method: 'POST', body: full });
      await this.pullFromCloud();
      this.scheduleDriveSync();
      return this.data.walks.find((w) => w.id === r.id) || this.data.walks[0];
    }
    const item = {
      id: this.uid(),
      user_id: this.data.me,
      ...full,
      created: Date.now(),
      min_ver: 2,
    };
    this.data.walks.unshift(item);
    await this.saveLocal();
    this.scheduleDriveSync();
    return item;
  }

  async deleteWalk(id) {
    if (this.hasCloudAuth()) {
      await this.api('walks/' + id, { method: 'DELETE' });
      await this.pullFromCloud();
    } else {
      this.data.walks = this.data.walks.filter((w) => w.id !== id);
      this.data.walk_likes = this.data.walk_likes.filter((l) => l.walk_id !== id);
      this.data.walk_comments = this.data.walk_comments.filter((c) => c.walk_id !== id);
      await this.saveLocal();
    }
    this.scheduleDriveSync();
  }

  async toggleWalkLike(walkId) {
    if (this.hasCloudAuth()) {
      await this.api('walk-like', { method: 'POST', body: { walk_id: walkId } });
      await this.pullFromCloud();
      return;
    }
    const idx = this.data.walk_likes.findIndex((l) => l.walk_id === walkId && l.user_id === this.data.me);
    if (idx >= 0) this.data.walk_likes.splice(idx, 1);
    else this.data.walk_likes.push({ walk_id: walkId, user_id: this.data.me });
    await this.saveLocal();
  }

  async addWalkComment(walkId, text) {
    const t = String(text || '').trim().slice(0, 300);
    if (!t) return;
    if (this.hasCloudAuth()) {
      await this.api('walk-comments', { method: 'POST', body: { walk_id: walkId, text: t } });
      await this.pullFromCloud();
      return;
    }
    this.data.walk_comments.push({ id: this.uid(), walk_id: walkId, user_id: this.data.me, text: t, created: Date.now() });
    await this.saveLocal();
  }

  async deleteWalkComment(id) {
    if (this.hasCloudAuth()) {
      await this.api('walk-comments/' + id, { method: 'DELETE' });
      await this.pullFromCloud();
      return;
    }
    this.data.walk_comments = this.data.walk_comments.filter((c) => c.id !== id);
    await this.saveLocal();
  }

  /* ===== BODY LOGS ===== */
  async saveBody({ weight, height, gender }) {
    if (!(weight > 0) || !(height > 0)) throw new Error('Hãy nhập cân nặng và chiều cao hợp lệ');
    if (this.hasCloudAuth()) {
      await this.api('body', { method: 'POST', body: { weight: +weight, height: +height, gender } });
      await this.pullFromCloud();
    } else {
      const td = todayVN();
      const idx = this.data.logs.findIndex((l) => l.user_id === this.data.me && l.date === td);
      if (idx >= 0) {
        this.data.logs[idx].weight = +weight;
        this.data.logs[idx].height = +height;
      } else {
        this.data.logs.push({ user_id: this.data.me, date: td, weight: +weight, height: +height });
      }
      const meU = this.data.users.find((u) => u.id === this.data.me);
      if (meU && gender) meU.gender = gender;
      await this.saveLocal();
    }
    this.scheduleDriveSync();
  }

  /* ===== PROFILE ===== */
  async updateProfile({ name, avatarBlob, removeAvatar, gender }) {
    const meU = this.data.users.find((u) => u.id === this.data.me);
    if (!meU) return;
    let newAvatar = meU.avatar || '';
    const oldAvatar = newAvatar;

    if (removeAvatar) {
      newAvatar = '';
    } else if (avatarBlob) {
      const res = await this.storeCompressedImage(avatarBlob, 512, 0.8);
      newAvatar = res.ref;
    }

    const finalName = name !== undefined ? String(name || '').trim().slice(0, 30) || 'Bạn' : meU.name;
    const finalGender = gender !== undefined ? gender : meU.gender || '';

    if (this.hasCloudAuth() && (!newAvatar || newAvatar.startsWith('https://'))) {
      const r = await this.api('me', { method: 'PUT', body: { name: finalName, avatar: newAvatar, gender: finalGender } });
      if (r.deleted_drive_id) await deletePhotoFromDrive(r.deleted_drive_id);
      await this.pullFromCloud();
    } else {
      meU.name = finalName;
      meU.avatar = newAvatar;
      meU.gender = finalGender;
      await this.saveLocal();
    }
    if (oldAvatar && oldAvatar !== newAvatar) await this.cleanupMediaRef(oldAvatar);
    await hydrateMediaCache();
    this.scheduleDriveSync();
  }

  /* ===== POST SOCIAL ===== */
  async toggleLike(postId) {
    if (this.hasCloudAuth()) {
      await this.api('like', { method: 'POST', body: { post_id: postId } });
      await this.pullFromCloud();
      return;
    }
    const idx = this.data.likes.findIndex((l) => l.post_id === postId && l.user_id === this.data.me);
    if (idx >= 0) this.data.likes.splice(idx, 1);
    else this.data.likes.push({ post_id: postId, user_id: this.data.me });
    await this.saveLocal();
  }

  async addComment(postId, text) {
    const t = String(text || '').trim().slice(0, 300);
    if (!t) return;
    if (this.hasCloudAuth()) {
      await this.api('comments', { method: 'POST', body: { post_id: postId, text: t } });
      await this.pullFromCloud();
      return;
    }
    this.data.comments.push({ id: this.uid(), post_id: postId, user_id: this.data.me, text: t, created: Date.now() });
    await this.saveLocal();
  }

  async deleteComment(id) {
    if (this.hasCloudAuth()) {
      await this.api('comments/' + id, { method: 'DELETE' });
      await this.pullFromCloud();
      return;
    }
    this.data.comments = this.data.comments.filter((c) => c.id !== id);
    await this.saveLocal();
  }

  /* ===== GROUPS ===== */
  async createGroup(name) {
    const cleanName = String(name || '').trim().slice(0, 40) || 'Nhóm ShareFit';
    if (this.hasCloudAuth()) {
      const g = await this.api('groups', { method: 'POST', body: { name: cleanName } });
      this.data.activeGroupId = g.id;
      await this.pullFromCloud();
      return g;
    }
    const g = {
      id: this.uid(),
      code: genCode(),
      name: cleanName,
      owner_id: this.data.me,
      created: Date.now(),
      member_count: 1,
      localOnly: true,
    };
    this.data.groups.unshift(g);
    this.data.activeGroupId = g.id;
    await this.saveLocal();
    return g;
  }

  async joinGroup(code) {
    const clean = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length < 4) throw new Error('Mã nhóm cần ít nhất 4 ký tự');
    if (!this.hasCloudAuth()) {
      throw new Error('Để tham gia nhóm trực tuyến cùng bạn bè bằng mã, hãy đăng nhập & kết nối Máy chủ đồng bộ trong Hồ sơ → Nhóm & Đồng bộ.');
    }
    const g = await this.api('groups/join', { method: 'POST', body: { code: clean } });
    this.data.activeGroupId = g.id;
    await this.pullFromCloud();
    return g;
  }

  async switchGroup(groupId) {
    this.data.activeGroupId = groupId || null;
    await this.saveLocal();
    if (this.hasCloudAuth()) await this.pullFromCloud();
  }

  async leaveGroup(groupId) {
    if (this.hasCloudAuth()) {
      await this.api(`groups/${groupId}/leave`, { method: 'POST' });
      if (this.data.activeGroupId === groupId) this.data.activeGroupId = null;
      await this.pullFromCloud();
      return;
    }
    this.data.groups = this.data.groups.filter((g) => g.id !== groupId);
    if (this.data.activeGroupId === groupId) this.data.activeGroupId = null;
    await this.saveLocal();
  }

  /* ===== RESTORE MERGE FROM GOOGLE DRIVE ===== */
  async mergeRestoredDriveData(data) {
    const me = this.data.me;
    let addedPosts = 0,
      addedWalks = 0,
      addedLogs = 0;

    for (const p of data.posts || []) {
      const exists = this.data.posts.some((x) => x.user_id === me && x.date === p.date && x.created === p.created);
      if (!exists) {
        this.data.posts.push({ ...p, id: this.uid(), user_id: me });
        addedPosts++;
      }
    }
    for (const w of data.walks || []) {
      const exists = this.data.walks.some((x) => x.user_id === me && x.started === w.started);
      if (!exists) {
        this.data.walks.push({ ...w, id: this.uid(), user_id: me });
        addedWalks++;
      }
    }
    for (const l of data.logs || []) {
      const exists = this.data.logs.some((x) => x.user_id === me && x.date === l.date);
      if (!exists) {
        this.data.logs.push({ ...l, user_id: me });
        addedLogs++;
      }
    }
    this.data.posts.sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);
    this.data.walks.sort((a, b) => b.started - a.started);
    this.data.logs.sort((a, b) => a.date.localeCompare(b.date));
    await hydrateMediaCache();
    await this.saveLocal();
    return { addedPosts, addedWalks, addedLogs };
  }
}

export function parseImgs(p) {
  try {
    const a = JSON.parse(p.imgs);
    if (Array.isArray(a) && a.length) return a;
  } catch (e) {}
  return p?.img ? [p.img] : [];
}

export const store = new Store();
