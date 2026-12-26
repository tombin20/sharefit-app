package com.sharefit.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

import java.io.File;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WalkTrackerPlugin.class);
        registerPlugin(OtaUpdaterPlugin.class);
        super.onCreate(savedInstanceState);

        // Always delete any leftover temporary APK file so device storage stays clean
        File leftoverApk = new File(getCacheDir(), "ota_update.apk");
        if (leftoverApk.exists()) {
            leftoverApk.delete();
        }

        // Load active OTA live bundle if installed & healthy (with automatic rollback protection)
        SharedPreferences sp = getSharedPreferences(OtaUpdaterPlugin.PREFS, Context.MODE_PRIVATE);
        String bundlePath = sp.getString(OtaUpdaterPlugin.KEY_BUNDLE_PATH, "");
        if (bundlePath != null && !bundlePath.isEmpty()) {
            File dir = new File(bundlePath);
            File idx = new File(dir, "index.html");
            boolean confirmed = sp.getBoolean(OtaUpdaterPlugin.KEY_CONFIRMED, false);
            int tries = sp.getInt(OtaUpdaterPlugin.KEY_BOOT_TRIES, 0);

            if (idx.exists() && (confirmed || tries < 2)) {
                if (!confirmed) {
                    sp.edit().putInt(OtaUpdaterPlugin.KEY_BOOT_TRIES, tries + 1).apply();
                }
                if (this.bridge != null) {
                    this.bridge.setServerBasePath(dir.getAbsolutePath());
                }
            } else {
                // Roll back cleanly to built-in bundle
                OtaUpdaterPlugin.deleteRecursive(dir);
                sp.edit().clear().apply();
            }
        }
    }
}
