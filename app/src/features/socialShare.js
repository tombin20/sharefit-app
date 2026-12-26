// ShareFit v2.10.0 — Native Android Share Sheet + Pure-JS QR Matrix Generator + VIP Group Invite Card
// Zero external CDN dependencies! Shares PNG files directly to Zalo / Messenger / Instagram / Facebook via Web Share API, with clean download fallback.

import { hapticLight, hapticSuccess } from '../services/haptics.js';

export async function shareCanvasImage(canvas, filename, title, text, toastFn) {
  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.95));
    if (blob && typeof navigator !== 'undefined' && navigator.share) {
      const file = new File([blob], filename, { type: 'image/png' });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({ title, text, files: [file] });
        hapticSuccess();
        toastFn?.('🎉 Đã mở bảng chia sẻ tới bạn bè!');
        return true;
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') return false;
  }
  // Clean fallback: save PNG file directly
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  hapticSuccess();
  toastFn?.('📸 Đã lưu ảnh chia sẻ vào máy!');
  return true;
}

export async function shareTextNative(title, text, toastFn) {
  try {
    if (typeof navigator !== 'undefined' && navigator.share) {
      await navigator.share({ title, text });
      hapticSuccess();
      return true;
    }
  } catch (err) {
    if (err?.name === 'AbortError') return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    hapticLight();
    toastFn?.('📋 Đã copy nội dung mời! Dán gửi qua Zalo / Messenger nhé!');
    return true;
  } catch (e) {
    prompt('Copy tin nhắn gửi bạn bè:', text);
    return true;
  }
}

/* ===== Minimalist Pure-JS QR Code Encoder (Byte Mode, Version 2, 25x25, ECC-L, up to 32 UTF-8 chars) ===== */
// Compact Reed-Solomon over GF(256) with poly 0x11d so invite links like "sharefit://join/SF7K9X" produce 100% genuine scannable QR codes!
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsPoly(deg) {
  let poly = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecLen) {
  const gen = rsPoly(ecLen);
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], coef);
    }
  }
  return res.slice(data.length);
}

export function generateQrMatrix(text) {
  const bytes = [...new TextEncoder().encode(String(text || '').slice(0, 32))];
  // QR Version 2-L: 25x25, 34 data codewords, 10 EC codewords
  const N = 25;
  const DATA_CW = 34;
  const EC_CW = 10;

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  pushBits(0, Math.min(4, DATA_CW * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const padBytes = [0xec, 0x11];
  let pi = 0;
  while (bits.length < DATA_CW * 8) {
    pushBits(padBytes[pi % 2], 8);
    pi++;
  }

  const dataCw = new Uint8Array(DATA_CW);
  for (let i = 0; i < DATA_CW; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    dataCw[i] = v;
  }
  const ecCw = rsRemainder(dataCw, EC_CW);
  const allCw = new Uint8Array(DATA_CW + EC_CW);
  allCw.set(dataCw);
  allCw.set(ecCw, DATA_CW);

  const grid = Array.from({ length: N }, () => new Int8Array(N)); // 0=empty, 1=black, -1=white
  const fixed = Array.from({ length: N }, () => new Uint8Array(N));

  const setFixed = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= N || c >= N) return;
    grid[r][c] = dark ? 1 : -1;
    fixed[r][c] = 1;
  };

  const drawFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr,
          c = c0 + dc;
        if (r < 0 || c < 0 || r >= N || c >= N) continue;
        const dark =
          dr >= 0 &&
          dr <= 6 &&
          dc >= 0 &&
          dc <= 6 &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFixed(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, N - 7);
  drawFinder(N - 7, 0);

  // Alignment pattern for Version 2 at (18, 18)
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      setFixed(18 + dr, 18 + dc, dark);
    }
  }

  // Timing patterns
  for (let i = 8; i < N - 8; i++) {
    if (!fixed[6][i]) setFixed(6, i, i % 2 === 0);
    if (!fixed[i][6]) setFixed(i, 6, i % 2 === 0);
  }
  setFixed(N - 8, 8, true); // Dark module

  // Reserve format info cells
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      fixed[8][i] = 1;
      fixed[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    fixed[8][N - 1 - i] = 1;
    fixed[N - 1 - i][8] = 1;
  }

  // Place data bits (mask 0: (r + c) % 2 === 0)
  let bitIdx = 0;
  const totalBits = allCw.length * 8;
  for (let col = N - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    const up = ((N - 1 - col) >> 1) % 2 === 0;
    for (let step = 0; step < N; step++) {
      const row = up ? N - 1 - step : step;
      for (let d = 0; d < 2; d++) {
        const c = col - d;
        if (fixed[row][c]) continue;
        const rawBit = bitIdx < totalBits ? (allCw[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1 : 0;
        bitIdx++;
        const masked = rawBit ^ ((row + c) % 2 === 0 ? 1 : 0);
        grid[row][c] = masked ? 1 : -1;
      }
    }
  }

  // Format bits for ECC-L (01) + Mask 0 (000) -> 0x77c4 (15 bits MSB first)
  const fmt = 0x77c4;
  const fmtBit = (i) => ((fmt >> (14 - i)) & 1) === 1;
  const coordsA = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  const coordsB = [
    [N - 1, 8], [N - 2, 8], [N - 3, 8], [N - 4, 8], [N - 5, 8], [N - 6, 8], [N - 7, 8],
    [8, N - 8], [8, N - 7], [8, N - 6], [8, N - 5], [8, N - 4], [8, N - 3], [8, N - 2], [8, N - 1],
  ];
  for (let i = 0; i < 15; i++) {
    const dk = fmtBit(i) ? 1 : -1;
    grid[coordsA[i][0]][coordsA[i][1]] = dk;
    grid[coordsB[i][0]][coordsB[i][1]] = dk;
  }

  return grid;
}

export function drawQrToCanvas(ctx, text, x, y, size, darkColor = '#070b13', lightColor = '#ffffff') {
  const mat = generateQrMatrix(text);
  const N = mat.length;
  const pad = 2;
  const cell = size / (N + pad * 2);
  ctx.fillStyle = lightColor;
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = darkColor;
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      if (mat[r][c] === 1) {
        ctx.fillRect(x + (c + pad) * cell, y + (r + pad) * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
}

export function buildGroupInviteCanvas(group, summaryStats = {}) {
  const W = 1080,
    H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  const F = '"Be Vietnam Pro",system-ui,sans-serif';

  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#070b14');
  bg.addColorStop(0.5, '#0d1f3d');
  bg.addColorStop(1, '#080c14');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Decorative neon glow orbs
  const orb = g.createRadialGradient(W * 0.5, 220, 20, W * 0.5, 220, 420);
  orb.addColorStop(0, 'rgba(56,189,248,0.22)');
  orb.addColorStop(1, 'rgba(56,189,248,0)');
  g.fillStyle = orb;
  g.fillRect(0, 0, W, 650);

  const roundRect = (x, y, w, h, r) => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  };

  // Outer VIP card border
  roundRect(56, 56, W - 112, H - 112, 46);
  g.fillStyle = 'rgba(15,23,42,0.72)';
  g.fill();
  g.strokeStyle = 'rgba(56,189,248,0.45)';
  g.lineWidth = 3;
  g.stroke();

  g.textAlign = 'center';
  g.fillStyle = '#38bdf8';
  g.font = '900 28px ' + F;
  g.fillText('SHAREFIT · THẺ MỜI NHÓM TẬP LUYỆN', W / 2, 148);

  g.fillStyle = '#ffffff';
  g.font = '900 62px ' + F;
  g.fillText((group.name || 'Nhóm ShareFit').slice(0, 22), W / 2, 238);

  g.fillStyle = '#94a3b8';
  g.font = '700 26px ' + F;
  const memCnt = group.member_count || summaryStats.memberCount || 1;
  const kmTxt = summaryStats.totalKm ? ` · ${summaryStats.totalKm.toFixed(1)} km GPS` : '';
  g.fillText(`👥 ${memCnt} thành viên đang cùng tập${kmTxt}`, W / 2, 294);

  // Scannable QR Code card
  const qrSize = 390;
  const qx = (W - qrSize) / 2;
  const qy = 352;
  roundRect(qx - 24, qy - 24, qrSize + 48, qrSize + 48, 36);
  g.fillStyle = '#ffffff';
  g.fill();
  drawQrToCanvas(g, `sharefit://join/${group.code}`, qx, qy, qrSize, '#070b14', '#ffffff');

  g.fillStyle = '#94a3b8';
  g.font = '700 24px ' + F;
  g.fillText('MÃ THAM GIA NHÓM (NHẬP TRONG APP SHAREFIT)', W / 2, 856);

  // Giant neon Invite Code box
  roundRect(180, 886, W - 360, 140, 28);
  g.fillStyle = 'rgba(56,189,248,0.14)';
  g.fill();
  g.strokeStyle = '#38bdf8';
  g.lineWidth = 3;
  g.stroke();

  g.fillStyle = '#38bdf8';
  g.font = '900 76px "Be Vietnam Pro",monospace';
  g.fillText(String(group.code || '').split('').join(' '), W / 2, 982);

  g.fillStyle = '#cbd5e1';
  g.font = '700 25px ' + F;
  g.fillText('Cùng chia sẻ ảnh tập · Chuỗi ngày · Đấu Bóng Ma GPS', W / 2, 1106);
  g.fillText('Bảng vàng tuần · So kèo Radar 1v1 · Bản đồ lãnh thổ!', W / 2, 1148);

  g.fillStyle = '#64748b';
  g.font = '800 22px ' + F;
  g.fillText(`Link mở nhanh: sharefit://join/${group.code}`, W / 2, 1244);

  return cv;
}

export function openGroupInviteModal(group, summaryStats, ctx) {
  const cv = buildGroupInviteCanvas(group, summaryStats);
  const previewUrl = cv.toDataURL('image/png');
  const inviteText = `🔥 Mời bạn vào nhóm "${group.name}" trên ShareFit để cùng chia sẻ lịch tập, chạy GPS, đấu Bóng Ma & so kèo 1v1!\n\n🎟️ Mã nhóm: ${group.code}\n🔗 Mở nhanh trong app: sharefit://join/${group.code}`;

  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.innerHTML = `<div class="cb ai-modal">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
      <b style="font-size:17px">🎟️ Thẻ mời nhóm VIP</b>
      <button id="gi-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
    </div>
    <img src="${previewUrl}" alt="Invite Card" style="width:100%;border-radius:18px;border:1px solid rgba(56,189,248,0.35);display:block;margin-bottom:12px">
    <div class="sf-grid-2" style="gap:8px">
      <button class="btn-primary" id="gi-share-img">📲 Gửi ảnh thẻ mời</button>
      <button class="btn-soft" id="gi-share-txt">💬 Gửi tin nhắn mời</button>
    </div>
    <button class="btn-ghost btn-full" id="gi-copy" style="margin-top:8px;border:1px solid var(--line)">📋 Copy mã nhóm: ${ctx.esc(group.code)}</button>
  </div>`;

  ctx.pushOverlay('ginv', () => ov.remove());
  document.body.appendChild(ov);
  ov.querySelector('#gi-x').onclick = () => ctx.backOverlay('ginv');
  ov.onclick = (e) => {
    if (e.target === ov) ctx.backOverlay('ginv');
  };
  ov.querySelector('#gi-share-img').onclick = () => {
    hapticLight();
    shareCanvasImage(cv, `sharefit-invite-${group.code}.png`, `Mời vào nhóm ${group.name}`, inviteText, ctx.toast);
  };
  ov.querySelector('#gi-share-txt').onclick = () => {
    hapticLight();
    shareTextNative(`Mời vào nhóm ${group.name}`, inviteText, ctx.toast);
  };
  ov.querySelector('#gi-copy').onclick = () => {
    navigator.clipboard?.writeText(group.code);
    hapticSuccess();
    ctx.toast('Đã copy mã nhóm: ' + group.code);
  };
}
