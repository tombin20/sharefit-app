package com.sharefit.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.os.Looper;

import androidx.annotation.NonNull;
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
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.Granularity;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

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
public class WalkTrackerPlugin extends Plugin implements SensorEventListener {
    public static volatile boolean pendingOpenWalk = false;
    private static volatile WalkTrackerPlugin instance;

    private FusedLocationProviderClient previewFusedClient;
    private LocationCallback previewLocCallback;
    private boolean previewLocRunning = false;

    // Preview hardware True-North compass (used only while idle; Service handles it during tracking!)
    private SensorManager sensorManager;
    private boolean compassRunning = false;
    private final float[] rotMat = new float[9];
    private final float[] remapMat = new float[9];
    private final float[] orientation = new float[3];
    private float previewDeclination = 0f;
    private float smoothHeading = Float.NaN;
    private float lastSentHeading = Float.NaN;
    private long lastHeadingEmitMs = 0L;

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
        previewFusedClient = LocationServices.getFusedLocationProviderClient(getContext());
        previewLocCallback = new LocationCallback() {
            @Override
            public void onLocationResult(@NonNull LocationResult result) {
                if (WalkTrackingService.isTrackingActive()) return;
                Location loc = result.getLastLocation();
                if (loc != null && (!loc.hasAccuracy() || loc.getAccuracy() <= 24f)) {
                    try {
                        GeomagneticField gf = new GeomagneticField(
                            (float) loc.getLatitude(),
                            (float) loc.getLongitude(),
                            loc.hasAltitude() ? (float) loc.getAltitude() : 0f,
                            System.currentTimeMillis()
                        );
                        previewDeclination = gf.getDeclination();
                    } catch (Exception ignored) {}
                    notifyListeners("previewLocation", locToJson(loc));
                }
            }
        };
        attachServiceCallback();
    }

    @Override
    protected void handleOnDestroy() {
        stopPreviewInternal();
        stopCompassInternal();
        super.handleOnDestroy();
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
                ev.put("direct", true);
                notifyListeners("stepUpdate", ev);
            }

            @Override
            public void onHeading(double headingDeg) {
                JSObject ev = new JSObject();
                ev.put("heading", headingDeg);
                notifyListeners("headingUpdate", ev);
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
    public void startPreview(PluginCall call) {
        if (!WalkTrackingService.isTrackingActive()) {
            startCompassInternal();
            if (hasLocationPerm() && !previewLocRunning && previewFusedClient != null) {
                try {
                    LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 750L)
                        .setMinUpdateIntervalMillis(400L)
                        .setMaxUpdateDelayMillis(0L)
                        .setMinUpdateDistanceMeters(0f)
                        .setGranularity(Granularity.GRANULARITY_FINE)
                        .build();
                    previewFusedClient.requestLocationUpdates(req, previewLocCallback, Looper.getMainLooper());
                    previewLocRunning = true;
                } catch (SecurityException ignored) {
                } catch (Exception ignored) {}
            }
        }
        call.resolve(new JSObject().put("started", true));
    }

    @PluginMethod
    public void stopPreview(PluginCall call) {
        stopPreviewInternal();
        stopCompassInternal();
        call.resolve(new JSObject().put("stopped", true));
    }

    private void stopPreviewInternal() {
        if (previewLocRunning && previewFusedClient != null && previewLocCallback != null) {
            try {
                previewFusedClient.removeLocationUpdates(previewLocCallback);
            } catch (Exception ignored) {}
            previewLocRunning = false;
        }
    }

    private void startCompassInternal() {
        if (compassRunning) return;
        sensorManager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager == null) return;
        Sensor rot = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (rot == null) rot = sensorManager.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR);
        if (rot != null) {
            sensorManager.registerListener(this, rot, SensorManager.SENSOR_DELAY_GAME);
            compassRunning = true;
        }
    }

    private void stopCompassInternal() {
        if (compassRunning && sensorManager != null) {
            try {
                sensorManager.unregisterListener(this);
            } catch (Exception ignored) {}
            compassRunning = false;
            smoothHeading = Float.NaN;
            lastSentHeading = Float.NaN;
        }
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (WalkTrackingService.isTrackingActive()) return; // Service owns compass during active tracking
        int type = event.sensor.getType();
        if ((type != Sensor.TYPE_ROTATION_VECTOR && type != Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR) || event.values == null) return;

        SensorManager.getRotationMatrixFromVector(rotMat, event.values);
        float pitchRad = (float) Math.asin(Math.max(-1f, Math.min(1f, -rotMat[7])));
        if (Math.abs(pitchRad) > Math.toRadians(55.0)) {
            SensorManager.remapCoordinateSystem(rotMat, SensorManager.AXIS_X, SensorManager.AXIS_Z, remapMat);
            SensorManager.getOrientation(remapMat, orientation);
        } else {
            SensorManager.getOrientation(rotMat, orientation);
        }
        float rawTrueDeg = (float) ((Math.toDegrees(orientation[0]) + previewDeclination + 360.0) % 360.0);

        if (Float.isNaN(smoothHeading)) {
            smoothHeading = rawTrueDeg;
        } else {
            float diff = ((rawTrueDeg - smoothHeading + 540f) % 360f) - 180f;
            smoothHeading = (smoothHeading + diff * 0.28f + 360f) % 360f;
        }

        long now = System.currentTimeMillis();
        if (now - lastHeadingEmitMs < 38L) return;
        float sentDiff = Float.isNaN(lastSentHeading) ? 999f : Math.abs(((smoothHeading - lastSentHeading + 540f) % 360f) - 180f);
        if (sentDiff < 0.8f) return;

        lastHeadingEmitMs = now;
        lastSentHeading = smoothHeading;
        JSObject ev = new JSObject();
        ev.put("heading", Math.round(smoothHeading * 10.0) / 10.0);
        notifyListeners("headingUpdate", ev);
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    @PluginMethod
    public void requestPermissions(PluginCall call) {
        if (!hasLocationPerm()) {
            requestPermissionForAlias("location", call, "locPermCallback");
            return;
        }
        if (Build.VERSION.SDK_INT >= 29 && !hasActivityPerm()) {
            requestPermissionForAlias("activity", call, "actPermCallback");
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
        if (ok && Build.VERSION.SDK_INT >= 29 && !hasActivityPerm()) {
            requestPermissionForAlias("activity", call, "actPermCallback");
            return;
        }
        if (ok && Build.VERSION.SDK_INT >= 33 && !hasNotifPerm()) {
            requestPermissionForAlias("notifications", call, "notifPermCallback");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("granted", ok);
        call.resolve(ret);
    }

    @PermissionCallback
    private void actPermCallback(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && !hasNotifPerm()) {
            requestPermissionForAlias("notifications", call, "notifPermCallback");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("granted", hasLocationPerm());
        ret.put("activity", hasActivityPerm());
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

    private boolean hasActivityPerm() {
        if (Build.VERSION.SDK_INT < 29) return true;
        return ContextCompat.checkSelfPermission(getContext(), "android.permission.ACTIVITY_RECOGNITION") == PackageManager.PERMISSION_GRANTED;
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
        if (previewFusedClient != null) {
            try {
                previewFusedClient.getLastLocation().addOnSuccessListener(loc -> {
                    if (loc != null) call.resolve(locToJson(loc));
                    else resolveFallbackLastKnown(call);
                }).addOnFailureListener(e -> resolveFallbackLastKnown(call));
                return;
            } catch (SecurityException e) {
                call.reject("Thiếu quyền GPS");
                return;
            }
        }
        resolveFallbackLastKnown(call);
    }

    private void resolveFallbackLastKnown(PluginCall call) {
        LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) {
            call.resolve(new JSObject());
            return;
        }
        Location best = null;
        try {
            Location l = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
            if (l != null) best = l;
        } catch (SecurityException ignored) {}
        call.resolve(best != null ? locToJson(best) : new JSObject());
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
        Double heightCm = call.getDouble("heightCm");
        stopPreviewInternal();
        stopCompassInternal(); // Service runs True-North compass + step detector now!
        attachServiceCallback();

        Intent intent = new Intent(getContext(), WalkTrackingService.class);
        intent.setAction(WalkTrackingService.ACTION_START);
        intent.putExtra("activity", activity);
        intent.putExtra("reset", reset);
        if (heightCm != null) intent.putExtra("heightCm", heightCm.doubleValue());
        Double initLat = call.getDouble("initLat");
        Double initLng = call.getDouble("initLng");
        Double initAcc = call.getDouble("initAcc");
        if (initLat != null && initLng != null) {
            intent.putExtra("initLat", initLat);
            intent.putExtra("initLng", initLng);
            intent.putExtra("initAcc", initAcc != null ? initAcc.floatValue() : 25f);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(intent);
        } else {
            getContext().startService(intent);
        }

        call.resolve(new JSObject().put("started", true));
    }

    @PluginMethod
    public void pauseTracking(PluginCall call) {
        Intent intent = new Intent(getContext(), WalkTrackingService.class);
        intent.setAction(WalkTrackingService.ACTION_PAUSE);
        getContext().startService(intent);
        call.resolve(new JSObject().put("paused", true));
    }

    @PluginMethod
    public void resumeTracking(PluginCall call) {
        Intent intent = new Intent(getContext(), WalkTrackingService.class);
        intent.setAction(WalkTrackingService.ACTION_RESUME);
        getContext().startService(intent);
        call.resolve(new JSObject().put("resumed", true));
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
        call.resolve(new JSObject().put("stopped", true));
    }

    private JSObject locToJson(Location l) {
        JSObject j = new JSObject();
        j.put("lat", l.getLatitude());
        j.put("lng", l.getLongitude());
        j.put("alt", l.hasAltitude() ? l.getAltitude() : 0.0);
        j.put("accuracy", l.hasAccuracy() ? l.getAccuracy() : 15.0);
        j.put("speed", l.hasSpeed() ? l.getSpeed() : 0.0);
        j.put("bearing", l.hasBearing() ? l.getBearing() : 0.0);
        j.put("provider", l.getProvider() != null ? l.getProvider() : "fused");
        j.put("ts", l.getTime() > 0 ? l.getTime() : System.currentTimeMillis());
        return j;
    }
}
