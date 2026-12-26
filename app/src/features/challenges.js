// Group Challenges (Đua km / Đua ngày tập / Đua bước chân trong nhóm)

export function computeChallengeStandings(ch, data) {
  const users = data.users || [];
  const start = ch.start_date;
  const end = ch.end_date;
  const rows = users.map((u) => {
    let val = 0;
    const ws = (data.walks || []).filter((w) => w.user_id === u.id && w.date >= start && w.date <= end);
    const ps = (data.posts || []).filter((p) => p.user_id === u.id && p.date >= start && p.date <= end);
    if (ch.metric === 'km') {
      val = Math.round(ws.reduce((s, w) => s + (+w.distance || 0), 0) * 100) / 100;
    } else if (ch.metric === 'steps') {
      val = ws.reduce((s, w) => s + (+w.steps || 0), 0);
    } else {
      val = new Set([...ws.map((w) => w.date), ...ps.map((p) => p.date)]).size;
    }
    return { u, val, pct: Math.min(100, Math.round((val / Math.max(1, +ch.target || 1)) * 100)) };
  });
  rows.sort((a, b) => b.val - a.val);
  return rows;
}

export function renderChallengesHtml(data, ctx) {
  const activeGrp = (data.groups || []).find((g) => g.id === data.activeGroupId);
  if (!activeGrp) {
    return `<div class="sf-card" style="text-align:center;padding:24px 16px">
      <div style="font-size:34px;margin-bottom:8px">🏁</div>
      <b>Thử thách nhóm</b>
      <p class="t-muted t-sm" style="margin:6px 0 14px">Hãy chuyển sang một Nhóm ShareFit (hoặc tạo/tham gia nhóm) để cùng bạn bè tạo thử thách đua km, đua số ngày tập hoặc đua bước chân!</p>
      <button class="btn-primary" id="ch-go-groups">Mở Nhóm ShareFit</button>
    </div>`;
  }

  const list = data.challenges || [];
  const unitMap = { km: 'km', days: 'ngày', steps: 'bước' };
  const td = data.today;

  return `
    <div class="sf-card" style="background:linear-gradient(135deg,#0f2240,#102c52);border-color:rgba(56,189,248,0.35)">
      <div class="sf-row" style="justify-content:space-between">
        <div>
          <b style="font-size:16px">🏁 Thử thách · ${ctx.esc(activeGrp.name)}</b>
          <div class="t-muted t-xs">Đua cùng ${activeGrp.member_count || data.users.length} thành viên</div>
        </div>
        <button class="btn-primary" id="btn-new-challenge" style="padding:8px 13px;font-size:12.5px">+ Tạo mới</button>
      </div>
    </div>
    ${
      list.length
        ? list
            .map((ch) => {
              const standings = computeChallengeStandings(ch, data);
              const unit = unitMap[ch.metric] || '';
              const ended = td > ch.end_date;
              const daysLeft = Math.max(0, Math.round((Date.parse(ch.end_date) - Date.parse(td)) / 864e5) + 1);
              return `<div class="sf-card">
                <div class="sf-row" style="justify-content:space-between;margin-bottom:10px">
                  <div>
                    <b style="font-size:15.5px">${ctx.esc(ch.title)}</b>
                    <div class="t-muted t-xs">Mục tiêu: ${ch.target} ${unit} · ${ch.start_date.slice(8)}/${ch.start_date.slice(5, 7)} – ${ch.end_date.slice(8)}/${ch.end_date.slice(5, 7)} · ${ended ? 'Đã kết thúc' : `Còn ${daysLeft} ngày`}</div>
                  </div>
                  ${ch.creator_id === data.me ? `<button class="btn-danger" data-del-ch="${ch.id}" style="padding:4px 9px;font-size:11.5px">Xoá</button>` : ''}
                </div>
                ${standings
                  .map(
                    (s, i) => `<div style="margin:9px 0">
                      <div class="sf-row" style="gap:8px;margin-bottom:4px">
                        <span style="width:22px;font-size:14px;text-align:center">${['🥇', '🥈', '🥉'][i] || i + 1}</span>
                        ${ctx.avatarHtml(s.u, 24)}
                        <b class="sf-flex t-sm">${ctx.esc(s.u.name)}</b>
                        <span class="t-xs" style="color:var(--blue);font-weight:800">${s.val} / ${ch.target} ${unit}</span>
                      </div>
                      <div class="prog-bar" style="margin:0;height:6px"><div style="width:${s.pct}%;background:${i === 0 ? 'linear-gradient(90deg,#34d399,#38bdf8)' : 'var(--grad-btn)'}"></div></div>
                    </div>`
                  )
                  .join('')}
              </div>`;
            })
            .join('')
        : '<div class="sf-card t-muted t-sm" style="text-align:center;padding:24px">Nhóm chưa có thử thách nào. Bấm "+ Tạo mới" để khởi động cuộc đua đầu tiên!</div>'
    }
  `;
}

export function openCreateChallengeModal(groupId, onCreate, ctx) {
  const o = document.createElement('div');
  o.className = 'ov';
  o.innerHTML = `<div class="cb">
    <h3 style="margin:0 0 12px">🏁 Tạo thử thách nhóm</h3>
    <label class="fld-lbl">Tên thử thách</label>
    <input id="ch-title" maxlength="60" placeholder="VD: Đua đi bộ 30km tuần này">
    <div class="sf-grid-2">
      <div>
        <label class="fld-lbl">Tiêu chí</label>
        <select id="ch-metric">
          <option value="km">Quãng đường (km)</option>
          <option value="days">Số ngày tập</option>
          <option value="steps">Số bước chân</option>
        </select>
      </div>
      <div>
        <label class="fld-lbl">Mục tiêu</label>
        <input id="ch-target" type="number" min="1" value="30">
      </div>
    </div>
    <label class="fld-lbl">Thời gian diễn ra (số ngày)</label>
    <select id="ch-dur">
      <option value="7">7 ngày (1 tuần)</option>
      <option value="14">14 ngày (2 tuần)</option>
      <option value="30">30 ngày (1 tháng)</option>
    </select>
    <div class="sf-grid-2">
      <button id="ch-no">Huỷ</button>
      <button class="btn-primary" id="ch-ok">Bắt đầu thử thách</button>
    </div>
  </div>`;
  ctx.pushOverlay('chm', () => o.remove());
  document.body.appendChild(o);
  o.querySelector('#ch-no').onclick = () => ctx.backOverlay('chm');
  o.querySelector('#ch-ok').onclick = async (e) => {
    const title = o.querySelector('#ch-title').value.trim() || 'Thử thách ShareFit';
    e.currentTarget.disabled = true;
    try {
      await onCreate({
        group_id: groupId,
        title,
        metric: o.querySelector('#ch-metric').value,
        target: +o.querySelector('#ch-target').value || 20,
        duration_days: +o.querySelector('#ch-dur').value || 7,
      });
      ctx.backOverlay('chm');
    } catch (err) {
      alert(err.message || err);
      e.currentTarget.disabled = false;
    }
  };
}
