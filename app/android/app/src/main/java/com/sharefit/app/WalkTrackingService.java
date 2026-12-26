package com.sharefit.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationCallback;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationResult;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public class WalkTrackingService extends Service implements LocationListener, SensorEventListener {
    public static final String CHANNEL_ID = "sharefit_walk_channel_v2";
    public static final int NOTIF_ID = 20261;

    public static final String ACTION_START = "com.sharefit.app.WALK_START";
    public static final String ACTION_PAUSE = "com.sharefit.app.WALK_PAUSE";
    public static final String ACTION_RESUME = "com.sharefit.app.WALK_RESUME";
    public static final String ACTION_TOGGLE_PAUSE = "com.sharefit.app.WALK_TOGGLE_PAUSE";
    public static final String ACTION_STOP = "com.sharefit.app.WALK_STOP";

    private static final String PREFS = "sf_native_walk_v2";
    private static final String KEY_STATE = "session_json";

    public interface Callback {
        void onLocation(Location loc);
        void onSteps(int totalSteps);
        void onStateChanged(boolean paused, long elapsedSec, double distanceKm);
    }

    private static volatile Callback activeCallback;
    public static void setCallback(Callback cb) {
        activeCallback = cb;
    }

    /**
     * Lightweight 2D Kalman position filter tuned for pedestrian/running GPS.
     * Eliminates multipath zig-zags while staying responsive around corners.
     */
    private static class KalmanFilter2D {
        private double lat = Double.NaN;
        private double lng = Double.NaN;
        private double variance = -1.0; // m^2
        private long lastTs = 0L;

        void reset() {
            lat = Double.NaN;
            lng = Double.NaN;
            variance = -1.0;
            lastTs = 0L;
        }

        double[] filter(double measLat, double measLng, float accuracyM, float speedMs, long tsMs) {
            float acc = Math.max(3.0f, accuracyM);
            if (variance < 0.0) {
                lat = measLat;
                lng = measLng;
                variance = acc * acc;
                lastTs = tsMs;
                return new double[]{lat, lng};
            }
            long dtMs = Math.max(0L, tsMs - lastTs);
            if (dtMs > 0L) {
                // Adaptive process noise: low when nearly stationary, higher when moving briskly
                double qSpeed = Math.max(1.2, Math.min(8.0, speedMs > 0.6f ? speedMs * 1.4 : 1.2));
                variance += (dtMs / 1000.0) * qSpeed * qSpeed;
                lastTs = tsMs;
            }
            double k = variance / (variance + acc * acc);
            lat += k * (measLat - lat);
            lng += k * (measLng - lng);
            variance = (1.0 - k) * variance;
            return new double[]{lat, lng};
        }
    }

    private static final Object LOCK = new Object();
    private static volatile boolean trackingActive = false;
    private static volatile boolean trackingPaused = false;
    private static volatile String currentActivity = "Walk";
    private static volatile long startedAtMs = 0L;
    private static volatile long elapsedSeconds = 0L;
    private static volatile double totalDistanceKm = 0.0;
    private static volatile double totalElevGainM = 0.0;
    private static volatile int hwStepsBase = -1;
    private static volatile int hwStepsDelta = 0;
    private static volatile double lastLat = Double.NaN;
    private static volatile double lastLng = Double.NaN;
    private static volatile double lastAlt = Double.NaN;
    private static volatile long lastLocMs = 0L;
    private static final List<double[]> routePoints = new ArrayList<>();
    private static final KalmanFilter2D kalman = new KalmanFilter2D();

    private FusedLocationProviderClient fusedClient;
    private LocationCallback fusedCallback;
    private LocationManager fallbackLocManager;
    private SensorManager sensorManager;
    private PowerManager.WakeLock wakeLock;
    private NotificationManager notifManager;
    private Handler tickHandler;
    private boolean tickerRunning = false;

    private final Runnable tickRunnable = new Runnable() {
        @Override
        public void run() {
            if (!trackingActive) {
                tickerRunning = false;
                return;
            }
            synchronized (LOCK) {
                if (!trackingPaused) {
                    elapsedSeconds++;
                }
            }
            updateNotification();
            if (elapsedSeconds % 5 == 0) {
                persistState(WalkTrackingService.this);
            }
            if (tickHandler != null && trackingActive) {
                tickHandler.postDelayed(this, 1000L);
            }
        }
    };

    public static boolean isTrackingActive() {
        return trackingActive;
    }

    public static JSONObject getSessionSnapshot(Context ctx) {
        synchronized (LOCK) {
            if (!trackingActive && ctx != null) {
                restorePersistedIfAny(ctx);
            }
            JSONObject obj = new JSONObject();
            try {
                obj.put("active", trackingActive);
                obj.put("paused", trackingPaused);
                obj.put("activity", currentActivity);
                obj.put("startedAt", startedAtMs);
                obj.put("elapsedSec", elapsedSeconds);
                obj.put("distanceKm", totalDistanceKm);
                obj.put("elevGain", totalElevGainM);
                obj.put("hwStepsDelta", hwStepsDelta);
                JSONArray arr = new JSONArray();
                for (double[] pt : routePoints) {
                    JSONArray p = new JSONArray();
                    p.put(pt[0]);
                    p.put(pt[1]);
                    arr.put(p);
                }
                obj.put("route", arr);
            } catch (Exception ignored) {}
            return obj;
        }
    }

    private static void restorePersistedIfAny(Context ctx) {
        try {
            SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            String raw = sp.getString(KEY_STATE, "");
            if (raw == null || raw.isEmpty()) return;
            JSONObject o = new JSONObject(raw);
            if (!o.optBoolean("active", false)) return;
            long started = o.optLong("startedAt", 0L);
            if (started <= 0 || System.currentTimeMillis() - started > 16 * 3600 * 1000L) {
                sp.edit().remove(KEY_STATE).apply();
                return;
            }
            trackingActive = true;
            trackingPaused = o.optBoolean("paused", false);
            currentActivity = o.optString("activity", "Walk");
            startedAtMs = started;
            elapsedSeconds = o.optLong("elapsedSec", 0L);
            totalDistanceKm = o.optDouble("distanceKm", 0.0);
            totalElevGainM = o.optDouble("elevGain", 0.0);
            hwStepsDelta = o.optInt("hwStepsDelta", 0);
            routePoints.clear();
            kalman.reset();
            JSONArray arr = o.optJSONArray("route");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONArray pt = arr.optJSONArray(i);
                    if (pt != null && pt.length() >= 2) {
                        double lat = pt.optDouble(0);
                        double lng = pt.optDouble(1);
                        routePoints.add(new double[]{lat, lng});
                        lastLat = lat;
                        lastLng = lng;
                    }
                }
            }
        } catch (Exception ignored) {}
    }

    private static void persistState(Context ctx) {
        try {
            SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            if (!trackingActive) {
                sp.edit().remove(KEY_STATE).apply();
                return;
            }
            JSONObject snap = getSessionSnapshot(null);
            sp.edit().putString(KEY_STATE, snap.toString()).apply();
        } catch (Exception ignored) {}
    }

    private static void clearState(Context ctx) {
        synchronized (LOCK) {
            trackingActive = false;
            trackingPaused = false;
            startedAtMs = 0L;
            elapsedSeconds = 0L;
            totalDistanceKm = 0.0;
            totalElevGainM = 0.0;
            hwStepsBase = -1;
            hwStepsDelta = 0;
            lastLat = Double.NaN;
            lastLng = Double.NaN;
            lastAlt = Double.NaN;
            lastLocMs = 0L;
            routePoints.clear();
            kalman.reset();
        }
        if (ctx != null) {
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_STATE).apply();
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        notifManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        tickHandler = new Handler(Looper.getMainLooper());
        fusedClient = LocationServices.getFusedLocationProviderClient(this);
        fusedCallback = new LocationCallback() {
            @Override
            public void onLocationResult(@NonNull LocationResult result) {
                for (Location loc : result.getLocations()) {
                    if (loc != null) handleRawLocation(loc);
                }
            }
        };
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;

        if (ACTION_STOP.equals(action)) {
            stopTicker();
            clearState(this);
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_PAUSE.equals(action)) {
            synchronized (LOCK) {
                trackingPaused = true;
            }
            persistState(this);
            updateNotification();
            notifyStateChanged();
            return START_STICKY;
        }

        if (ACTION_RESUME.equals(action)) {
            synchronized (LOCK) {
                trackingPaused = false;
                lastLocMs = System.currentTimeMillis();
            }
            persistState(this);
            updateNotification();
            notifyStateChanged();
            return START_STICKY;
        }

        if (ACTION_TOGGLE_PAUSE.equals(action)) {
            synchronized (LOCK) {
                trackingPaused = !trackingPaused;
                if (!trackingPaused) lastLocMs = System.currentTimeMillis();
            }
            persistState(this);
            updateNotification();
            notifyStateChanged();
            return START_STICKY;
        }

        synchronized (LOCK) {
            if (intent == null) {
                restorePersistedIfAny(this);
                if (!trackingActive) {
                    stopSelf();
                    return START_NOT_STICKY;
                }
            } else {
                String reqAct = intent.getStringExtra("activity");
                boolean forceReset = intent.getBooleanExtra("reset", false);
                if (forceReset || !trackingActive) {
                    trackingActive = true;
                    trackingPaused = false;
                    currentActivity = (reqAct != null && !reqAct.isEmpty()) ? reqAct : "Walk";
                    startedAtMs = System.currentTimeMillis();
                    elapsedSeconds = 0L;
                    totalDistanceKm = 0.0;
                    totalElevGainM = 0.0;
                    hwStepsBase = -1;
                    hwStepsDelta = 0;
                    lastLat = Double.NaN;
                    lastLng = Double.NaN;
                    lastAlt = Double.NaN;
                    lastLocMs = 0L;
                    routePoints.clear();
                    kalman.reset();
                    // Only seed start point if it is a fresh high-accuracy fix!
                    double initLat = intent.getDoubleExtra("initLat", Double.NaN);
                    double initLng = intent.getDoubleExtra("initLng", Double.NaN);
                    float initAcc = intent.getFloatExtra("initAcc", 99f);
                    if (!Double.isNaN(initLat) && !Double.isNaN(initLng) && initAcc <= 16f) {
                        kalman.filter(initLat, initLng, initAcc, 0f, startedAtMs);
                        routePoints.add(new double[]{round6(initLat), round6(initLng)});
                        lastLat = initLat;
                        lastLng = initLng;
                        lastLocMs = startedAtMs;
                    }
                } else if (reqAct != null && !reqAct.isEmpty()) {
                    currentActivity = reqAct;
                }
            }
        }

        Notification notif = buildNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        } else {
            startForeground(NOTIF_ID, notif);
        }

        acquireWakeLock();
        startSensors();
        startTicker();
        persistState(this);
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (trackingActive) {
            persistState(this);
            updateNotification();
        }
        super.onTaskRemoved(rootIntent);
    }

    private void startTicker() {
        if (!tickerRunning && tickHandler != null) {
            tickerRunning = true;
            tickHandler.removeCallbacks(tickRunnable);
            tickHandler.postDelayed(tickRunnable, 1000L);
        }
    }

    private void stopTicker() {
        tickerRunning = false;
        if (tickHandler != null) {
            tickHandler.removeCallbacks(tickRunnable);
        }
    }

    private void notifyStateChanged() {
        Callback cb = activeCallback;
        if (cb != null) {
            cb.onStateChanged(trackingPaused, elapsedSeconds, totalDistanceKm);
        }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notifManager != null) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "ShareFit Đi bộ GPS",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("Hiển thị thời gian & quãng đường trực tiếp khi đang ghi GPS");
            ch.setShowBadge(false);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            notifManager.createNotificationChannel(ch);
        }
    }

    private static String fmtDuration(long sec) {
        long s = Math.max(0, sec);
        long h = s / 3600;
        long m = (s % 3600) / 60;
        long r = s % 60;
        if (h > 0) return String.format(Locale.US, "%d:%02d:%02d", h, m, r);
        return String.format(Locale.US, "%d:%02d", m, r);
    }

    private static String fmtKm(double km) {
        return String.format(Locale.US, "%.2f", Math.max(0.0, km)).replace('.', ',');
    }

    private Notification buildNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.putExtra("open_walk", true);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent contentPi = PendingIntent.getActivity(this, 101, openIntent, piFlags);

        Intent toggleIntent = new Intent(this, WalkTrackingService.class);
        toggleIntent.setAction(ACTION_TOGGLE_PAUSE);
        PendingIntent togglePi = PendingIntent.getService(this, 102, toggleIntent, piFlags);

        String timeStr = fmtDuration(elapsedSeconds);
        String distStr = fmtKm(totalDistanceKm) + " km";
        String title = "ShareFit · " + currentActivity + (trackingPaused ? " (Tạm dừng)" : "");
        String shortLine = "Thời gian: " + timeStr + "   •   Quãng đường: " + distStr;
        String bigLines = "Thời gian: " + timeStr + "\nQuãng đường: " + distStr;
        String actionLabel = trackingPaused ? "Tiếp tục" : "Tạm dừng";
        int actionIcon = trackingPaused ? android.R.drawable.ic_media_play : android.R.drawable.ic_media_pause;

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(shortLine)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(bigLines))
            .setSmallIcon(R.mipmap.ic_launcher)
            .setColor(0xFF38BDF8)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(contentPi)
            .addAction(actionIcon, actionLabel, togglePi)
            .build();
    }

    private void updateNotification() {
        if (notifManager != null && trackingActive) {
            try {
                notifManager.notify(NOTIF_ID, buildNotification());
            } catch (Exception ignored) {}
        }
    }

    private void acquireWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null && (wakeLock == null || !wakeLock.isHeld())) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ShareFit::WalkGpsLock");
                wakeLock.acquire(10 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {}
    }

    private void startSensors() {
        boolean fusedStarted = false;
        if (fusedClient != null) {
            try {
                fusedClient.removeLocationUpdates(fusedCallback);
                LocationRequest req = new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000L)
                    .setMinUpdateIntervalMillis(500L)
                    .setMinUpdateDistanceMeters(0f)
                    .setWaitForAccurateLocation(false)
                    .build();
                fusedClient.requestLocationUpdates(req, fusedCallback, Looper.getMainLooper());
                fusedStarted = true;
            } catch (SecurityException ignored) {
            } catch (Exception ignored) {}
        }

        // Fallback to GPS_PROVIDER ONLY (NEVER NETWORK_PROVIDER which causes 20m jumps!)
        if (!fusedStarted) {
            fallbackLocManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
            if (fallbackLocManager != null) {
                try {
                    fallbackLocManager.removeUpdates(this);
                    if (fallbackLocManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                        fallbackLocManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 1.0f, this);
                    }
                } catch (SecurityException ignored) {}
            }
        }

        if (sensorManager == null) {
            sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        }
        if (sensorManager != null) {
            Sensor stepSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
            if (stepSensor != null) {
                try {
                    sensorManager.unregisterListener(this);
                    sensorManager.registerListener(this, stepSensor, SensorManager.SENSOR_DELAY_UI);
                } catch (Exception ignored) {}
            }
        }
    }

    private static double haversineKm(double lat1, double lng1, double lat2, double lng2) {
        double R = 6371.0;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLng = Math.toRadians(lng2 - lng1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
            + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
            * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    private static double round6(double v) {
        return Math.round(v * 1000000.0) / 1000000.0;
    }

    private void handleRawLocation(Location raw) {
        float acc = raw.hasAccuracy() ? raw.getAccuracy() : 25f;
        // Strictly reject coarse/noisy fixes (>24m) so the puck & route NEVER teleport!
        if (acc > 24f) return;

        long now = raw.getTime() > 0 ? raw.getTime() : System.currentTimeMillis();
        float spdMs = raw.hasSpeed() ? raw.getSpeed() : 0f;

        Location smoothLoc = new Location(raw);
        synchronized (LOCK) {
            double[] f = kalman.filter(raw.getLatitude(), raw.getLongitude(), acc, spdMs, now);
            double lat = f[0];
            double lng = f[1];
            smoothLoc.setLatitude(lat);
            smoothLoc.setLongitude(lng);

            if (trackingActive && !trackingPaused) {
                if (Double.isNaN(lastLat)) {
                    lastLat = lat;
                    lastLng = lng;
                    lastLocMs = now;
                    if (raw.hasAltitude()) lastAlt = raw.getAltitude();
                    if (routePoints.isEmpty()) {
                        routePoints.add(new double[]{round6(lat), round6(lng)});
                    }
                } else {
                    double dKm = haversineKm(lastLat, lastLng, lat, lng);
                    double dMeters = dKm * 1000.0;
                    double dtSec = Math.max(0.5, (now - lastLocMs) / 1000.0);
                    double spdKmh = (dKm / dtSec) * 3600.0;
                    double maxSpd = "Cycle".equals(currentActivity) ? 65.0 : 25.0;

                    // Suppress micro-drift while standing still (< 1.8m when speed < 0.5 m/s)
                    double minMoveM = (spdMs < 0.5f) ? 2.4 : 1.5;
                    if (dMeters >= minMoveM && dMeters <= 80.0 && spdKmh <= maxSpd) {
                        totalDistanceKm += dKm;
                        if (raw.hasAltitude()) {
                            double alt = raw.getAltitude();
                            if (!Double.isNaN(lastAlt)) {
                                double da = alt - lastAlt;
                                if (da > 1.2 && da < 20.0) totalElevGainM += da;
                            }
                            lastAlt = alt;
                        }
                        if (routePoints.size() < 5000) {
                            routePoints.add(new double[]{round6(lat), round6(lng)});
                        }
                        lastLat = lat;
                        lastLng = lng;
                        lastLocMs = now;
                    }
                }
            }
        }

        Callback cb = activeCallback;
        if (cb != null) {
            cb.onLocation(smoothLoc);
        }
    }

    @Override
    public void onLocationChanged(@NonNull Location location) {
        handleRawLocation(location);
    }

    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {}

    @Override
    public void onProviderEnabled(@NonNull String provider) {}

    @Override
    public void onProviderDisabled(@NonNull String provider) {}

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event.sensor.getType() == Sensor.TYPE_STEP_COUNTER && event.values != null && event.values.length > 0) {
            int val = (int) event.values[0];
            synchronized (LOCK) {
                if (trackingActive && !trackingPaused) {
                    if (hwStepsBase < 0) hwStepsBase = val;
                    else if (val >= hwStepsBase) hwStepsDelta = val - hwStepsBase;
                }
            }
            Callback cb = activeCallback;
            if (cb != null) cb.onSteps(val);
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    @Override
    public void onDestroy() {
        stopTicker();
        if (fusedClient != null && fusedCallback != null) {
            try {
                fusedClient.removeLocationUpdates(fusedCallback);
            } catch (Exception ignored) {}
        }
        if (fallbackLocManager != null) {
            try {
                fallbackLocManager.removeUpdates(this);
            } catch (Exception ignored) {}
        }
        if (sensorManager != null) {
            try {
                sensorManager.unregisterListener(this);
            } catch (Exception ignored) {}
        }
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (Exception ignored) {}
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
