// Shareable High-Res Story Card PNG Generator (Posts & Unlocked Badges)
import { rr } from './charts.js';

function loadImageSafe(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function deliverCanvasPng(canvas, filename, shareTitle, toast) {
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) return;
  try {
    const file = new File([blob], filename, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ title: shareTitle, files: [file] });
      return;
    }
  } catch (e) {}
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast?.('Đã lưu thẻ ảnh PNG về máy! 📤');
}

export async function sharePostCardPng(post, user, streakCur, firstImgUrl, toast) {
  const W = 1080;
  const H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');

  // Dark navy + neon blue background
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070b13');
  bg.addColorStop(0.55, '#0c1c36');
  bg.addColorStop(1, '#081020');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Top radial glow
  const glow = g.createRadialGradient(W * 0.82, 160, 20, W * 0.82, 160, 420);
  glow.addColorStop(0, 'rgba(56,189,248,0.28)');
  glow.addColorStop(1, 'rgba(56,189,248,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  // Header brand
  g.fillStyle = '#38bdf8';
  g.font = '800 34px system-ui, sans-serif';
  g.fillText('SHAREFIT', 64, 96);
  g.fillStyle = '#94a3b8';
  g.font = '600 28px system-ui, sans-serif';
  g.textAlign = 'right';
  g.fillText((post.date || '').split('-').reverse().join('/'), W - 64, 96);
  g.textAlign = 'left';

  // Photo box
  const img = await loadImageSafe(firstImgUrl);
  const px = 64,
    py = 136,
    pw = W - 128,
    ph = 660;
  g.save();
  rr(g, px, py, pw, ph, 36);
  g.clip();
  if (img) {
    const sc = Math.max(pw / img.width, ph / img.height);
    const dw = img.width * sc,
      dh = img.height * sc;
    g.drawImage(img, px + (pw - dw) / 2, py + (ph - dh) / 2, dw, dh);
  } else {
    g.fillStyle = '#111b2e';
    g.fillRect(px, py, pw, ph);
  }
  const ov = g.createLinearGradient(0, py + ph - 180, 0, py + ph);
  ov.addColorStop(0, 'rgba(7,11,19,0)');
  ov.addColorStop(1, 'rgba(7,11,19,0.85)');
  g.fillStyle = ov;
  g.fillRect(px, py + ph - 180, pw, 180);
  g.restore();

  // Photo border
  g.strokeStyle = 'rgba(56,189,248,0.35)';
  g.lineWidth = 3;
  rr(g, px, py, pw, ph, 36);
  g.stroke();

  // User + Streak pill
  g.fillStyle = '#ffffff';
  g.font = '900 44px system-ui, sans-serif';
  g.fillText((user?.name || 'ShareFit').slice(0, 22), 64, 868);

  const pillTxt = `🔥 Chuỗi ${streakCur || 0} ngày`;
  g.font = '800 28px system-ui, sans-serif';
  const tw = g.measureText(pillTxt).width + 44;
  g.fillStyle = 'rgba(56,189,248,0.18)';
  rr(g, W - 64 - tw, 824, tw, 56, 28);
  g.fill();
  g.fillStyle = '#7dd3fc';
  g.fillText(pillTxt, W - 64 - tw + 22, 862);

  // Title + note
  g.fillStyle = '#f1f5f9';
  g.font = '800 36px system-ui, sans-serif';
  g.fillText((post.title || 'Hoàn thành buổi tập hôm nay!').slice(0, 42), 64, 938);

  // Gym workout breakdown or stats
  let list = [];
  try {
    list = post.workout_json ? JSON.parse(post.workout_json) : [];
  } catch (e) {}

  let yCur = 990;
  if (Array.isArray(list) && list.length) {
    const vol = list.reduce((s, x) => s + (x.sets || 1) * (x.reps || 1) * (x.kg || 0), 0);
    g.fillStyle = 'rgba(17,24,38,0.92)';
    rr(g, 64, yCur, W - 128, Math.min(240, 68 + list.slice(0, 3).length * 52), 28);
    g.fill();
    g.strokeStyle = 'rgba(56,189,248,0.28)';
    g.lineWidth = 2;
    g.stroke();

    g.fillStyle = '#38bdf8';
    g.font = '800 24px system-ui, sans-serif';
    g.fillText(`🏋️ ${list.length} BÀI TẬP GYM`, 94, yCur + 44);
    if (vol > 0) {
      g.fillStyle = '#34d399';
      g.textAlign = 'right';
      g.fillText(`${Math.round(vol).toLocaleString('vi-VN')} kg Vol`, W - 94, yCur + 44);
      g.textAlign = 'left';
    }
    list.slice(0, 3).forEach((ex, i) => {
      const ry = yCur + 94 + i * 50;
      g.fillStyle = '#cbd5e1';
      g.font = '600 26px system-ui, sans-serif';
      g.fillText(String(ex.name || '').slice(0, 32), 94, ry);
      g.fillStyle = '#ffffff';
      g.font = '800 26px system-ui, sans-serif';
      g.textAlign = 'right';
      g.fillText(`${ex.sets}×${ex.reps}${ex.kg > 0 ? ` · ${ex.kg}kg` : ''}`, W - 94, ry);
      g.textAlign = 'left';
    });
  } else if (post.note) {
    g.fillStyle = '#cbd5e1';
    g.font = '500 30px system-ui, sans-serif';
    g.fillText(String(post.note).slice(0, 56), 64, yCur + 40);
  }

  // Footer
  g.fillStyle = '#64748b';
  g.font = '700 24px system-ui, sans-serif';
  g.fillText(post.weight ? `⚖️ ${post.weight} kg${post.height ? ` · ${post.height} cm` : ''}` : 'ShareFit · Cùng nhau giữ lịch tập', 64, H - 54);
  g.textAlign = 'right';
  g.fillStyle = '#38bdf8';
  g.fillText('ShareFit App', W - 64, H - 54);

  await deliverCanvasPng(c, `sharefit-post-${post.date || 'today'}.png`, post.title || 'ShareFit Workout', toast);
}

export async function shareBadgeCardPng(badge, user, toast) {
  const W = 1080;
  const H = 1080;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');

  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070c16');
  bg.addColorStop(1, '#0f2547');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  const glow = g.createRadialGradient(W / 2, 410, 40, W / 2, 410, 360);
  glow.addColorStop(0, `${badge.color || '#38bdf8'}44`);
  glow.addColorStop(1, 'transparent');
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  g.textAlign = 'center';
  g.fillStyle = '#38bdf8';
  g.font = '800 30px system-ui, sans-serif';
  g.fillText('THÀNH TÍCH SHAREFIT', W / 2, 118);

  g.font = '190px system-ui, sans-serif';
  g.fillText(badge.ic || '🏆', W / 2, 465);

  g.fillStyle = '#ffffff';
  g.font = '900 62px system-ui, sans-serif';
  g.fillText(badge.name || 'Huy hiệu', W / 2, 600);

  g.fillStyle = '#cbd5e1';
  g.font = '600 34px system-ui, sans-serif';
  g.fillText(badge.desc || '', W / 2, 668);

  g.fillStyle = badge.unlocked ? '#34d399' : '#38bdf8';
  g.font = '800 34px system-ui, sans-serif';
  g.fillText(badge.unlocked ? `✓ ${user?.name || 'Bạn'} đã mở khoá danh hiệu này!` : `Tiến độ: ${badge.prog}/${badge.target} ${badge.unit || ''}`, W / 2, 780);

  g.fillStyle = '#64748b';
  g.font = '700 26px system-ui, sans-serif';
  g.fillText('ShareFit · Theo dõi tập luyện & Đi bộ GPS', W / 2, H - 72);

  await deliverCanvasPng(c, `sharefit-badge-${badge.id}.png`, `Huy hiệu ShareFit: ${badge.name}`, toast);
}
