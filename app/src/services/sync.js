// Mandatory Google Auth + Direct Google Drive Storage + Real-Time Group Sync Engine (v2.5)
import { APP_CONFIG, getSyncUrl } from '../config.js';
import { compressImageToWebP } from '../storage/compress.js';
import {
  hasValidDriveToken,
  uploadPhotoToDrive,
  deletePhotoFromDrive,
  syncDataFileToDrive,
  readDataFileFromDrive,
  clearDriveAuth,
} from './drive.js';

export const todayVN = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10);
export const yestVN = () => new Date(Date.now() + 7 * 36e5 - 864e5).toISOString().slice(0, 10);

const TOKEN_KEY = 'sf_auth_token';
const GROUP_KEY = 'sf_active_group_id';

function emptyData() {
  return {
    me: null,
    activeGroupId: localStorage.getItem(GROUP_KEY) ? +localStorage.getItem(GROUP_KEY) : null,
    groups: [],
    users: [],
    posts: [],
    walks: [],
    logs: [],
    likes: [],
    comments: [],
    walk_likes: [],
    walk_comments: [],
    goals: { weekly_days: 5, weekly_km: 15, daily_steps: 8000, daily_water: 2000, target_weight: null, age: 24, activity_lvl: 1.55 },
    water_logs: [],
    reactions: [],
    challenges: [],
    routines: [],
    measurements: [],
    checkins: [],
    hidden_new_items: 0,
    today: todayVN(),
    now: Date.now(),
  };
}

class CloudStore {
  constructor() {
    this.token = localStorage.getItem(TOKEN_KEY) || '';
    this.data = emptyData();
  }

  isLoggedIn() {
    return !!this.token;
  }

  async setSession(token) {
    this.token = token;
    localStorage.setItem(TOKEN_KEY, token);
    await this.pull();
  }

  logout() {
    this.token = '';
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(GROUP_KEY);
    clearDriveAuth();
    this.data = emptyData();
  }

  async api(path, opts = {}) {
    const base = getSyncUrl();
    if (!base) throw new Error('Chưa có địa chỉ máy chủ ShareFit Sync.');
    if (!this.token) throw new Error('AUTH_REQUIRED');
    const res = await fetch(`${base}/api/${path}`, {
      method: opts.method || 'GET',
      headers: {
        Authorization: 'Bearer ' + this.token,
        'Content-Type': 'application/json',
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (res.status === 401) {
      this.logout();
      throw new Error('Phiên đăng nhập Google đã hết hạn. Vui lòng đăng nhập lại.');
    }
    const j = await res.json();
    if (!res.ok) throw new Error(j.error || 'Lỗi máy chủ');
    return j;
  }

  async pull() {
    if (!this.token) return this.data;
    const gParam = this.data.activeGroupId ? String(this.data.activeGroupId) : 'personal';
    const remote = await this.api(`all?group_id=${encodeURIComponent(gParam)}&client_ver=${APP_CONFIG.APP_SCHEMA_VER}`);
    this.data = {
      ...emptyData(),
      me: remote.me,
      activeGroupId: remote.active_group || null,
      today: remote.today || todayVN(),
      now: remote.now || Date.now(),
      groups: remote.groups || [],
      users: remote.users || [],
      posts: remote.posts || [],
      logs: remote.logs || [],
      likes: remote.likes || [],
      comments: remote.comments || [],
      walks: remote.walks || [],
      walk_likes: remote.walk_likes || [],
      walk_comments: remote.walk_comments || [],
      goals: remote.goals || emptyData().goals,
      water_logs: remote.water_logs || [],
      reactions: remote.reactions || [],
      challenges: remote.challenges || [],
      routines: remote.routines || [],
      measurements: remote.measurements || [],
      checkins: remote.checkins || [],
      hidden_new_items: remote.hidden_new_items || 0,
    };
    return this.data;
  }

  syncSnapshotToDrive() {
    if (!hasValidDriveToken() || !this.data.me) return;
    const me = this.data.me;
    syncDataFileToDrive({
      user: this.data.users.find((u) => u.id === me) || null,
      posts: this.data.posts.filter((p) => p.user_id === me),
      walks: this.data.walks.filter((w) => w.user_id === me),
      logs: this.data.logs.filter((l) => l.user_id === me),
      goals: this.data.goals,
    });
  }

  async saveGoals(goalsPayload) {
    await this.api('goals', { method: 'PUT', body: goalsPayload });
    await this.pull();
    this.syncSnapshotToDrive();
  }

  async setWater(ml) {
    const clean = Math.max(0, Math.min(10000, Math.round(ml)));
    // Optimistic update for snappy UI
    const td = this.data.today || todayVN();
    const row = this.data.water_logs.find((w) => w.date === td);
    if (row) row.ml = clean;
    else this.data.water_logs.unshift({ date: td, ml: clean });
    await this.api('water', { method: 'POST', body: { date: td, ml: clean } });
  }

  async toggleReaction(targetType, targetId, emoji) {
    await this.api('react', { method: 'POST', body: { target_type: targetType, target_id: targetId, emoji } });
    await this.pull();
  }

  async createChallenge(payload) {
    await this.api('challenges', { method: 'POST', body: payload });
    await this.pull();
  }

  async deleteChallenge(id) {
    await this.api('challenges/' + id, { method: 'DELETE' });
    await this.pull();
  }

  async saveRoutine(name, exercises) {
    await this.api('routines', { method: 'POST', body: { name, exercises } });
    await this.pull();
  }

  async deleteRoutine(id) {
    await this.api('routines/' + id, { method: 'DELETE' });
    await this.pull();
  }

  async addMeasurement(payload) {
    await this.api('measurements', { method: 'POST', body: payload });
    await this.pull();
  }

  async deleteMeasurement(id) {
    await this.api('measurements/' + id, { method: 'DELETE' });
    await this.pull();
  }

  async saveCheckin(payload) {
    await this.api('checkin', { method: 'POST', body: payload });
    await this.pull();
  }

  async addPost({ date, files, title, note, weight, height, workout_json }, onProgress) {
    if (!hasValidDriveToken()) throw new Error('DRIVE_TOKEN_EXPIRED');
    const d = date === yestVN() ? yestVN() : todayVN();
    const imgs = [];
    let totalSaved = 0;
    for (let i = 0; i < files.length; i++) {
      onProgress?.(`Đang nén & tải ảnh ${i + 1}/${files.length} lên Google Drive...`);
      const comp = await compressImageToWebP(files[i], 1080, 0.74);
      totalSaved += Math.max(0, comp.origSize - comp.newSize);
      const up = await uploadPhotoToDrive(comp.blob, 'post');
      imgs.push(up.publicUrl);
    }
    onProgress?.('Đang lưu bài đăng...');
    await this.api('posts', {
      method: 'POST',
      body: { date: d, imgs, weight: weight || null, height: height || null, title, note, workout_json: workout_json || null, min_ver: 1 },
    });
    await this.pull();
    this.syncSnapshotToDrive();
    return { totalSaved };
  }

  async editPost(id, { keepImgs, newFiles, title, note, weight, height }, onProgress) {
    if (newFiles.length && !hasValidDriveToken()) throw new Error('DRIVE_TOKEN_EXPIRED');
    const imgs = [...keepImgs];
    for (let i = 0; i < newFiles.length; i++) {
      onProgress?.(`Đang tải ảnh mới ${i + 1}/${newFiles.length} lên Drive...`);
      const comp = await compressImageToWebP(newFiles[i], 1080, 0.74);
      const up = await uploadPhotoToDrive(comp.blob, 'post');
      imgs.push(up.publicUrl);
    }
    if (!imgs.length) throw new Error('Bài cần ít nhất 1 ảnh');
    onProgress?.('Đang lưu thay đổi...');
    const res = await this.api('posts/' + id, {
      method: 'PUT',
      body: { imgs, title, note, weight: weight || null, height: height || null },
    });
    for (const did of res.deleted_drive_ids || []) await deletePhotoFromDrive(did);
    await this.pull();
    this.syncSnapshotToDrive();
  }

  async deletePost(id) {
    const res = await this.api('posts/' + id, { method: 'DELETE' });
    for (const did of res.deleted_drive_ids || []) await deletePhotoFromDrive(did);
    await this.pull();
    this.syncSnapshotToDrive();
  }

  async addWalk(walkPayload) {
    const date = new Date((walkPayload.started || Date.now()) + 7 * 36e5).toISOString().slice(0, 10);
    const full = {
      ...walkPayload,
      date,
      route: typeof walkPayload.route === 'string' ? walkPayload.route : JSON.stringify(walkPayload.route || []),
      splits: walkPayload.splits ? JSON.stringify(walkPayload.splits) : null,
      elev_profile: walkPayload.elev_profile ? JSON.stringify(walkPayload.elev_profile) : null,
    };
    const r = await this.api('walks', { method: 'POST', body: full });
    await this.pull();
    this.syncSnapshotToDrive();
    return this.data.walks.find((w) => w.id === r.id) || this.data.walks[0];
  }

  async deleteWalk(id) {
    await this.api('walks/' + id, { method: 'DELETE' });
    await this.pull();
    this.syncSnapshotToDrive();
  }

  async toggleWalkLike(walkId) {
    await this.api('walk-like', { method: 'POST', body: { walk_id: walkId } });
    await this.pull();
  }

  async addWalkComment(walkId, text) {
    await this.api('walk-comments', { method: 'POST', body: { walk_id: walkId, text } });
    await this.pull();
  }

  async deleteWalkComment(id) {
    await this.api('walk-comments/' + id, { method: 'DELETE' });
    await this.pull();
  }

  async saveBody({ weight, height, gender }) {
    await this.api('body', { method: 'POST', body: { weight: +weight, height: +height, gender } });
    await this.pull();
    this.syncSnapshotToDrive();
  }

  async updateProfile({ name, avatarBlob, removeAvatar, gender }) {
    const meU = this.data.users.find((u) => u.id === this.data.me) || {};
    let newAvatar = meU.avatar || '';
    if (removeAvatar) {
      newAvatar = '';
    } else if (avatarBlob) {
      if (!hasValidDriveToken()) throw new Error('DRIVE_TOKEN_EXPIRED');
      const comp = await compressImageToWebP(avatarBlob, 512, 0.8);
      const up = await uploadPhotoToDrive(comp.blob, 'avatar');
      newAvatar = up.publicUrl;
    }
    const res = await this.api('me', {
      method: 'PUT',
      body: {
        name: name !== undefined ? name : meU.name,
        avatar: newAvatar,
        gender: gender !== undefined ? gender : meU.gender || '',
      },
    });
    if (res.deleted_drive_id) await deletePhotoFromDrive(res.deleted_drive_id);
    await this.pull();
    this.syncSnapshotToDrive();
  }

  async deleteAccount() {
    const res = await this.api('me', { method: 'DELETE' });
    for (const did of res.deleted_drive_ids || []) await deletePhotoFromDrive(did);
    this.logout();
  }

  async toggleLike(postId) {
    await this.api('like', { method: 'POST', body: { post_id: postId } });
    await this.pull();
  }

  async addComment(postId, text) {
    await this.api('comments', { method: 'POST', body: { post_id: postId, text } });
    await this.pull();
  }

  async deleteComment(id) {
    await this.api('comments/' + id, { method: 'DELETE' });
    await this.pull();
  }

  async createGroup(name) {
    const g = await this.api('groups', { method: 'POST', body: { name } });
    this.data.activeGroupId = g.id;
    localStorage.setItem(GROUP_KEY, String(g.id));
    await this.pull();
    return g;
  }

  async joinGroup(code) {
    const g = await this.api('groups/join', { method: 'POST', body: { code } });
    this.data.activeGroupId = g.id;
    localStorage.setItem(GROUP_KEY, String(g.id));
    await this.pull();
    return g;
  }

  async switchGroup(groupId) {
    this.data.activeGroupId = groupId || null;
    if (groupId) localStorage.setItem(GROUP_KEY, String(groupId));
    else localStorage.removeItem(GROUP_KEY);
    await this.pull();
  }

  async leaveGroup(groupId) {
    await this.api(`groups/${groupId}/leave`, { method: 'POST' });
    if (this.data.activeGroupId === groupId) {
      this.data.activeGroupId = null;
      localStorage.removeItem(GROUP_KEY);
    }
    await this.pull();
  }

  async restoreFromDriveSnapshot() {
    const snap = await readDataFileFromDrive();
    const r = await this.api('import', {
      method: 'POST',
      body: { posts: snap.posts || [], logs: snap.logs || [], walks: snap.walks || [] },
    });
    await this.pull();
    return r;
  }
}

export function parseImgs(p) {
  try {
    const a = JSON.parse(p.imgs);
    if (Array.isArray(a) && a.length) return a;
  } catch (e) {}
  return p?.img ? [p.img] : [];
}

export const store = new CloudStore();
