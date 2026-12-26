package com.sharefit.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

@CapacitorPlugin(name = "OtaUpdater")
public class OtaUpdaterPlugin extends Plugin {
    public static final String PREFS = "sharefit_ota_prefs";
    public static final String KEY_BUNDLE_PATH = "active_bundle_path";
    public static final String KEY_BUNDLE_VER = "active_bundle_version";
    public static final String KEY_CONFIRMED = "bundle_confirmed";
    public static final String KEY_BOOT_TRIES = "bundle_boot_tries";

    @PluginMethod
    public void getInfo(PluginCall call) {
        SharedPreferences sp = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSObject ret = new JSObject();
        ret.put("otaVersion", sp.getString(KEY_BUNDLE_VER, ""));
        ret.put("nativeVersion", BuildConfig.VERSION_CODE);
        ret.put("nativeVersionName", BuildConfig.VERSION_NAME);
        call.resolve(ret);
    }

    @PluginMethod
    public void confirmReady(PluginCall call) {
        SharedPreferences sp = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        sp.edit().putBoolean(KEY_CONFIRMED, true).putInt(KEY_BOOT_TRIES, 0).apply();
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void downloadAndApplyBundle(PluginCall call) {
        String urlStr = call.getString("url", "");
        String version = call.getString("version", "");
        if (urlStr.isEmpty() || version.isEmpty()) {
            call.reject("Thiếu đường dẫn hoặc phiên bản gói cập nhật");
            return;
        }

        new Thread(() -> {
            File tmpZip = new File(getContext().getCacheDir(), "ota_bundle_tmp.zip");
            try {
                emitProgress(8, "Đang tải dữ liệu cập nhật...");
                downloadFile(urlStr, tmpZip, 10, 75);

                emitProgress(80, "Đang giải nén bản cập nhật...");
                File bundlesRoot = new File(getContext().getFilesDir(), "ota_bundles");
                File targetDir = new File(bundlesRoot, "v_" + version.replaceAll("[^a-zA-Z0-9._-]", "_"));
                deleteRecursive(targetDir);
                targetDir.mkdirs();

                unzipSafe(tmpZip, targetDir);

                // Delete temp zip immediately so zero junk files remain!
                if (tmpZip.exists()) tmpZip.delete();

                // Verify index.html exists
                File idx = new File(targetDir, "index.html");
                if (!idx.exists()) {
                    deleteRecursive(targetDir);
                    call.reject("Gói cập nhật không hợp lệ (thiếu index.html)");
                    return;
                }

                // Cleanup older OTA bundle folders to save storage
                File[] children = bundlesRoot.listFiles();
                if (children != null) {
                    for (File c : children) {
                        if (!c.getAbsolutePath().equals(targetDir.getAbsolutePath())) {
                            deleteRecursive(c);
                        }
                    }
                }

                emitProgress(96, "Đang áp dụng phiên bản v" + version + "...");
                SharedPreferences sp = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
                sp.edit()
                    .putString(KEY_BUNDLE_PATH, targetDir.getAbsolutePath())
                    .putString(KEY_BUNDLE_VER, version)
                    .putInt("bundle_native_code", BuildConfig.VERSION_CODE)
                    .putBoolean(KEY_CONFIRMED, false)
                    .putInt(KEY_BOOT_TRIES, 0)
                    .apply();

                emitProgress(100, "Hoàn tất!");
                getActivity().runOnUiThread(() -> {
                    getBridge().setServerBasePath(targetDir.getAbsolutePath());
                });
                call.resolve(new JSObject().put("applied", true).put("version", version));
            } catch (Exception e) {
                if (tmpZip.exists()) tmpZip.delete();
                call.reject("Lỗi tải cập nhật: " + e.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        String urlStr = call.getString("url", "");
        if (urlStr.isEmpty()) {
            call.reject("Thiếu đường dẫn APK");
            return;
        }
        new Thread(() -> {
            File apkFile = new File(getContext().getCacheDir(), "ota_update.apk");
            try {
                emitProgress(5, "Đang tải gói nâng cấp...");
                downloadFile(urlStr, apkFile, 5, 95);
                emitProgress(98, "Mở trình cài đặt hệ thống...");

                Uri apkUri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().runOnUiThread(() -> getContext().startActivity(intent));
                call.resolve(new JSObject().put("installing", true));
            } catch (Exception e) {
                if (apkFile.exists()) apkFile.delete();
                call.reject("Không tải được gói cài đặt: " + e.getMessage());
            }
        }).start();
    }

    private void emitProgress(int percent, String stage) {
        JSObject ev = new JSObject();
        ev.put("percent", percent);
        ev.put("stage", stage);
        notifyListeners("downloadProgress", ev);
    }

    private void downloadFile(String urlStr, File outFile, int pStart, int pEnd) throws Exception {
        String current = urlStr;
        HttpURLConnection conn = null;
        for (int i = 0; i < 6; i++) {
            URL u = new URL(current);
            conn = (HttpURLConnection) u.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "ShareFit-Android-Updater");
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                current = conn.getHeaderField("Location");
                conn.disconnect();
                continue;
            }
            if (code < 200 || code >= 300) {
                throw new Exception("HTTP " + code);
            }
            break;
        }
        if (conn == null) throw new Exception("Không kết nối được máy chủ");

        long total = conn.getContentLengthLong();
        try (InputStream in = new BufferedInputStream(conn.getInputStream());
             FileOutputStream out = new FileOutputStream(outFile)) {
            byte[] buf = new byte[16384];
            long readTotal = 0;
            int n;
            int lastPct = pStart;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
                readTotal += n;
                if (total > 0) {
                    int pct = pStart + (int) ((readTotal * (pEnd - pStart)) / total);
                    if (pct > lastPct) {
                        lastPct = pct;
                        emitProgress(pct, "Đang tải xuống (" + pct + "%)...");
                    }
                }
            }
        } finally {
            conn.disconnect();
        }
    }

    private void unzipSafe(File zipFile, File destDir) throws Exception {
        String destCanon = destDir.getCanonicalPath() + File.separator;
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            byte[] buf = new byte[16384];
            while ((entry = zis.getNextEntry()) != null) {
                File out = new File(destDir, entry.getName());
                if (!out.getCanonicalPath().startsWith(destCanon)) {
                    throw new SecurityException("Zip slip detected");
                }
                if (entry.isDirectory()) {
                    out.mkdirs();
                } else {
                    File parent = out.getParentFile();
                    if (parent != null && !parent.exists()) parent.mkdirs();
                    try (FileOutputStream fos = new FileOutputStream(out)) {
                        int n;
                        while ((n = zis.read(buf)) != -1) fos.write(buf, 0, n);
                    }
                }
                zis.closeEntry();
            }
        }
    }

    public static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] list = f.listFiles();
            if (list != null) {
                for (File c : list) deleteRecursive(c);
            }
        }
        f.delete();
    }
}
