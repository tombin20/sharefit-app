// ShareFit v2.9.0 — AI Fitness Coach & Sports Science Lab
// Banister Impulse-Response Model (CTL Fitness 42d / ATL Fatigue 7d / TSB Form)
// + Linear Regression Weight Goal Forecast + Smart Daily Mission + Interactive Vietnamese AI Coach!

import { formatKm, formatPace } from '../services/walkEngine.js';
import { hapticLight } from '../services/haptics.js';

const DAY_MS = 86400000;

function dateStrOffset(baseDateStr, deltaDays) {
  const ms = Date.parse(baseDateStr + 'T00:00:00Z') + deltaDays * DAY_MS;
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function parseWorkout(p) {
  try {
    const w = typeof p.workout_json === 'string' ? JSON.parse(p.workout_json) : p.workout_json;
    return Array.isArray(w) ? w : [];
  } catch (e) {
    return [];
  }
}

// Compute Banister Fitness (CTL), Fatigue (ATL), and Form (TSB) over last 42 days!
export function computeTrainingMetrics(data, uid) {
  const today = data.today || new Date().toISOString().slice(0, 10);
  const myWalks = (data.walks || []).filter((w) => w.user_id === uid);
  const myPosts = (data.posts || []).filter((p) => p.user_id === uid);
  const myLogs = (data.logs || []).filter((l) => l.user_id === uid).sort((a, b) => (a.date < b.date ? -1 : 1));
  const goals = data.goals || {};
  const checkins = data.checkins || [];
  const todayCheckin = checkins.find((c) => c.date === today);

  // Build daily training load (TRIMP-inspired 0..160)
  const loadByDay = {};
  for (const w of myWalks) {
    const km = Number(w.distance || 0);
    const mins = Number(w.duration || 0) / 60;
    const actMult = w.activity === 'Run' ? 1.55 : w.activity === 'Hike' ? 1.3 : w.activity === 'Cycle' ? 0.85 : 1.0;
    const load = Math.min(130, (km * 11 + mins * 0.65) * actMult);
    loadByDay[w.date] = (loadByDay[w.date] || 0) + load;
  }
  for (const p of myPosts) {
    const exs = parseWorkout(p);
    let gymLoad = 28; // baseline workout check-in
    if (exs.length) {
      const sets = exs.reduce((s, e) => s + (Array.isArray(e.sets) ? e.sets.length : Number(e.sets || 3)), 0);
      gymLoad = Math.min(115, 22 + sets * 4.2);
    }
    loadByDay[p.date] = (loadByDay[p.date] || 0) + gymLoad;
  }

  let ctl = 12; // gentle baseline so fresh users don't start at pure 0
  let atl = 12;
  const series = []; // last 28 days for SVG chart
  const kCtl = 2 / (42 + 1);
  const kAtl = 2 / (7 + 1);

  for (let i = -41; i <= 0; i++) {
    const dt = dateStrOffset(today, i);
    const load = loadByDay[dt] || 0;
    ctl = ctl + (load - ctl) * kCtl;
    atl = atl + (load - atl) * kAtl;
    const tsb = ctl - atl;
    if (i >= -27) {
      series.push({ date: dt, load: Math.round(load), ctl: +ctl.toFixed(1), atl: +atl.toFixed(1), tsb: +tsb.toFixed(1) });
    }
  }

  const latest = series[series.length - 1] || { ctl: 12, atl: 12, tsb: 0, load: 0 };
  const load7d = series.slice(-7).reduce((s, x) => s + x.load, 0);
  const prev7d = series.slice(-14, -7).reduce((s, x) => s + x.load, 0);
  const loadDeltaPct = prev7d > 5 ? Math.round(((load7d - prev7d) / prev7d) * 100) : 0;

  // Readiness composite (0-100) combining Form (TSB) + Checkin if present
  let readiness = Math.round(Math.max(25, Math.min(98, 72 + latest.tsb * 1.4)));
  if (todayCheckin) {
    const cScore = Math.round(((Number(todayCheckin.sleep || 3) + Number(todayCheckin.energy || 3) + (6 - Number(todayCheckin.soreness || 2))) / 15) * 100);
    readiness = Math.round(readiness * 0.45 + cScore * 0.55);
  }

  // Classify training status
  let zone = { label: 'Sẵn sàng bứt phá', color: '#38bdf8', badge: '⚡ READY', advice: 'Thể lực cân bằng. Phù hợp tập nặng hoặc phá kỷ lục đi bộ/chạy bộ hôm nay!' };
  if (latest.tsb <= -16 || readiness < 48) {
    zone = { label: 'Quá tải nhẹ · Cần hồi phục', color: '#fb7185', badge: '🧘 RECOVERY', advice: 'Độ mệt mỏi (ATL) đang cao hơn nền thể lực. Hôm nay chỉ nên đi bộ thư giãn 20–30p & giãn cơ.' };
  } else if (latest.tsb >= 8 && latest.ctl >= 20) {
    zone = { label: 'Đỉnh cao phong độ', color: '#34d399', badge: '🔥 PEAK FORM', advice: 'Nền thể lực cao và cơ thể hoàn toàn sung mãn! Thời điểm vàng để thử thách mốc km mới.' };
  } else if (latest.tsb < -5) {
    zone = { label: 'Đang tăng tiến tối ưu', color: '#a78bfa', badge: '📈 PRODUCTIVE', advice: 'Bạn đang tích luỹ tải tập rất tốt. Nhớ uống đủ nước & ngủ đủ giấc để chuyển hoá thành sức mạnh.' };
  } else if (load7d < 25) {
    zone = { label: 'Khởi động lại nhịp tập', color: '#fbbf24', badge: '🚀 WARM UP', advice: 'Tuần này bạn chưa vận động nhiều. Một buổi đi bộ 2 km hoặc tập Gym 30 phút sẽ kích hoạt lại đà chuỗi!' };
  }

  // Linear regression weight-goal ETA (over last 30 days of logs)
  let weightForecast = null;
  const recentLogs = myLogs.filter((l) => l.weight > 25 && l.weight < 250).slice(-14);
  const targetW = Number(goals.target_weight || 0);
  if (recentLogs.length >= 2) {
    const t0 = Date.parse(recentLogs[0].date + 'T00:00:00Z') / DAY_MS;
    const pts = recentLogs.map((l) => ({ x: Date.parse(l.date + 'T00:00:00Z') / DAY_MS - t0, y: Number(l.weight) }));
    const n = pts.length;
    const sumX = pts.reduce((s, p) => s + p.x, 0);
    const sumY = pts.reduce((s, p) => s + p.y, 0);
    const sumXY = pts.reduce((s, p) => s + p.x * p.y, 0);
    const sumXX = pts.reduce((s, p) => s + p.x * p.x, 0);
    const denom = n * sumXX - sumX * sumX;
    const slopePerDay = denom > 0.01 ? (n * sumXY - sumX * sumY) / denom : 0;
    const kgPerWeek = +(slopePerDay * 7).toFixed(2);
    const curW = recentLogs[recentLogs.length - 1].weight;
    let etaDate = null;
    let daysLeft = null;
    if (targetW > 25 && Math.abs(targetW - curW) >= 0.2) {
      const movingToward = (targetW < curW && slopePerDay < -0.01) || (targetW > curW && slopePerDay > 0.01);
      if (movingToward) {
        daysLeft = Math.min(365, Math.round(Math.abs((targetW - curW) / slopePerDay)));
        etaDate = dateStrOffset(today, daysLeft);
      }
    }
    weightForecast = { curW, targetW, kgPerWeek, etaDate, daysLeft };
  }

  // Walk stats (last 30d)
  const w30 = myWalks.filter((w) => w.date >= dateStrOffset(today, -30));
  const avgWalkKm = w30.length ? w30.reduce((s, w) => s + Number(w.distance || 0), 0) / w30.length : 0;
  const paces = w30.map((w) => Number(w.avg_pace || 0)).filter((p) => p > 180 && p < 1800);
  const bestPace = paces.length ? Math.min(...paces) : 0;
  const avgPace = paces.length ? Math.round(paces.reduce((s, v) => s + v, 0) / paces.length) : 0;

  // Smart Daily Mission
  const todayWalkKm = myWalks.filter((w) => w.date === today).reduce((s, w) => s + Number(w.distance || 0), 0);
  const todayPosted = myPosts.some((p) => p.date === today);
  let mission = {
    title: 'Đi bộ nhanh 3,0 km hoặc Gym 40 phút',
    cta: 'walk',
    ctaLabel: 'Mở Đi bộ GPS',
  };
  if (todayWalkKm >= 2 || todayPosted) {
    mission = {
      title: 'Tuyệt vời! Hôm nay bạn đã hoàn thành buổi tập — nhớ uống đủ nước & giãn cơ 5 phút.',
      cta: 'recovery',
      ctaLabel: '🧘 Giãn cơ 5p',
    };
  } else if (latest.tsb <= -16 || readiness < 48) {
    mission = {
      title: 'Đi bộ hồi phục nhẹ 1,5 km + Thở Box Breathing 5 phút để nạp lại năng lượng.',
      cta: 'recovery',
      ctaLabel: '🧘 Phục hồi ngay',
    };
  } else if (avgWalkKm > 0) {
    const recKm = Math.max(1.5, Math.min(10, +(avgWalkKm * 1.1).toFixed(1)));
    mission = {
      title: `Thử thách hôm nay: Đi bộ ${formatKm(recKm, 1)} km${bestPace ? ` (mục tiêu pace ${formatPace(Math.round(bestPace * 1.05))})` : ''}.`,
      cta: 'walk',
      ctaLabel: '🏃 Bắt đầu ngay',
    };
  }

  return {
    ctl: latest.ctl,
    atl: latest.atl,
    tsb: latest.tsb,
    readiness,
    load7d: Math.round(load7d),
    loadDeltaPct,
    zone,
    series,
    weightForecast,
    avgWalkKm,
    bestPace,
    avgPace,
    mission,
  };
}

// Compact gleaming AI Coach banner card on Home Tab
export function renderAiCoachHomeCard(data, uid) {
  const m = computeTrainingMetrics(data, uid);
  return `<div class="ai-home-card" id="open-ai-coach">
    <div class="ai-home-top">
      <div class="ai-pill">🧠 AI COACH · ${m.zone.badge}</div>
      <span class="ai-score" style="color:${m.zone.color}">${m.readiness}% Sẵn sàng</span>
    </div>
    <div class="ai-home-title">${m.mission.title}</div>
    <div class="ai-home-foot">
      <span>Thể lực <b>${Math.round(m.ctl)}</b> · Mệt mỏi <b>${Math.round(m.atl)}</b> · Phong độ <b style="color:${m.zone.color}">${m.tsb >= 0 ? '+' : ''}${Math.round(m.tsb)}</b></span>
      <span style="color:var(--blue);font-weight:800">Phân tích ›</span>
    </div>
  </div>`;
}

function renderFitnessFormSvg(series) {
  const W = 330,
    H = 124;
  const maxV = Math.max(30, ...series.map((s) => Math.max(s.ctl, s.atl)));
  const toX = (i) => 8 + (i / Math.max(1, series.length - 1)) * (W - 16);
  const toY = (v) => H - 18 - (Math.max(0, v) / maxV) * (H - 32);

  const ctlPts = series.map((s, i) => `${toX(i).toFixed(1)},${toY(s.ctl).toFixed(1)}`).join(' ');
  const atlPts = series.map((s, i) => `${toX(i).toFixed(1)},${toY(s.atl).toFixed(1)}`).join(' ');
  const ctlArea = `8,${H - 18} ${ctlPts} ${W - 8},${H - 18}`;
  const last = series[series.length - 1];

  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">
    <defs>
      <linearGradient id="ctlGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#38bdf8" stop-opacity="0.34"/>
        <stop offset="1" stop-color="#38bdf8" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <line x1="8" y1="${H - 18}" x2="${W - 8}" y2="${H - 18}" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>
    <line x1="8" y1="${H / 2}" x2="${W - 8}" y2="${H / 2}" stroke="rgba(148,163,184,0.12)" stroke-dasharray="3 3" stroke-width="1"/>
    <polygon points="${ctlArea}" fill="url(#ctlGrad)"/>
    <polyline points="${atlPts}" fill="none" stroke="#a78bfa" stroke-width="2.1" stroke-dasharray="4 3" stroke-linejoin="round"/>
    <polyline points="${ctlPts}" fill="none" stroke="#38bdf8" stroke-width="2.8" stroke-linejoin="round"/>
    <circle cx="${toX(series.length - 1).toFixed(1)}" cy="${toY(last.ctl).toFixed(1)}" r="4.2" fill="#38bdf8" stroke="#fff" stroke-width="1.8"/>
    <circle cx="${toX(series.length - 1).toFixed(1)}" cy="${toY(last.atl).toFixed(1)}" r="3.6" fill="#a78bfa" stroke="#fff" stroke-width="1.5"/>
    <text x="8" y="${H - 4}" fill="#7f93b0" font-size="9.5" font-weight="700">28 ngày trước</text>
    <text x="${W - 8}" y="${H - 4}" text-anchor="end" fill="#7f93b0" font-size="9.5" font-weight="700">Hôm nay</text>
  </svg>`;
}

function answerCoachQuestion(q, m, data, uid, stats) {
  const low = (q || '').toLowerCase();
  const goals = data.goals || {};
  const waterToday = (data.water || []).find((w) => w.date === data.today)?.ml || 0;
  const waterGoal = goals.daily_water || 2000;

  if (low.includes('cân') || low.includes('mục tiêu') || low.includes('giảm') || low.includes('tăng cân')) {
    if (!m.weightForecast) {
      return '📉 Bạn cần ít nhất <b>2 lần ghi cân nặng</b> trong tab Cơ thể để AI tính tốc độ thay đổi (kg/tuần) và dự đoán ngày chạm đích chính xác nhé!';
    }
    const wf = m.weightForecast;
    const trendTxt = wf.kgPerWeek < -0.05 ? `giảm <b>${Math.abs(wf.kgPerWeek)} kg/tuần</b>` : wf.kgPerWeek > 0.05 ? `tăng <b>+${wf.kgPerWeek} kg/tuần</b>` : '<b>đang đi ngang (giữ cân)</b>';
    let etaTxt = '';
    if (wf.targetW > 0) {
      if (wf.etaDate) etaTxt = `<br>🎯 Với tốc độ này, dự kiến bạn sẽ chạm mốc <b>${wf.targetW} kg</b> vào ngày <b>${wf.etaDate.split('-').reverse().join('/')}</b> (còn ~${wf.daysLeft} ngày)!`;
      else etaTxt = `<br>🎯 Mục tiêu của bạn là <b>${wf.targetW} kg</b> (hiện tại ${wf.curW} kg). Hãy điều chỉnh nhẹ calo 300 kcal/ngày hoặc tăng thêm 2 buổi đi bộ GPS/tuần để bắt đầu tiến về đích.`;
    }
    return `⚖️ Cân nặng gần nhất: <b>${wf.curW} kg</b> · Xu hướng 14 ngày: ${trendTxt}.${etaTxt}`;
  }

  if (low.includes('tốc độ') || low.includes('đi bộ') || low.includes('pace') || low.includes('chạy')) {
    if (!m.avgWalkKm) {
      return '🗺️ Bạn chưa có buổi đi bộ GPS nào trong 30 ngày gần nhất. Thử mở tab <b>Đi bộ</b>, bật <b>👻 Đấu Bóng Ma 10:00/km</b> và làm 1 buổi khởi động 1,5 km ngay hôm nay!';
    }
    return `🏃 Trong 30 ngày qua, trung bình mỗi buổi bạn đi <b>${formatKm(m.avgWalkKm, 2)} km</b>${
      m.avgPace ? `, pace trung bình <b>${formatPace(m.avgPace)}/km</b>` : ''
    }${m.bestPace ? ` (nhanh nhất <b>${formatPace(m.bestPace)}/km</b>)` : ''}.<br>💡 Mẹo nâng pace: Áp dụng chế độ <b>HIIT Biến tốc</b> 2 phút đi cực nhanh / 1 phút thả lỏng trong tab Đi bộ để cải thiện VO2 Max nhanh gấp đôi!`;
  }

  if (low.includes('tuần') || low.includes('kế hoạch') || low.includes('lịch')) {
    const wkDays = goals.weekly_days || 5;
    const wkKm = goals.weekly_km || 15;
    return `📅 <b>Kế hoạch tối ưu 7 ngày tới (dựa trên tải tập hiện tại ${m.load7d} điểm):</b><br>
    • <b>2–3 buổi Gym chính</b> (cách nhau 48h cho từng nhóm cơ lớn)<br>
    • <b>3 buổi Đi bộ/Chạy GPS</b> (~${formatKm(wkKm / 3, 1)} km/buổi) để hoàn thành mục tiêu ${wkKm} km &amp; ${wkDays} ngày/tuần<br>
    • <b>1 ngày Phục hồi chủ động</b> (Giãn cơ + Thở Box Breathing + đi bộ nhẹ).`;
  }

  if (low.includes('nước') || low.includes('dinh dưỡng') || low.includes('ăn')) {
    const pct = Math.round((waterToday / Math.max(500, waterGoal)) * 100);
    return `💧 Hôm nay bạn đã uống <b>${waterToday} / ${waterGoal} ml</b> (${pct}%).<br>🥗 Gợi ý dinh dưỡng theo mức độ sẵn sàng <b>${m.readiness}%</b>: Ưu tiên <b>1.6–2.0g Protein/kg cân nặng</b> sau buổi tập, bổ sung tinh bột chậm trước buổi đi bộ dài > 4 km để tránh tụt sức.`;
  }

  // Default: "Hôm nay nên tập gì?"
  return `🤖 <b>Đề xuất hôm nay (${m.zone.label} · ${m.readiness}%):</b><br>${m.mission.title}<br><span style="color:#94a3b8;font-size:12px">• Chuỗi hiện tại: 🔥 ${stats.cur} ngày (Kỷ lục ${stats.best} ngày)<br>• Khối lượng 7 ngày: ${m.load7d} điểm (${m.loadDeltaPct >= 0 ? '+' : ''}${m.loadDeltaPct}% so với tuần trước)</span>`;
}

export function openAiCoachModal(data, uid, stats, ctx, onQuickAction) {
  const m = computeTrainingMetrics(data, uid);

  const ov = document.createElement('div');
  ov.className = 'ov';
  ov.innerHTML = `<div class="cb ai-modal">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
      <div>
        <div class="ai-pill" style="margin-bottom:4px">🧠 AI SPORTS SCIENCE LAB</div>
        <b style="font-size:18px">Huấn luyện viên AI cá nhân</b>
      </div>
      <button id="ai-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
    </div>

    <div class="ai-status-box" style="border-color:${m.zone.color}55">
      <div class="sf-row" style="justify-content:space-between">
        <span style="font-size:12px;font-weight:900;color:${m.zone.color}">${m.zone.badge} · ${m.zone.label}</span>
        <b style="font-size:20px;color:${m.zone.color}">${m.readiness}<span style="font-size:11px">%</span></b>
      </div>
      <p style="margin:6px 0 0;font-size:12.5px;color:#cbd5e1;line-height:1.45">${m.zone.advice}</p>
    </div>

    <div class="ai-kpi-row">
      <div class="ai-kpi"><small>Thể lực (CTL)</small><b style="color:#38bdf8">${Math.round(m.ctl)}</b></div>
      <div class="ai-kpi"><small>Mệt mỏi (ATL)</small><b style="color:#a78bfa">${Math.round(m.atl)}</b></div>
      <div class="ai-kpi"><small>Phong độ (TSB)</small><b style="color:${m.zone.color}">${m.tsb >= 0 ? '+' : ''}${Math.round(m.tsb)}</b></div>
    </div>

    <div class="sf-card" style="padding:12px;margin:10px 0">
      <div class="sf-row" style="justify-content:space-between;margin-bottom:6px">
        <b style="font-size:12.5px">Biểu đồ Thể lực vs. Mệt mỏi (28 ngày)</b>
        <div style="font-size:10.5px;display:flex;gap:8px">
          <span style="color:#38bdf8">━ Thể lực</span>
          <span style="color:#a78bfa">╌ Mệt mỏi</span>
        </div>
      </div>
      ${renderFitnessFormSvg(m.series)}
    </div>

    ${
      m.weightForecast
        ? `<div class="sf-card" style="padding:11px 13px;margin:8px 0;background:var(--surface-tint)">
            <div class="sf-row" style="justify-content:space-between">
              <b style="font-size:12.5px">🔮 Dự báo cân nặng mục tiêu</b>
              <span style="font-size:12px;font-weight:800;color:var(--blue)">${m.weightForecast.kgPerWeek > 0 ? '+' : ''}${m.weightForecast.kgPerWeek} kg/tuần</span>
            </div>
            <div style="font-size:12px;color:#cbd5e1;margin-top:4px">
              ${
                m.weightForecast.etaDate
                  ? `Dự kiến chạm <b>${m.weightForecast.targetW} kg</b> vào ngày <b>${m.weightForecast.etaDate.split('-').reverse().join('/')}</b> (~${m.weightForecast.daysLeft} ngày nữa)`
                  : m.weightForecast.targetW
                    ? `Hiện tại ${m.weightForecast.curW} kg → Mục tiêu ${m.weightForecast.targetW} kg. Giữ nhịp tập đều để AI khoá ngày chạm đích!`
                    : `Hiện tại ${m.weightForecast.curW} kg. Vào 🎯 Mục tiêu để đặt cân nặng mong muốn.`
              }
            </div>
          </div>`
        : ''
    }

    <div style="margin-top:12px">
      <b style="font-size:13px;display:block;margin-bottom:6px">💬 Hỏi nhanh AI Coach</b>
      <div class="ai-chips" id="ai-chips">
        <button data-aq="Hôm nay nên tập gì?">Hôm nay tập gì?</button>
        <button data-aq="Bao giờ đạt cân nặng mục tiêu?">Dự báo cân nặng</button>
        <button data-aq="Phân tích tốc độ đi bộ GPS">Phân tích GPS</button>
        <button data-aq="Kế hoạch tuần tới">Lịch 7 ngày tới</button>
        <button data-aq="Gợi ý nước và dinh dưỡng">Dinh dưỡng</button>
      </div>
      <div class="ai-answer" id="ai-ans">${answerCoachQuestion('Hôm nay nên tập gì?', m, data, uid, stats)}</div>
      <div class="sf-row" style="margin-top:8px;gap:6px">
        <input id="ai-inp" placeholder="Hỏi AI (vd: tốc độ, cân nặng, kế hoạch)..." style="margin:0;font-size:13px">
        <button class="btn-primary" id="ai-send" style="padding:10px 14px;white-space:nowrap">Hỏi</button>
      </div>
    </div>

    <button class="btn-primary btn-full" id="ai-go-mission" style="margin-top:12px">${m.mission.ctaLabel}</button>
  </div>`;

  ctx.pushOverlay('aicoach', () => ov.remove());
  document.body.appendChild(ov);
  ov.querySelector('#ai-x').onclick = () => ctx.backOverlay('aicoach');
  ov.onclick = (e) => {
    if (e.target === ov) ctx.backOverlay('aicoach');
  };

  const ask = (txt) => {
    const ans = ov.querySelector('#ai-ans');
    if (ans) ans.innerHTML = answerCoachQuestion(txt, m, data, uid, stats);
  };

  ov.querySelectorAll('[data-aq]').forEach((b) =>
    b.addEventListener('click', () => {
      hapticLight();
      ask(b.dataset.aq);
    })
  );
  ov.querySelector('#ai-send').onclick = () => {
    const inp = ov.querySelector('#ai-inp');
    if (!inp.value.trim()) return;
    hapticLight();
    ask(inp.value.trim());
    inp.value = '';
  };
  ov.querySelector('#ai-inp').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') ov.querySelector('#ai-send').click();
  });
  ov.querySelector('#ai-go-mission').onclick = () => {
    hapticLight();
    ctx.backOverlay('aicoach');
    if (onQuickAction) onQuickAction(m.mission.cta);
  };
}
