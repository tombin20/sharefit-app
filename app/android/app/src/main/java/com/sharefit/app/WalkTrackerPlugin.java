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

    // Preview Sensor-Fused Kalman + PDR Step-Detector + True-North Compass
    // Gives the EXACT same 1-step smooth glide even BEFORE pressing START WORKOUT!
    private final Object previewLock = new Object();
    private double pvLat = Double.NaN;
    private double pvLng = Double.NaN;
    private double pvVar = -1.0;
    private long pvLastTs = 0L;
    private long pvLastStepMs = 0L;
    private float pvLastAcc = 12f;
    private double pvHeightCm = 168.0;

    private SensorManager sensorManager;
    private boolean previewSensorsRunning = false;
    private final float[] rotMat = new float[9];
    private final float[] remapMat = new float[9];
    private final float[] orientation = new float[3];
    private float previewDeclination = 0f;
    private boolean hasPreviewDecl = false;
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
                for (Location raw : result.getLocations()) {
                    if (raw != null) handlePreviewGps(raw);
                }
            }
        };
        attachServiceCallback();
    }

    @Override
    protected void handleOnDestroy() {
        stopPreviewInternal();
        stopPreviewSensorsInternal();
        super.handleOnDestroy();
    }

    private void handlePreviewGps(Location raw) {
        float acc = raw.hasAccuracy() ? raw.getAccuracy() : 35f;
        // Accept up to 150m so indoor / initial cold-start lock ALWAYS shows your dot immediately!
        // Once a tight outdoor fix (<15m) is locked, Kalman weight (1/acc^2) prevents coarse fixes from yanking it.
        if (acc > 150f) return;
        long now = raw.getTime() > 0 ? raw.getTime() : System.currentTimeMillis();
        float spd = raw.hasSpeed() ? raw.getSpeed() : 0f;

        if (!hasPreviewDecl) {
            try {
                GeomagneticField gf = new GeomagneticField(
                    (float) raw.getLatitude(),
                    (float) raw.getLongitude(),
                    raw.hasAltitude() ? (float) raw.getAltitude() : 0f,
                    now
                );
                previewDeclination = gf.getDeclination();
                hasPreviewDecl = true;
            } catch (Exception ignored) {}
        }

        Location out = new Location(raw);
        synchronized (previewLock) {
            if (pvVar >= 0.0 && pvLastAcc <= 15f && acc > 45f && (now - pvLastTs) < 15000L) {
                // Ignore coarse cell jump while we already have a fresh tight GPS lock
                return;
            }
            pvLastAcc = acc;
            float effAcc = Math.max(2.5f, acc);
            boolean stepped = (now - pvLastStepMs) <= 2000L;
            if (pvVar < 0.0) {
                pvLat = raw.getLatitude();
                pvLng = raw.getLongitude();
                pvVar = effAcc * effAcc;
                pvLastTs = now;
            } else {
                long dtMs = Math.max(0L, now - pvLastTs);
                if (dtMs > 0L) {
                    double q = (!stepped && spd < 0.45f) ? 0.18 : Math.max(1.0, Math.min(7.5, spd > 0.5f ? spd * 1.15 : 1.35));
                    pvVar = Math.min(effAcc * effAcc * 2.0, pvVar + (dtMs / 1000.0) * q * q);
                    pvLastTs = now;
                }
                double k = pvVar / (pvVar + effAcc * effAcc);
                if (stepped && effAcc > 6.0f) k = Math.min(k, 0.32);
                else if (!stepped && spd < 0.45f && effAcc > 8.0f) k = Math.min(k, 0.15);
                pvLat += k * (raw.getLatitude() - pvLat);
                pvLng += k * (raw.getLongitude() - pvLng);
                pvVar = Math.max(1.5, (1.0 - k) * pvVar);
            }
            out.setLatitude(pvLat);
            out.setLongitude(pvLng);
        }
        notifyListeners("previewLocation", locToJson(out));
    }

    private void handlePreviewFootstep() {
        if (WalkTrackingService.isTrackingActive()) return;
        long now = System.currentTimeMillis();
        Location predLoc = null;
        synchronized (previewLock) {
            if (now - pvLastStepMs < 240L) return;
            pvLastStepMs = now;
            if (pvVar >= 0.0 && !Double.isNaN(pvLat) && !Float.isNaN(smoothHeading)) {
                double stride = Math.max(1.30, Math.min(2.15, pvHeightCm / 100.0)) * 0.415;
                double rad = Math.toRadians(smoothHeading);
                double cosLat = Math.max(0.15, Math.cos(Math.toRadians(pvLat)));
                pvLat += (stride * Math.cos(rad)) / 111320.0;
                pvLng += (stride * Math.sin(rad)) / (111320.0 * cosLat);
                pvVar = Math.min(36.0, pvVar + 0.18);
                pvLastTs = now;

                predLoc = new Location("pdr_preview");
                predLoc.setLatitude(pvLat);
                predLoc.setLongitude(pvLng);
                predLoc.setAccuracy(Math.min(pvLastAcc, 6.0f));
                predLoc.setBearing(smoothHeading);
                predLoc.setTime(now);
            }
        }
        if (predLoc != null) {
            notifyListeners("previewLocation", locToJson(predLoc));
        }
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
        Double hCm = call.getDouble("heightCm");
        if (hCm != null && hCm >= 120.0 && hCm <= 230.0) pvHeightCm = hCm;
        if (!hasLocationPerm()) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("needsPermission", true);
            call.resolve(ret);
            return;
        }
        if (!WalkTrackingService.isTrackingActive()) {
            startPreviewSensorsInternal();
            // 1) Instant LocationManager lastKnown fallback (<50ms) so dot appears immediately even on cold start
            synchronized (previewLock) {
                if (pvVar < 0.0) {
                    Location lmBest = getBestLastKnownLocation();
                    if (lmBest != null) handlePreviewGps(lmBest);
                }
            }
            if (previewFusedClient != null) {
                // 2) Immediately push last known + balanced indoor fix + fresh high-accuracy fix!
                try {
                    previewFusedClient.getLastLocation().addOnSuccessListener(loc -> {
                        if (loc != null && !WalkTrackingService.isTrackingActive()) handlePreviewGps(loc);
                    });
                    previewFusedClient.getCurrentLocation(Priority.PRIORITY_BALANCED_POWER_ACCURACY, null).addOnSuccessListener(loc -> {
                        if (loc != null && !WalkTrackingService.isTrackingActive()) handlePreviewGps(loc);
                    });
                    previewFusedClient.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null).addOnSuccessListener(loc -> {
                        if (loc != null && !WalkTrackingService.isTrackingActive()) handlePreviewGps(loc);
                    });
                } catch (SecurityException ignored) {
                } catch (Exception ignored) {}

                if (!previewLocRunning) {
                    try {
                        LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 500L)
                            .setMinUpdateIntervalMillis(300L)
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
        }
        JSObject ret = new JSObject();
        ret.put("started", true);
        ret.put("needsPermission", false);
        call.resolve(ret);
    }

    private Location getBestLastKnownLocation() {
        try {
            LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return null;
            Location best = null;
            for (String p : lm.getProviders(true)) {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            }
            return best;
        } catch (SecurityException e) {
            return null;
        }
    }

    @PluginMethod
    public void stopPreview(PluginCall call) {
        stopPreviewInternal();
        stopPreviewSensorsInternal();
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

    private void startPreviewSensorsInternal() {
        if (previewSensorsRunning) return;
        sensorManager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager == null) return;
        Sensor rot = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (rot == null) rot = sensorManager.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR);
        if (rot != null) {
            sensorManager.registerListener(this, rot, SensorManager.SENSOR_DELAY_GAME);
            previewSensorsRunning = true;
        }
        Sensor stepDet = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR);
        if (stepDet != null) {
            try {
                sensorManager.registerListener(this, stepDet, SensorManager.SENSOR_DELAY_FASTEST);
                previewSensorsRunning = true;
            } catch (Exception ignored) {}
        }
    }

    private void stopPreviewSensorsInternal() {
        if (previewSensorsRunning && sensorManager != null) {
            try {
                sensorManager.unregisterListener(this);
            } catch (Exception ignored) {}
            previewSensorsRunning = false;
            smoothHeading = Float.NaN;
            lastSentHeading = Float.NaN;
        }
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (WalkTrackingService.isTrackingActive()) return;
        int type = event.sensor.getType();
        if (type == Sensor.TYPE_STEP_DETECTOR) {
            handlePreviewFootstep();
            return;
        }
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
        boolean locationOnly = call.getBoolean("locationOnly", false);
        if (!hasLocationPerm()) {
            requestPermissionForAlias("location", call, "locPermCallback");
            return;
        }
        if (!locationOnly && Build.VERSION.SDK_INT >= 29 && !hasActivityPerm()) {
            requestPermissionForAlias("activity", call, "actPermCallback");
            return;
        }
        if (!locationOnly && Build.VERSION.SDK_INT >= 33 && !hasNotifPerm()) {
            requestPermissionForAlias("notifications", call, "notifPermCallback");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("granted", true);
        call.resolve(ret);
    }

    @PermissionCallback
    private void locPermCallback(PluginCall call) {
        boolean locationOnly = call.getBoolean("locationOnly", false);
        boolean ok = getPermissionState("location") == PermissionState.GRANTED || hasLocationPerm();
        if (ok && !locationOnly && Build.VERSION.SDK_INT >= 29 && !hasActivityPerm()) {
            requestPermissionForAlias("activity", call, "actPermCallback");
            return;
        }
        if (ok && !locationOnly && Build.VERSION.SDK_INT >= 33 && !hasNotifPerm()) {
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
                    if (loc != null) {
                        call.resolve(locToJson(loc));
                    } else {
                        try {
                            previewFusedClient.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null)
                                .addOnSuccessListener(cur -> {
                                    if (cur != null) call.resolve(locToJson(cur));
                                    else resolveFallbackLastKnown(call);
                                })
                                .addOnFailureListener(e -> resolveFallbackLastKnown(call));
                        } catch (SecurityException se) {
                            resolveFallbackLastKnown(call);
                        }
                    }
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
            for (String p : lm.getProviders(true)) {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            }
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
        stopPreviewSensorsInternal();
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
