// ShareFit v2.11.0 — Studio Web Audio Cadence Metronome (SPM Step Pacer)
// 100% offline zero-asset rhythmic studio tick for walking (120-140 SPM) & running (160-180 SPM)!

class CadenceMetronome {
  constructor() {
    this.ctx = null;
    this.timerId = null;
    this.spm = 0; // 0 = OFF
    this.beat = 0;
  }

  getSpm() {
    return this.spm;
  }

  start(spm) {
    this.stop();
    const clean = Number(spm || 0);
    if (clean < 80 || clean > 210) return;
    this.spm = clean;
    this.beat = 0;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!this.ctx) this.ctx = new AC();
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      const intervalMs = Math.round(60000 / this.spm);
      this.playClick(true);
      this.timerId = setInterval(() => {
        this.beat = (this.beat + 1) % 4;
        this.playClick(this.beat === 0);
      }, intervalMs);
    } catch (e) {}
  }

  playClick(accent) {
    if (!this.ctx) return;
    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = accent ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(accent ? 1180 : 820, now);
      gain.gain.setValueAtTime(accent ? 0.16 : 0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    } catch (e) {}
  }

  stop() {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    this.spm = 0;
    this.beat = 0;
  }
}

export const cadenceAudio = new CadenceMetronome();

export const CADENCE_PRESETS = [
  { spm: 0, label: 'Tắt máy đếm nhịp', sub: 'Đi bộ / chạy tự do' },
  { spm: 120, label: '120 SPM · Đi bộ nhanh', sub: 'Nhịp ổn định đốt mỡ nhẹ nhàng' },
  { spm: 140, label: '140 SPM · Power Walk', sub: 'Đi bộ thể thao tốc độ cao' },
  { spm: 165, label: '165 SPM · Chạy bộ nhẹ', sub: 'Êm khớp, tránh chấn thương gối' },
  { spm: 180, label: '180 SPM · Chạy bền Pro', sub: 'Nhịp chuẩn vận động viên marathon' },
];
