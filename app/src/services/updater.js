// GitHub Releases In-App OTA Live Updater
// Downloads tiny web-bundle.zip directly inside the app and applies seamlessly
// without redirecting to Chrome or leaving APK files on the device!

import { Capacitor, registerPlugin } from '@capacitor/core';
import { APP_CONFIG, getGithubRepo } from '../config.js';

export const OtaUpdaterNative = registerPlugin('OtaUpdater');

const SKIPPED_VER_KEY = 'sf_skipped_update_ver';

export function compareVersions(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map(Number);
  const pb = String(b || '0').replace(/^v/i, '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

export async function confirmBootSuccess() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await OtaUpdaterNative.confirmReady();
  } catch (e) {}
}

export async function getInstalledVersionInfo() {
  let version = APP_CONFIG.APP_VERSION;
  let nativeVersion = APP_CONFIG.NATIVE_VERSION;
  if (Capacitor.isNativePlatform()) {
    try {
      const info = await OtaUpdaterNative.getInfo();
      if (info?.otaVersion) version = info.otaVersion;
      if (info?.nativeVersion) nativeVersion = info.nativeVersion;
    } catch (e) {}
  }
  return { version, nativeVersion };
}

export async function checkForUpdate(manual = false) {
  const repo = getGithubRepo();
  if (!repo) return { available: false, reason: 'Chưa gắn kho GitHub' };

  const current = await getInstalledVersionInfo();
  const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error('Không kiểm tra được phiên bản mới trên GitHub');
  const rel = await res.json();

  const assets = Array.isArray(rel.assets) ? rel.assets : [];
  const verAsset = assets.find((a) => a.name === 'version.json');
  const bundleAsset = assets.find((a) => a.name === 'web-bundle.zip');
  const apkAsset = assets.find((a) => a.name.endsWith('.apk'));

  let meta = {
    version: String(rel.tag_name || '').replace(/^v/i, ''),
    notes: rel.body || 'Cải thiện hiệu năng và bổ sung tính năng mới.',
    minNativeVersion: 1,
    schemaVersion: APP_CONFIG.APP_SCHEMA_VER,
    bundleUrl: bundleAsset?.browser_download_url || '',
    apkUrl: apkAsset?.browser_download_url || '',
  };

  if (verAsset?.browser_download_url) {
    try {
      const vj = await (await fetch(verAsset.browser_download_url, { cache: 'no-store' })).json();
      meta = { ...meta, ...vj };
      if (!meta.bundleUrl && bundleAsset) meta.bundleUrl = bundleAsset.browser_download_url;
      if (!meta.apkUrl && apkAsset) meta.apkUrl = apkAsset.browser_download_url;
    } catch (e) {}
  }

  if (!meta.version || compareVersions(meta.version, current.version) <= 0) {
    return { available: false, currentVersion: current.version, latestVersion: meta.version || current.version };
  }

  const skipped = localStorage.getItem(SKIPPED_VER_KEY);
  if (!manual && skipped === meta.version) {
    return { available: true, skipped: true, currentVersion: current.version, ...meta };
  }

  return {
    available: true,
    skipped: false,
    currentVersion: current.version,
    needsNativeUpgrade: (meta.minNativeVersion || 1) > current.nativeVersion,
    ...meta,
  };
}

export function skipUpdateVersion(version) {
  if (version) localStorage.setItem(SKIPPED_VER_KEY, version);
}

export async function applyUpdateInApp(updateInfo, onProgress) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Cập nhật tự động trong ứng dụng chỉ hoạt động trên bản Android APK.');
  }
  const sub = await OtaUpdaterNative.addListener('downloadProgress', (ev) => {
    onProgress?.(ev.percent || 0, ev.stage || 'Đang tải bản cập nhật...');
  });
  try {
    if (!updateInfo.needsNativeUpgrade && updateInfo.bundleUrl) {
      onProgress?.(5, 'Đang tải gói cập nhật trực tiếp...');
      await OtaUpdaterNative.downloadAndApplyBundle({
        url: updateInfo.bundleUrl,
        version: updateInfo.version,
      });
      localStorage.removeItem(SKIPPED_VER_KEY);
      onProgress?.(100, 'Hoàn tất! Đang khởi động lại ứng dụng...');
      return { mode: 'ota' };
    } else if (updateInfo.apkUrl) {
      onProgress?.(5, 'Đang tải gói nâng cấp hệ thống (tự động xoá tệp tạm)...');
      await OtaUpdaterNative.downloadAndInstallApk({
        url: updateInfo.apkUrl,
        version: updateInfo.version,
      });
      localStorage.removeItem(SKIPPED_VER_KEY);
      return { mode: 'apk' };
    } else {
      throw new Error('Không tìm thấy gói cập nhật phù hợp trong bản phát hành.');
    }
  } finally {
    try {
      await sub.remove();
    } catch (e) {}
  }
}
