package com.sharefit.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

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
    public static volatile boolean pendingOpenWalk = false;
    private static volatile WalkTrackerPlugin instance;

    public static void triggerOpenWalkFromNotification() {
        pendingOpenWalk = true;
        WalkTrackerPlugin p = instance;
        if (p != null) {
            JSObject ev = new JSObject();
            ev.put("openWalk", true);
            p.notifyListeners("openWalkTab", ev);
        }
    }

    @Override
    public void load() {
        super.load();
        instance = this;
        attachServiceCallback();
    }

    private void attachServiceCallback() {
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

            @Override
            public void onStateChanged(boolean paused, long elapsedSec, double distanceKm) {
                JSObject ev = new JSObject();
                ev.put("paused", paused);
                ev.put("elapsedSec", elapsedSec);
                ev.put("distanceKm", distanceKm);
                notifyListeners("stateUpdate", ev);
            }
        });
    }

    @PluginMethod
    public void requestPermissions(PluginCall call) {
        if (!hasLocationPerm()) {
            requestPermissionForAlias("location", call, "locPermCallback");
            return;
        }
        if (Build.VERSION.SDK_INT >= 33 && !hasNotifPerm()) {
            requestPermissionForAlias("notifications", call, "notifPermCallback");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("granted", true);
        call.resolve(ret);
    }

    @PermissionCallback
    private void locPermCallback(PluginCall call) {
        boolean ok = getPermissionState("location") == PermissionState.GRANTED || hasLocationPerm();
        if (ok && Build.VERSION.SDK_INT >= 33 && !hasNotifPerm()) {
            requestPermissionForAlias("notifications", call, "notifPermCallback");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("granted", ok);
        call.resolve(ret);
    }

    @PermissionCallback
    private void notifPermCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", hasLocationPerm());
        ret.put("notifications", hasNotifPerm());
        call.resolve(ret);
    }

    private boolean hasLocationPerm() {
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasNotifPerm() {
        if (Build.VERSION.SDK_INT < 33) return true;
        return ContextCompat.checkSelfPermission(getContext(), "android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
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
    public void getActiveSession(PluginCall call) {
        attachServiceCallback();
        JSONObject snap = WalkTrackingService.getSessionSnapshot(getContext());
        JSObject ret = new JSObject();
        ret.put("active", snap.optBoolean("active", false));
        ret.put("paused", snap.optBoolean("paused", false));
        ret.put("activity", snap.optString("activity", "Walk"));
        ret.put("startedAt", snap.optLong("startedAt", 0L));
        ret.put("elapsedSec", snap.optLong("elapsedSec", 0L));
        ret.put("distanceKm", snap.optDouble("distanceKm", 0.0));
        ret.put("elevGain", snap.optDouble("elevGain", 0.0));
        ret.put("hwStepsDelta", snap.optInt("hwStepsDelta", 0));
        ret.put("openWalkRequested", pendingOpenWalk);
        pendingOpenWalk = false;
        try {
            JSONArray rawRoute = snap.optJSONArray("route");
            ret.put("route", rawRoute != null ? new JSArray(rawRoute.toString()) : new JSArray());
        } catch (Exception e) {
            ret.put("route", new JSArray());
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void startTracking(PluginCall call) {
        if (!hasLocationPerm()) {
            call.reject("Cần cấp quyền vị trí GPS để bắt đầu đo.");
            return;
        }
        String activity = call.getString("activity", "Walk");
        boolean reset = call.getBoolean("reset", true);
        attachServiceCallback();

        Intent intent = new Intent(getContext(), WalkTrackingService.class);
        intent.setAction(WalkTrackingService.ACTION_START);
        intent.putExtra("activity", activity);
        intent.putExtra("reset", reset);
        Double initLat = call.getDouble("initLat");
        Double initLng = call.getDouble("initLng");
        if (initLat != null && initLng != null) {
            intent.putExtra("initLat", initLat);
            intent.putExtra("initLng", initLng);
        }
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
    public void pauseTracking(PluginCall call) {
        Intent intent = new Intent(getContext(), WalkTrackingService.class);
        intent.setAction(WalkTrackingService.ACTION_PAUSE);
        getContext().startService(intent);
        JSObject ret = new JSObject();
        ret.put("paused", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void resumeTracking(PluginCall call) {
        Intent intent = new Intent(getContext(), WalkTrackingService.class);
        intent.setAction(WalkTrackingService.ACTION_RESUME);
        getContext().startService(intent);
        JSObject ret = new JSObject();
        ret.put("resumed", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopTracking(PluginCall call) {
        WalkTrackingService.setCallback(null);
        Intent intent = new Intent(getContext(), WalkTrackingService.class);
        intent.setAction(WalkTrackingService.ACTION_STOP);
        try {
            getContext().startService(intent);
        } catch (Exception e) {
            getContext().stopService(new Intent(getContext(), WalkTrackingService.class));
        }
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
