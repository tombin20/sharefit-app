// ShareFit v2.11.0 — Progress Photo Fitness Watermark Stamper (Date · Streak · Weight · ShareFit Glass Badge)
// Renders a crisp dark glass badge onto the bottom-left corner of uploaded workout photos when enabled!

export async function stampFitnessWatermark(file, { date, streak, weight, userName }) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const W = Math.max(320, Math.round(img.width * scale));
      const H = Math.max(320, Math.round(img.height * scale));
      const cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      const g = cv.getContext('2d');
      g.drawImage(img, 0, 0, W, H);

      const pad = Math.round(W * 0.036);
      const pillH = Math.round(Math.max(72, W * 0.11));
      const pillW = Math.round(Math.min(W - pad * 2, Math.max(300, W * 0.64)));
      const x = pad;
      const y = H - pillH - pad;
      const r = Math.round(pillH * 0.24);

      g.save();
      g.beginPath();
      g.moveTo(x + r, y);
      g.arcTo(x + pillW, y, x + pillW, y + pillH, r);
      g.arcTo(x + pillW, y + pillH, x, y + pillH, r);
      g.arcTo(x, y + pillH, x, y, r);
      g.arcTo(x, y, x + pillW, y, r);
      g.closePath();
      g.fillStyle = 'rgba(8, 12, 20, 0.78)';
      g.fill();
      g.strokeStyle = 'rgba(56, 189, 248, 0.65)';
      g.lineWidth = Math.max(2, Math.round(W * 0.0025));
      g.stroke();

      const F = '"Be Vietnam Pro",system-ui,sans-serif';
      const titleSz = Math.round(pillH * 0.26);
      const subSz = Math.round(pillH * 0.24);
      const dStr = (date || '').split('-').reverse().join('/');
      g.fillStyle = '#38bdf8';
      g.font = `900 ${titleSz}px ${F}`;
      g.fillText(`SHAREFIT · ${dStr}`, x + Math.round(pillH * 0.24), y + Math.round(pillH * 0.42));

      const parts = [];
      if (streak > 0) parts.push(`🔥 Chuỗi ${streak} ngày`);
      if (weight > 0) parts.push(`⚖️ ${weight} kg`);
      if (userName) parts.push(String(userName).slice(0, 14));
      g.fillStyle = '#f8fafc';
      g.font = `800 ${subSz}px ${F}`;
      g.fillText(parts.join(' · ') || 'Check-in tập luyện', x + Math.round(pillH * 0.24), y + Math.round(pillH * 0.78));
      g.restore();

      cv.toBlob(
        (blob) => {
          if (!blob) return resolve(file);
          resolve(new File([blob], file.name.replace(/\.[^.]+$/, '') + '-sf.webp', { type: 'image/webp' }));
        },
        'image/webp',
        0.88
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

// Day-of-Week Workout Rhythm & Golden Hour Analyzer (for Profile tab!)
export function renderWeeklyRhythmHtml(data, uid) {
  const counts = [0, 0, 0, 0, 0, 0, 0]; // T2..CN
  const labels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
  const hours = { morning: 0, afternoon: 0, evening: 0 };

  const seenDays = new Set();
  for (const p of data.posts || []) {
    if (p.user_id !== uid) continue;
    const key = 'p-' + p.date;
    if (!seenDays.has(key)) {
      seenDays.add(key);
      const d = new Date(p.date + 'T00:00:00Z');
      const idx = (d.getUTCDay() + 6) % 7;
      counts[idx]++;
    }
    const h = new Date((p.created || Date.now()) + 7 * 36e5).getUTCHours();
    if (h < 12) hours.morning++;
    else if (h < 18) hours.afternoon++;
    else hours.evening++;
  }
  for (const w of data.walks || []) {
    if (w.user_id !== uid) continue;
    const key = 'w-' + w.date;
    if (!seenDays.has(key)) {
      seenDays.add(key);
      const d = new Date(w.date + 'T00:00:00Z');
      const idx = (d.getUTCDay() + 6) % 7;
      counts[idx]++;
    }
    const h = new Date((w.started || w.created || Date.now()) + 7 * 36e5).getUTCHours();
    if (h < 12) hours.morning++;
    else if (h < 18) hours.afternoon++;
    else hours.evening++;
  }

  const maxC = Math.max(1, ...counts);
  const total = counts.reduce((s, v) => s + v, 0);
  const bestIdx = counts.indexOf(Math.max(...counts));
  const bestTime =
    hours.morning >= hours.afternoon && hours.morning >= hours.evening
      ? '🌅 Sáng sớm (5h–12h)'
      : hours.afternoon >= hours.evening
        ? '☀️ Buổi chiều (12h–18h)'
        : '🌙 Buổi tối (18h–24h)';

  return `<div class="sf-card">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
      <div>
        <b style="font-size:14.5px">📊 Nhịp tập theo thứ trong tuần</b>
        <div class="t-muted t-xs">${total ? `Ngày sung nhất: ${labels[bestIdx]} · Giờ vàng: ${bestTime}` : 'Hãy tập thêm để phân tích nhịp sinh học của bạn'}</div>
      </div>
    </div>
    <div class="rhythm-bars">
      ${counts
        .map((c, i) => {
          const pct = Math.max(10, Math.round((c / maxC) * 100));
          const isBest = c > 0 && i === bestIdx;
          return `<div class="rhythm-col">
            <span class="rhythm-n">${c || ''}</span>
            <div class="rhythm-track"><div class="rhythm-fill ${isBest ? 'best' : ''}" style="height:${pct}%"></div></div>
            <b>${labels[i]}</b>
          </div>`;
        })
        .join('')}
    </div>
  </div>`;
}
