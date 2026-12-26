package com.sharefit.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(
    name = "WalkTracker",
    permissions = {
        @Permission(
            alias = "location",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            }
        ),
        @Permission(
            alias = "activity",
            strings = { "android.permission.ACTIVITY_RECOGNITION" }
        ),
        @Permission(
            alias = "notifications",
            strings = { "android.permission.POST_NOTIFICATIONS" }
        )
    }
)
public class WalkTrackerPlugin extends Plugin {

    @PluginMethod
    public void requestPermissions(PluginCall call) {
        boolean hasLoc = hasLocationPerm();
        if (hasLoc) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("location", call, "locPermCallback");
    }

    @PermissionCallback
    private void locPermCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("location") == PermissionState.GRANTED || hasLocationPerm());
        call.resolve(ret);
    }

    private boolean hasLocationPerm() {
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void getCurrentPosition(PluginCall call) {
        if (!hasLocationPerm()) {
            call.reject("Chưa cấp quyền GPS");
            return;
        }
        LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) {
            call.reject("Không có cảm biến GPS");
            return;
        }
        Location best = null;
        try {
            for (String p : lm.getProviders(true)) {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (best == null || l.getTime() > best.getTime())) {
                    best = l;
                }
            }
        } catch (SecurityException e) {
            call.reject("Thiếu quyền GPS");
            return;
        }
        if (best != null) {
            call.resolve(locToJson(best));
        } else {
            call.resolve(new JSObject());
        }
    }

    @PluginMethod
    public void startTracking(PluginCall call) {
        if (!hasLocationPerm()) {
            call.reject("Cần cấp quyền vị trí GPS để bắt đầu đo.");
            return;
        }
        String activity = call.getString("activity", "Walk");
        WalkTrackingService.setCallback(new WalkTrackingService.Callback() {
            @Override
            public void onLocation(Location loc) {
                notifyListeners("locationUpdate", locToJson(loc));
            }

            @Override
            public void onSteps(int totalSteps) {
                JSObject ev = new JSObject();
                ev.put("steps", totalSteps);
                notifyListeners("stepUpdate", ev);
            }
        });

        Intent intent = new Intent(getContext(), WalkTrackingService.class);
        intent.putExtra("activity", activity);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(intent);
        } else {
            getContext().startService(intent);
        }

        JSObject ret = new JSObject();
        ret.put("started", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopTracking(PluginCall call) {
        WalkTrackingService.setCallback(null);
        Intent intent = new Intent(getContext(), WalkTrackingService.class);
        getContext().stopService(intent);
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
    }

    private JSObject locToJson(Location l) {
        JSObject j = new JSObject();
        j.put("lat", l.getLatitude());
        j.put("lng", l.getLongitude());
        j.put("alt", l.hasAltitude() ? l.getAltitude() : 0.0);
        j.put("accuracy", l.hasAccuracy() ? l.getAccuracy() : 20.0);
        j.put("speed", l.hasSpeed() ? l.getSpeed() : 0.0);
        j.put("bearing", l.hasBearing() ? l.getBearing() : 0.0);
        j.put("ts", l.getTime() > 0 ? l.getTime() : System.currentTimeMillis());
        return j;
    }
}
