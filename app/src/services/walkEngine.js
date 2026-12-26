// Continuous GPS Walk/Workout Tracking Engine v2.3
// Native Android Foreground Service + Step Counter + 1km Splits + Elevation/Speed Profile + Auto-Pause + Voice/Haptic Cues

import { Capacitor, registerPlugin } from '@capacitor/core';
import { hapticSuccess, speakVN } from './haptics.js';

export const WalkTrackerNative = registerPlugin('WalkTracker');

const CHECKPOINT_KEY = 'sf_active_walk_v2';
const WALK_PREFS_KEY = 'sf_walk_prefs_v1';
const LAST_POS_KEY = 'sf_last_pos_v1';

function readCachedPos() {
  try {
    const p = JSON.parse(localStorage.getItem(LAST_POS_KEY) || 'null');
    if (p && typeof p.lat === 'number' && typeof p.lng === 'number') return p;
  } catch (e) {}
  return null;
}

function saveCachedPos(lat, lng) {
  try {
    localStorage.setItem(LAST_POS_KEY, JSON.stringify({ lat, lng, ts: Date.now() }));
  } catch (e) {}
}

export function getWalkPrefs() {
  try {
    return { autoPause: true, voiceCue: true, ...JSON.parse(localStorage.getItem(WALK_PREFS_KEY) || '{}') };
  } catch (e) {
    return { autoPause: true, voiceCue: true };
  }
}

export function setWalkPrefs(p) {
  localStorage.setItem(WALK_PREFS_KEY, JSON.stringify({ ...getWalkPrefs(), ...p }));
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function computeMET(activity, speedKmh) {
  if (activity === 'Cycle') {
    if (speedKmh < 12) return 4.0;
    if (speedKmh < 16) return 5.8;
    if (speedKmh < 20) return 6.8;
    return 8.5;
  }
  if (activity === 'Hike') return speedKmh > 4 ? 6.0 : 4.8;
  if (activity === 'Run' || speedKmh >= 7.5) {
    if (speedKmh < 8.5) return 8.3;
    if (speedKmh < 10.5) return 9.8;
    return 11.5;
  }
  if (speedKmh < 3.2) return 2.5;
  if (speedKmh < 4.5) return 3.2;
  if (speedKmh < 5.6) return 3.8;
  if (speedKmh < 6.5) return 4.5;
  return 5.3;
}

function computeStrideMeters(activity, speedKmh, heightCm = 168) {
  const hM = Math.max(1.3, Math.min(2.15, (heightCm || 168) / 100));
  if (activity === 'Cycle') return 0;
  if (speedKmh >= 7.5 || activity === 'Run') return hM * 0.62;
  if (speedKmh >= 5.5) return hM * 0.44;
  if (speedKmh >= 4.0) return hM * 0.415;
  return hM * 0.39;
}

export function simplifyRoute(points, epsilon = 0.0000065) {
  if (!points || points.length <= 2) return points || [];
  const sqDist = (p, a, b) => {
    let x = a[0],
      y = a[1];
    let dx = b[0] - x,
      dy = b[1] - y;
    if (dx !== 0 || dy !== 0) {
      const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) {
        x = b[0];
        y = b[1];
      } else if (t > 0) {
        x += dx * t;
        y += dy * t;
      }
    }
    dx = p[0] - x;
    dy = p[1] - y;
    return dx * dx + dy * dy;
  };
  const epsSq = epsilon * epsilon;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxD = 0,
      idx = -1;
    for (let i = first + 1; i < last; i++) {
      const d = sqDist(points[i], points[first], points[last]);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > epsSq && idx !== -1) {
      keep[idx] = 1;
      stack.push([first, idx], [idx, last]);
    }
  }
  const out = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) out.push([+points[i][0].toFixed(5), +points[i][1].toFixed(5)]);
  }
  return out;
}

export function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function formatPace(secPerKm) {
  if (!secPerKm || !isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return '--:--';
  const m = Math.floor(secPerKm / 60);
  const s = Math.round(secPerKm % 60);
  if (s === 60) return `${m + 1}:00`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatKm(km, decimals = 2) {
  return Number(km || 0).toFixed(decimals).replace('.', ',');
}

class WalkEngine {
  constructor() {
    this.status = 'idle'; // idle | running | paused | auto_paused
    this.activity = 'Walk';
    this.startedAt = 0;
    this.elapsedSec = 0;
    this.lastTickMs = 0;
    this.distanceKm = 0;
    this.hwStepsBase = null;
    this.hwStepsDelta = 0;
    this.estSteps = 0;
    this.calories = 0;
    this.elevGain = 0;
    this.speedKmh = 0;
    this.accuracy = 999;
    this.heading = 0;
    const cached = readCachedPos();
    this.currentPos = cached ? { lat: cached.lat, lng: cached.lng, alt: 0, accuracy: 45, ts: 0, cached: true } : null;
    this._previewPermPending = false;
    this.route = [];
    this.splits = []; // [{ km: 1, sec: 580 }, ...]
    this.lastSplitKm = 0;
    this.lastSplitElapsed = 0;
    this.elevProfile = []; // [[distKm, altM, speedKmh], ...]
    this.lastSampleKm = 0;
    this.stillSeconds = 0;
    this.altWindow = [];
    this.lastRefAlt = null;
    this.lastPoint = null;
    this.weightKg = 65;
    this.heightCm = 168;

    this.listeners = new Set();
    this.headingListeners = new Set();
    this.lastCompassMs = 0;
    this.nativePreviewSub = null;
    this.nativeHeadingSub = null;
    this.nativeStateSub = null;
    this.timerId = null;
    this.watchId = null;
    this.nativeLocSub = null;
    this.nativeStepSub = null;
    this.previewWatchId = null;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => {
      try {
        fn(snap);
      } catch (e) {}
    });
  }

  subscribeHeading(fn) {
    this.headingListeners.add(fn);
    return () => this.headingListeners.delete(fn);
  }

  emitHeading(deg) {
    this.heading = deg;
    this.headingListeners.forEach((fn) => {
      try {
        fn(deg);
      } catch (e) {}
    });
  }

  setUserMetrics(weightKg, heightCm) {
    if (weightKg > 20 && weightKg < 250) this.weightKg = weightKg;
    if (heightCm > 100 && heightCm < 240) this.heightCm = heightCm;
  }

  setActivity(act) {
    if (this.status === 'idle') {
      this.activity = act;
      this.emit();
    }
  }

  getSnapshot() {
    const totalSteps = this.hwStepsDelta > 0 ? this.hwStepsDelta : Math.round(this.estSteps);
    const avgPace = this.distanceKm >= 0.01 ? this.elapsedSec / this.distanceKm : 0;
    return {
      status: this.status,
      activity: this.activity,
      startedAt: this.startedAt,
      elapsedSec: Math.floor(this.elapsedSec),
      distanceKm: this.distanceKm,
      steps: totalSteps,
      calories: Math.round(this.calories),
      elevGain: Math.round(this.elevGain),
      speedKmh: this.speedKmh,
      avgPace,
      accuracy: this.accuracy,
      heading: this.heading,
      currentPos: this.currentPos,
      route: this.route,
      splits: this.splits,
      elevProfile: this.elevProfile,
    };
  }

  async attachCompassListener() {
    if (!Capacitor.isNativePlatform()) return;
    if (!this.nativeHeadingSub) {
      this.nativeHeadingSub = await WalkTrackerNative.addListener('headingUpdate', (ev) => {
        if (typeof ev?.heading === 'number' && isFinite(ev.heading)) {
          this.lastCompassMs = Date.now();
          this.emitHeading(ev.heading);
        }
      });
    }
  }

  async startPreviewGps(heightCm) {
    if (heightCm > 100 && heightCm < 240) this.heightCm = heightCm;
    if (Capacitor.isNativePlatform()) {
      try {
        await this.attachCompassListener();
        if (this.status === 'idle' && !this.nativePreviewSub) {
          this.nativePreviewSub = await WalkTrackerNative.addListener('previewLocation', (loc) => {
            if (this.status !== 'idle' || !loc || typeof loc.lat !== 'number') return;
            const acc = typeof loc.accuracy === 'number' ? loc.accuracy : 25;
            if (acc > 150) return;
            this.currentPos = { lat: loc.lat, lng: loc.lng, alt: loc.alt || 0, accuracy: acc, ts: loc.ts || Date.now(), cached: false };
            this.accuracy = acc;
            saveCachedPos(loc.lat, loc.lng);
            this.emit();
          });
        }
        let res = await WalkTrackerNative.startPreview({ heightCm: this.heightCm });
        if (res?.needsPermission) {
          if (this._previewPermPending) return;
          this._previewPermPending = true;
          try {
            const perm = await WalkTrackerNative.requestPermissions({ locationOnly: true });
            if (!perm?.granted) return;
          } finally {
            this._previewPermPending = false;
          }
          res = await WalkTrackerNative.startPreview({ heightCm: this.heightCm });
        }
        if (this.status === 'idle' && (!this.currentPos || this.currentPos.cached)) {
          WalkTrackerNative.getCurrentPosition()
            .then((loc) => {
              if (this.status !== 'idle' || !loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') return;
              if (this.currentPos && !this.currentPos.cached && Date.now() - (this.currentPos.ts || 0) < 4000) return;
              this.currentPos = { ...loc, ts: loc.ts || Date.now(), cached: false };
              this.accuracy = loc.accuracy ?? 25;
              saveCachedPos(loc.lat, loc.lng);
              this.emit();
            })
            .catch(() => {});
        }
      } catch (e) {}
    } else if (this.status === 'idle' && navigator.geolocation) {
      if (this.previewWatchId != null) return;
      this.previewWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          this.currentPos = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            alt: pos.coords.altitude,
            accuracy: pos.coords.accuracy,
            ts: Date.now(),
            cached: false,
          };
          this.accuracy = pos.coords.accuracy ?? 20;
          saveCachedPos(pos.coords.latitude, pos.coords.longitude);
          if (pos.coords.heading != null && !isNaN(pos.coords.heading)) this.emitHeading(pos.coords.heading);
          this.emit();
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
      );
    }
  }

  stopPreviewGps() {
    if (this.previewWatchId != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.previewWatchId);
      this.previewWatchId = null;
    }
    if (this.nativePreviewSub) {
      try {
        this.nativePreviewSub.remove();
      } catch (e) {}
      this.nativePreviewSub = null;
    }
    if (Capacitor.isNativePlatform()) {
      WalkTrackerNative.stopPreview().catch(() => {});
    }
  }

  async start(weightKg, heightCm) {
    this.setUserMetrics(weightKg, heightCm);
    this.stopPreviewGps();

    this.status = 'running';
    this.startedAt = Date.now();
    this.elapsedSec = 0;
    this.lastTickMs = Date.now();
    this.distanceKm = 0;
    this.hwStepsBase = null;
    this.hwStepsDelta = 0;
    this.estSteps = 0;
    this.calories = 0;
    this.elevGain = 0;
    this.speedKmh = 0;
    this.route = [];
    this.splits = [];
    this.lastSplitKm = 0;
    this.lastSplitElapsed = 0;
    this.elevProfile = [];
    this.lastSampleKm = 0;
    this.stillSeconds = 0;
    this.altWindow = [];
    this.lastRefAlt = null;
    this.lastPoint = null;

    // Only seed start point from preview if it's a fresh, high-accuracy fix (prevents 0.02km jump at 0:00!)
    const posFresh = this.currentPos && Date.now() - (this.currentPos.ts || 0) < 5000 && (this.currentPos.accuracy ?? 99) <= 16;
    if (posFresh) {
      this.route.push([this.currentPos.lat, this.currentPos.lng]);
      this.lastPoint = { ...this.currentPos, ts: Date.now() };
      this.elevProfile.push([0, Math.round(this.currentPos.alt || 0), 0]);
    }

    this.startTimer();
    await this.attachGps();
    this.saveCheckpoint();
    this.emit();
  }

  pause() {
    if (this.status !== 'running' && this.status !== 'auto_paused') return;
    this.status = 'paused';
    this.speedKmh = 0;
    this.lastPoint = null;
    if (Capacitor.isNativePlatform()) {
      WalkTrackerNative.pauseTracking().catch(() => {});
    }
    this.saveCheckpoint();
    this.emit();
  }

  resume() {
    if (this.status !== 'paused' && this.status !== 'auto_paused') return;
    this.status = 'running';
    this.stillSeconds = 0;
    this.lastTickMs = Date.now();
    if (Capacitor.isNativePlatform()) {
      WalkTrackerNative.resumeTracking().catch(() => {});
    }
    this.saveCheckpoint();
    this.emit();
  }

  async syncFromNative() {
    if (!Capacitor.isNativePlatform()) return { active: false, openWalkRequested: false };
    try {
      const s = await WalkTrackerNative.getActiveSession();
      if (!s || !s.active) return { active: false, openWalkRequested: !!s?.openWalkRequested };

      this.stopPreviewGps();
      this.activity = s.activity || 'Walk';
      this.status = s.paused ? 'paused' : 'running';
      this.startedAt = s.startedAt || Date.now() - (s.elapsedSec || 0) * 1000;
      this.elapsedSec = Math.max(this.elapsedSec || 0, Number(s.elapsedSec || 0));
      this.distanceKm = Math.max(this.distanceKm || 0, Number(s.distanceKm || 0));
      this.elevGain = Math.max(this.elevGain || 0, Number(s.elevGain || 0));
      this.hwStepsDelta = Math.max(this.hwStepsDelta || 0, Number(s.hwStepsDelta || 0));
      if (Array.isArray(s.route) && s.route.length >= this.route.length) {
        this.route = s.route.map((pt) => [Number(pt[0]), Number(pt[1])]);
        const last = this.route[this.route.length - 1];
        if (last) {
          this.currentPos = { lat: last[0], lng: last[1], alt: 0, accuracy: 12 };
          this.lastPoint = { lat: last[0], lng: last[1], alt: 0, ts: Date.now() };
        }
      }
      // Backfill estimated steps & calories if app was closed while service tracked in background
      const stride = computeStrideMeters(this.activity, 4.8, this.heightCm);
      if (stride > 0 && this.distanceKm > 0) {
        const estFromDist = (this.distanceKm * 1000) / stride;
        if (estFromDist > this.estSteps) this.estSteps = estFromDist;
      }
      const met = computeMET(this.activity, this.elapsedSec > 10 ? (this.distanceKm / (this.elapsedSec / 3600)) : 4.5);
      const estCal = met * this.weightKg * (this.elapsedSec / 3600);
      if (estCal > this.calories) this.calories = estCal;

      this.lastTickMs = Date.now();
      this.startTimer();
      await this.attachNativeListenersOnly();
      this.saveCheckpoint();
      this.emit();
      return { active: true, openWalkRequested: !!s.openWalkRequested };
    } catch (e) {
      return { active: false, openWalkRequested: false };
    }
  }

  async attachNativeListenersOnly() {
    if (!Capacitor.isNativePlatform()) return;
    if (!this.nativeLocSub) {
      this.nativeLocSub = await WalkTrackerNative.addListener('locationUpdate', (loc) => this.onPoint(loc));
    }
    if (!this.nativeStepSub) {
      this.nativeStepSub = await WalkTrackerNative.addListener('stepUpdate', (ev) => {
        if (this.status !== 'running') return;
        if (typeof ev.steps === 'number') {
          if (ev.direct) {
            if (ev.steps > this.hwStepsDelta) this.hwStepsDelta = ev.steps;
            this.emit();
          } else {
            if (this.hwStepsBase == null) this.hwStepsBase = ev.steps;
            else if (ev.steps >= this.hwStepsBase) this.hwStepsDelta = ev.steps - this.hwStepsBase;
          }
        }
      });
    }
    if (!this.nativeStateSub) {
      this.nativeStateSub = await WalkTrackerNative.addListener('stateUpdate', (ev) => {
        if (this.status === 'idle') return;
        this.status = ev.paused ? 'paused' : 'running';
        if (typeof ev.elapsedSec === 'number' && ev.elapsedSec > this.elapsedSec) this.elapsedSec = ev.elapsedSec;
        if (typeof ev.distanceKm === 'number' && ev.distanceKm > this.distanceKm) this.distanceKm = ev.distanceKm;
        this.lastTickMs = Date.now();
        this.saveCheckpoint();
        this.emit();
      });
    }
  }

  resetMetricsToZero() {
    this.startedAt = null;
    this.elapsedSec = 0;
    this.distanceKm = 0;
    this.hwStepsBase = null;
    this.hwStepsDelta = 0;
    this.estSteps = 0;
    this.calories = 0;
    this.elevGain = 0;
    this.speedKmh = 0;
    this.route = [];
    this.splits = [];
    this.lastSplitKm = 0;
    this.lastSplitElapsed = 0;
    this.elevProfile = [];
    this.lastSampleKm = 0;
    this.stillSeconds = 0;
    this.altWindow = [];
    this.lastRefAlt = null;
    this.lastPoint = null;
  }

  async finish() {
    const snap = this.getSnapshot();
    const compactRoute = simplifyRoute(this.route);
    await this.cleanupTracking();
    this.status = 'idle';
    this.resetMetricsToZero();
    localStorage.removeItem(CHECKPOINT_KEY);
    this.emit();
    // Immediately keep live GPS + compass warm for the next walk!
    this.startPreviewGps();
    return {
      activity: snap.activity,
      started: snap.startedAt || Date.now(),
      duration: Math.max(1, snap.elapsedSec),
      distance: Math.round(snap.distanceKm * 1000) / 1000,
      steps: snap.steps,
      calories: snap.calories,
      elev_gain: snap.elevGain,
      avg_pace: snap.distanceKm >= 0.01 ? Math.round(snap.elapsedSec / snap.distanceKm) : 0,
      route: compactRoute,
      splits: snap.splits,
      elev_profile: snap.elevProfile.slice(0, 120),
    };
  }

  async discard() {
    await this.cleanupTracking();
    this.status = 'idle';
    this.resetMetricsToZero();
    localStorage.removeItem(CHECKPOINT_KEY);
    this.emit();
    this.startPreviewGps();
  }

  startTimer() {
    clearInterval(this.timerId);
    this.timerId = setInterval(() => {
      const now = Date.now();
      const prefs = getWalkPrefs();
      if (this.status === 'running') {
        const dtSec = Math.max(0, (now - this.lastTickMs) / 1000);
        this.elapsedSec += dtSec;
        if (this.speedKmh > 0.8) {
          this.stillSeconds = 0;
          const met = computeMET(this.activity, this.speedKmh);
          this.calories += met * this.weightKg * (dtSec / 3600);
        } else if (prefs.autoPause && this.elapsedSec > 15) {
          this.stillSeconds += dtSec;
          if (this.stillSeconds >= 8) {
            this.status = 'auto_paused';
            this.speedKmh = 0;
          }
        }
        if (Math.floor(this.elapsedSec) % 5 === 0) this.saveCheckpoint();
        this.emit();
      }
      this.lastTickMs = now;
    }, 1000);
  }

  async attachGps() {
    if (Capacitor.isNativePlatform()) {
      try {
        await WalkTrackerNative.requestPermissions();
        await this.attachNativeListenersOnly();
        await this.attachCompassListener();
        const posFresh = this.currentPos && Date.now() - (this.currentPos.ts || 0) < 5000 && (this.currentPos.accuracy ?? 99) <= 16;
        await WalkTrackerNative.startTracking({
          activity: this.activity,
          reset: true,
          heightCm: this.heightCm,
          initLat: posFresh ? this.currentPos.lat : undefined,
          initLng: posFresh ? this.currentPos.lng : undefined,
          initAcc: posFresh ? this.currentPos.accuracy : undefined,
        });
        return;
      } catch (e) {}
    }

    if (navigator.geolocation) {
      this.watchId = navigator.geolocation.watchPosition(
        (pos) =>
          this.onPoint({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            alt: pos.coords.altitude,
            accuracy: pos.coords.accuracy,
            speed: pos.coords.speed,
            bearing: pos.coords.heading,
            ts: pos.timestamp || Date.now(),
          }),
        () => {},
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 }
      );
    }
  }

  async cleanupTracking() {
    clearInterval(this.timerId);
    this.timerId = null;
    if (this.watchId != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    if (this.nativeLocSub) {
      try {
        await this.nativeLocSub.remove();
      } catch (e) {}
      this.nativeLocSub = null;
    }
    if (this.nativeStepSub) {
      try {
        await this.nativeStepSub.remove();
      } catch (e) {}
      this.nativeStepSub = null;
    }
    if (this.nativeStateSub) {
      try {
        await this.nativeStateSub.remove();
      } catch (e) {}
      this.nativeStateSub = null;
    }
    if (Capacitor.isNativePlatform()) {
      try {
        await WalkTrackerNative.stopTracking();
      } catch (e) {}
    }
  }

  onPoint(pt) {
    if (!pt || typeof pt.lat !== 'number' || typeof pt.lng !== 'number') return;
    const acc = typeof pt.accuracy === 'number' ? pt.accuracy : 15;
    this.accuracy = acc;
    if (acc > 65) {
      this.emit();
      return;
    }
    this.currentPos = { lat: pt.lat, lng: pt.lng, alt: pt.alt, accuracy: acc, ts: pt.ts || Date.now() };
    saveCachedPos(pt.lat, pt.lng);

    if (this.status !== 'running' && this.status !== 'auto_paused') {
      this.emit();
      return;
    }
    if (acc > 28) {
      this.emit();
      return;
    }

    const ts = pt.ts || Date.now();
    if (!this.lastPoint) {
      this.lastPoint = { lat: pt.lat, lng: pt.lng, alt: pt.alt, ts };
      if (!this.route.length) this.route.push([pt.lat, pt.lng]);
      this.emit();
      return;
    }

    const dtSec = Math.max(0.25, (ts - this.lastPoint.ts) / 1000);
    const dKm = haversineKm(this.lastPoint.lat, this.lastPoint.lng, pt.lat, pt.lng);
    const dMeters = dKm * 1000;
    const instSpeedKmh = (dKm / dtSec) * 3600;
    const maxAllowedSpeed = this.activity === 'Cycle' ? 65 : 25;
    const isPdr = pt.provider === 'pdr_fused';
    const reportedMs = typeof pt.speed === 'number' && pt.speed > 0 ? pt.speed : 0;
    // Sub-step 0.45m resolution for instant PDR footsteps & subtle weaves; strict 1.8m lock when stationary!
    const minMoveM = isPdr ? 0.45 : reportedMs >= 0.5 ? 0.55 : 1.8;

    if (dMeters < minMoveM || dMeters > 75 || (!isPdr && instSpeedKmh > maxAllowedSpeed)) {
      if (dMeters < 0.8 && dtSec > 3) this.speedKmh = 0;
      this.emit();
      return;
    }

    // Resume automatically if auto-paused and user starts moving again
    if (this.status === 'auto_paused' && instSpeedKmh > 1.2) {
      this.status = 'running';
      this.stillSeconds = 0;
      this.lastTickMs = Date.now();
    }
    if (this.status !== 'running') {
      this.emit();
      return;
    }

    this.distanceKm += dKm;
    const reportedSpeedKmh = typeof pt.speed === 'number' && pt.speed > 0 ? pt.speed * 3.6 : instSpeedKmh;
    this.speedKmh = reportedSpeedKmh * 0.65 + instSpeedKmh * 0.35;
    this.stillSeconds = 0;

    const stride = computeStrideMeters(this.activity, this.speedKmh, this.heightCm);
    if (stride > 0) this.estSteps += dMeters / stride;

    if (typeof pt.alt === 'number' && isFinite(pt.alt) && pt.alt !== 0) {
      this.altWindow.push(pt.alt);
      if (this.altWindow.length > 4) this.altWindow.shift();
      const avgAlt = this.altWindow.reduce((a, b) => a + b, 0) / this.altWindow.length;
      if (this.lastRefAlt == null) this.lastRefAlt = avgAlt;
      else {
        const diff = avgAlt - this.lastRefAlt;
        if (diff >= 2.2) {
          this.elevGain += diff;
          this.lastRefAlt = avgAlt;
        } else if (diff <= -2.2) this.lastRefAlt = avgAlt;
      }
    }

    // Record elevation/speed profile sample every ~100m
    if (this.distanceKm - this.lastSampleKm >= 0.1 && this.elevProfile.length < 120) {
      this.lastSampleKm = this.distanceKm;
      this.elevProfile.push([+this.distanceKm.toFixed(2), Math.round(pt.alt || 0), +this.speedKmh.toFixed(1)]);
    }

    // Record 1km Split + Haptic/Voice Milestone Cue!
    const completedKm = Math.floor(this.distanceKm);
    if (completedKm > this.lastSplitKm) {
      const splitSec = Math.max(1, Math.round(this.elapsedSec - this.lastSplitElapsed));
      this.splits.push({ km: completedKm, sec: splitSec });
      this.lastSplitKm = completedKm;
      this.lastSplitElapsed = this.elapsedSec;
      hapticSuccess();
      if (getWalkPrefs().voiceCue) {
        const mins = Math.floor(splitSec / 60);
        const secs = splitSec % 60;
        speakVN(`Đã hoàn thành ${completedKm} ki lô mét. Thời gian ki lô mét vừa rồi là ${mins} phút ${secs} giây.`);
      }
    }

    this.route.push([pt.lat, pt.lng]);
    this.lastPoint = { lat: pt.lat, lng: pt.lng, alt: pt.alt, ts };
    this.emit();
  }

  saveCheckpoint() {
    try {
      localStorage.setItem(
        CHECKPOINT_KEY,
        JSON.stringify({
          status: this.status,
          activity: this.activity,
          startedAt: this.startedAt,
          elapsedSec: this.elapsedSec,
          distanceKm: this.distanceKm,
          estSteps: this.estSteps,
          hwStepsDelta: this.hwStepsDelta,
          calories: this.calories,
          elevGain: this.elevGain,
          splits: this.splits,
          elevProfile: this.elevProfile,
          route: simplifyRoute(this.route),
        })
      );
    } catch (e) {}
  }

  getRecoverableSession() {
    try {
      const raw = localStorage.getItem(CHECKPOINT_KEY);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (d && d.elapsedSec > 10) return d;
    } catch (e) {}
    return null;
  }

  clearRecoverable() {
    localStorage.removeItem(CHECKPOINT_KEY);
  }
}

export const walkEngine = new WalkEngine();
