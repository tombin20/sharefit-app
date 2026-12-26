// Automatic Google Drive Sync Service (drive.file scope)
// Creates a dedicated "ShareFit Data" folder in the user's Google Drive,
// automatically uploads compressed WebP photos & JSON data on add, and deletes them on remove.

import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { getSyncUrl } from '../config.js';
import { getLocalMedia, saveLocalMedia, updateLocalMediaDriveId } from '../storage/db.js';

const DRV_API = 'https://www.googleapis.com';
const FOLDER_NAME = 'ShareFit Data';
const DATA_FILE = 'sharefit-data.json';

let driveToken = localStorage.getItem('sf_drive_token') || '';
let driveExp = +(localStorage.getItem('sf_drive_exp') || 0);
let cachedFolderId = localStorage.getItem('sf_drive_folder') || '';
let cachedDataFileId = localStorage.getItem('sf_drive_datafile') || '';

export function setDriveAuth(token, expMs) {
  driveToken = token || '';
  driveExp = expMs || Date.now() + 3500 * 1000;
  if (driveToken) {
    localStorage.setItem('sf_drive_token', driveToken);
    localStorage.setItem('sf_drive_exp', String(driveExp));
    localStorage.setItem('sf_drive_enabled', '1');
  } else {
    localStorage.removeItem('sf_drive_token');
    localStorage.removeItem('sf_drive_exp');
    localStorage.removeItem('sf_drive_enabled');
  }
}

export function isDriveConnected() {
  return localStorage.getItem('sf_drive_enabled') === '1';
}

export function hasValidDriveToken() {
  return !!driveToken && Date.now() < driveExp - 60000;
}

export function clearDriveAuth() {
  driveToken = '';
  driveExp = 0;
  cachedFolderId = '';
  cachedDataFileId = '';
  localStorage.removeItem('sf_drive_token');
  localStorage.removeItem('sf_drive_exp');
  localStorage.removeItem('sf_drive_enabled');
  localStorage.removeItem('sf_drive_folder');
  localStorage.removeItem('sf_drive_datafile');
}

export async function requestDriveReconnect() {
  const syncUrl = getSyncUrl();
  if (Capacitor.isNativePlatform() && syncUrl) {
    await Browser.open({ url: `${syncUrl}/auth/mobile?mode=drive`, presentationStyle: 'popover' });
    return true;
  }
  const gid = localStorage.getItem('sf_google_cid') || '';
  if (!gid || !window.google?.accounts?.oauth2) {
    throw new Error('Hãy cấu hình máy chủ đồng bộ hoặc Google Client ID trong Cài đặt để kết nối Google Drive.');
  }
  return new Promise((resolve, reject) => {
    window.google.accounts.oauth2
      .initTokenClient({
        client_id: gid,
        scope: 'https://www.googleapis.com/auth/drive.file',
        callback: (r) => {
          if (r.error) return reject(new Error(r.error_description || r.error));
          setDriveAuth(r.access_token, Date.now() + (+r.expires_in || 3500) * 1000);
          resolve(true);
        },
        error_callback: () => reject(new Error('Không mở được cửa sổ cấp quyền Google Drive')),
      })
      .requestAccessToken();
  });
}

async function gd(path, opts = {}) {
  if (!hasValidDriveToken()) throw new Error('DRIVE_TOKEN_EXPIRED');
  const res = await fetch(DRV_API + path, {
    ...opts,
    headers: { Authorization: 'Bearer ' + driveToken, ...(opts.headers || {}) },
  });
  if (res.status === 401) {
    driveToken = '';
    driveExp = 0;
    localStorage.removeItem('sf_drive_token');
    throw new Error('DRIVE_TOKEN_EXPIRED');
  }
  if (!res.ok) {
    let msg = '';
    try {
      msg = (await res.json()).error?.message || '';
    } catch (e) {}
    throw new Error('Drive ' + res.status + (msg ? ': ' + msg : ''));
  }
  return res;
}

const gq = (q) => encodeURIComponent(q);

async function ensureFolder(create = true) {
  if (cachedFolderId) {
    try {
      const check = await gd(`/drive/v3/files/${cachedFolderId}?fields=id,trashed`);
      const j = await check.json();
      if (j.id && !j.trashed) return j.id;
    } catch (e) {
      cachedFolderId = '';
    }
  }
  const q = `name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const j = await (await gd(`/drive/v3/files?fields=files(id)&pageSize=1&q=${gq(q)}`)).json();
  if (j.files && j.files[0]) {
    cachedFolderId = j.files[0].id;
    localStorage.setItem('sf_drive_folder', cachedFolderId);
    return cachedFolderId;
  }
  if (!create) return null;
  const created = await (
    await gd('/drive/v3/files?fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
    })
  ).json();
  cachedFolderId = created.id;
  localStorage.setItem('sf_drive_folder', cachedFolderId);
  return cachedFolderId;
}

async function uploadMultipart(folderId, name, blob, mime, existingId = null) {
  const meta = existingId ? { name } : { name, parents: [folderId] };
  const bd = 'sf2_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const body = new Blob([
    `--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${bd}\r\nContent-Type: ${mime}\r\n\r\n`,
    blob,
    `\r\n--${bd}--`,
  ]);
  const res = await gd(`/upload/drive/v3/files${existingId ? '/' + existingId : ''}?uploadType=multipart&fields=id`, {
    method: existingId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'multipart/related; boundary=' + bd },
    body,
  });
  return (await res.json()).id;
}

async function makePublicReadable(fileId) {
  try {
    await gd(`/drive/v3/files/${fileId}/permissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'reader', type: 'anyone' }),
    });
  } catch (e) {}
}

export async function uploadPhotoToDrive(localMediaId, blob, filename) {
  if (!isDriveConnected() || !hasValidDriveToken()) return null;
  const fid = await ensureFolder(true);
  const mime = blob.type || 'image/webp';
  const ext = mime.includes('webp') ? 'webp' : 'jpg';
  const safeName = filename || `sf_${localMediaId}.${ext}`;
  const driveId = await uploadMultipart(fid, safeName, blob, mime, null);
  await makePublicReadable(driveId);
  await updateLocalMediaDriveId(localMediaId, driveId);
  return {
    driveId,
    publicUrl: `https://lh3.googleusercontent.com/d/${driveId}=w1080`,
  };
}

export async function deletePhotoFromDrive(driveId) {
  if (!driveId || !isDriveConnected() || !hasValidDriveToken()) return false;
  try {
    await gd(`/drive/v3/files/${driveId}`, { method: 'DELETE' });
    return true;
  } catch (e) {
    return false;
  }
}

export async function syncDataFileToDrive(snapshotObj) {
  if (!isDriveConnected() || !hasValidDriveToken()) return false;
  try {
    const fid = await ensureFolder(true);
    if (!cachedDataFileId) {
      const q = `'${fid}' in parents and name='${DATA_FILE}' and trashed=false`;
      const j = await (await gd(`/drive/v3/files?fields=files(id)&pageSize=1&q=${gq(q)}`)).json();
      if (j.files && j.files[0]) {
        cachedDataFileId = j.files[0].id;
        localStorage.setItem('sf_drive_datafile', cachedDataFileId);
      }
    }
    const payload = {
      app: 'sharefit-v2',
      version: 2,
      updated: Date.now(),
      ...snapshotObj,
    };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const id = await uploadMultipart(fid, DATA_FILE, blob, 'application/json', cachedDataFileId || null);
    cachedDataFileId = id;
    localStorage.setItem('sf_drive_datafile', id);
    localStorage.setItem('sf_drive_last_sync', String(Date.now()));
    return true;
  } catch (e) {
    console.warn('Drive auto-sync skipped:', e.message || e);
    return false;
  }
}

export async function fullBackupToDrive(state, onStatus) {
  if (!hasValidDriveToken()) throw new Error('Phiên Google Drive đã hết hạn. Hãy bấm "Kết nối lại Drive".');
  onStatus?.('Đang kết nối thư mục ShareFit Data...');
  const fid = await ensureFolder(true);

  // Upload any local photos that don't have a driveId yet
  const me = state.me;
  const myPosts = (state.posts || []).filter((p) => p.user_id === me);
  const localIds = new Set();
  for (const p of myPosts) {
    const arr = Array.isArray(p.imgs) ? p.imgs : p.img ? [p.img] : [];
    for (const u of arr) {
      if (typeof u === 'string' && u.startsWith('local://')) localIds.add(u.slice(8));
    }
  }
  const uMe = (state.users || []).find((u) => u.id === me);
  if (uMe?.avatar?.startsWith('local://')) localIds.add(uMe.avatar.slice(8));

  let uploaded = 0;
  const idMap = {};
  const list = [...localIds];
  for (let i = 0; i < list.length; i++) {
    const lid = list[i];
    const rec = await getLocalMedia(lid);
    if (!rec) continue;
    if (rec.driveId) {
      idMap[lid] = rec.driveId;
      continue;
    }
    onStatus?.(`Đang đồng bộ ảnh ${i + 1}/${list.length} lên Drive...`);
    const res = await uploadPhotoToDrive(lid, rec.blob, `sf_${lid}.webp`);
    if (res?.driveId) {
      idMap[lid] = res.driveId;
      uploaded++;
    }
  }

  onStatus?.('Đang lưu dữ liệu bài đăng, đi bộ & cân nặng...');
  const snapshot = {
    user: uMe || null,
    posts: myPosts,
    walks: (state.walks || []).filter((w) => w.user_id === me),
    logs: (state.logs || []).filter((l) => l.user_id === me),
    mediaDriveMap: idMap,
  };
  await syncDataFileToDrive(snapshot);
  onStatus?.(`Hoàn tất! Đã đồng bộ ${myPosts.length} bài, ${snapshot.walks.length} buổi đi bộ, ${uploaded} ảnh mới.`);
  return { posts: myPosts.length, walks: snapshot.walks.length, uploaded };
}

export async function restoreFromDrive(onStatus) {
  if (!hasValidDriveToken()) throw new Error('Phiên Google Drive đã hết hạn. Hãy kết nối Google Drive trước.');
  onStatus?.('Đang tìm dữ liệu ShareFit trên Drive...');
  const fid = await ensureFolder(false);
  if (!fid) throw new Error(`Không tìm thấy thư mục "${FOLDER_NAME}" trên Google Drive này.`);

  const q = `'${fid}' in parents and name='${DATA_FILE}' and trashed=false`;
  const j = await (await gd(`/drive/v3/files?fields=files(id)&pageSize=1&q=${gq(q)}`)).json();
  if (!j.files || !j.files[0]) throw new Error('Không tìm thấy tệp dữ liệu ShareFit trên Drive.');

  const data = await (await gd(`/drive/v3/files/${j.files[0].id}?alt=media`)).json();
  if (data.app !== 'sharefit-v2') throw new Error('Tệp sao lưu không hợp lệ.');

  const idMap = data.mediaDriveMap || {};
  const entries = Object.entries(idMap);
  for (let i = 0; i < entries.length; i++) {
    const [lid, did] = entries[i];
    const exists = await getLocalMedia(lid);
    if (exists) continue;
    onStatus?.(`Đang tải ảnh ${i + 1}/${entries.length} về máy...`);
    try {
      const blob = await (await gd(`/drive/v3/files/${did}?alt=media`)).blob();
      await saveLocalMedia(lid, blob, blob, did);
    } catch (e) {}
  }
  onStatus?.('Khôi phục dữ liệu thành công!');
  return data;
}
