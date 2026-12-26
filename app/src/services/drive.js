// Direct Google Drive Storage Service (drive.file scope)
// All user photos & data snapshots live directly in "ShareFit Data" on Google Drive — zero local app bloat!

import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { getSyncUrl } from '../config.js';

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
  } else {
    localStorage.removeItem('sf_drive_token');
    localStorage.removeItem('sf_drive_exp');
  }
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
  localStorage.removeItem('sf_drive_folder');
  localStorage.removeItem('sf_drive_datafile');
  localStorage.removeItem('sf_drive_last_sync');
}

export async function openDriveRefreshFlow() {
  const syncUrl = getSyncUrl();
  if (!syncUrl) throw new Error('Chưa cấu hình máy chủ xác thực Google.');
  const url = `${syncUrl}/auth/mobile?mode=drive`;
  if (Capacitor.isNativePlatform()) {
    await Browser.open({ url, presentationStyle: 'popover' });
  } else {
    window.open(url, '_blank');
  }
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
    throw new Error('Google Drive ' + res.status + (msg ? ': ' + msg : ''));
  }
  return res;
}

const gq = (q) => encodeURIComponent(q);

async function ensureFolder(create = true) {
  if (cachedFolderId) {
    try {
      const j = await (await gd(`/drive/v3/files/${cachedFolderId}?fields=id,trashed`)).json();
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
  const bd = 'sf_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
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

export async function uploadPhotoToDrive(blob, prefix = 'post') {
  const fid = await ensureFolder(true);
  const mime = blob.type || 'image/webp';
  const ext = mime.includes('webp') ? 'webp' : 'jpg';
  const name = `sf_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
  const driveId = await uploadMultipart(fid, name, blob, mime, null);
  // Make image readable by link so group members can load it seamlessly
  try {
    await gd(`/drive/v3/files/${driveId}/permissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'reader', type: 'anyone' }),
    });
  } catch (e) {}
  return {
    driveId,
    publicUrl: `https://lh3.googleusercontent.com/d/${driveId}=w1080`,
  };
}

export async function deletePhotoFromDrive(driveId) {
  if (!driveId || !hasValidDriveToken()) return false;
  try {
    await gd(`/drive/v3/files/${driveId}`, { method: 'DELETE' });
    return true;
  } catch (e) {
    return false;
  }
}

export async function syncDataFileToDrive(snapshotObj) {
  if (!hasValidDriveToken()) return false;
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
    const payload = { app: 'sharefit-v2', version: 2, updated: Date.now(), ...snapshotObj };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const id = await uploadMultipart(fid, DATA_FILE, blob, 'application/json', cachedDataFileId || null);
    cachedDataFileId = id;
    localStorage.setItem('sf_drive_datafile', id);
    localStorage.setItem('sf_drive_last_sync', String(Date.now()));
    return true;
  } catch (e) {
    return false;
  }
}

export async function readDataFileFromDrive() {
  const fid = await ensureFolder(false);
  if (!fid) throw new Error(`Không tìm thấy thư mục "${FOLDER_NAME}" trên Google Drive.`);
  const q = `'${fid}' in parents and name='${DATA_FILE}' and trashed=false`;
  const j = await (await gd(`/drive/v3/files?fields=files(id)&pageSize=1&q=${gq(q)}`)).json();
  if (!j.files || !j.files[0]) throw new Error('Không tìm thấy tệp dữ liệu ShareFit trên Drive.');
  const data = await (await gd(`/drive/v3/files/${j.files[0].id}?alt=media`)).json();
  if (data.app !== 'sharefit-v2') throw new Error('Tệp sao lưu không hợp lệ.');
  return data;
}
