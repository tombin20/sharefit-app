// In-App Activity Notification Center (post reactions & comments)

export function buildNotifications(data, getUser) {
  const me = data.me;
  const items = [];
  const myPostIds = new Set((data.posts || []).filter((p) => p.user_id === me).map((p) => p.id));

  for (const c of data.comments || []) {
    if (c.user_id !== me && myPostIds.has(c.post_id)) {
      const u = getUser(c.user_id);
      items.push({ ic: '💬', text: `${u.name} đã bình luận bài tập của bạn: "${c.text.slice(0, 45)}"`, ts: c.created || 0, type: 'post', id: c.post_id });
    }
  }
  for (const r of data.reactions || []) {
    if (r.user_id === me) continue;
    if (r.target_type === 'post' && myPostIds.has(r.target_id)) {
      const u = getUser(r.user_id);
      items.push({ ic: r.emoji || '❤️', text: `${u.name} đã thả ${r.emoji || '❤️'} cho bài tập của bạn`, ts: r.created || 0, type: 'post', id: r.target_id });
    }
  }

  items.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return items.slice(0, 25);
}

export function openNotificationsModal(data, ctx, onOpenTarget) {
  const items = buildNotifications(data, ctx.getUser);
  localStorage.setItem('sf_notif_seen', String(Date.now()));
  const o = document.createElement('div');
  o.className = 'ov';
  o.innerHTML = `<div class="cb">
    <div class="sf-row" style="justify-content:space-between;margin-bottom:12px">
      <b style="font-size:17px">🔔 Hoạt động gần đây</b>
      <button id="nf-x" style="width:34px;height:34px;padding:0;border-radius:10px">✕</button>
    </div>
    ${
      items.length
        ? `<div style="max-height:60vh;overflow-y:auto">
            ${items
              .map(
                (it, idx) => `<div class="sf-link-row" style="margin:6px 0;padding:10px 12px" data-nf-idx="${idx}">
                  <div style="font-size:20px;flex:none">${it.ic}</div>
                  <div class="sf-row-mid"><b style="white-space:normal;font-size:13px;font-weight:600">${ctx.esc(it.text)}</b><span>${it.ts ? new Date(it.ts).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : ''}</span></div>
                </div>`
              )
              .join('')}
          </div>`
        : '<p class="t-muted t-sm" style="text-align:center;padding:20px 0">Chưa có thông báo hoạt động mới.</p>'
    }
  </div>`;
  ctx.pushOverlay('nf', () => o.remove());
  document.body.appendChild(o);
  o.querySelector('#nf-x').onclick = () => ctx.backOverlay('nf');
  o.onclick = (e) => {
    if (e.target === o) ctx.backOverlay('nf');
    const row = e.target.closest('[data-nf-idx]');
    if (row) {
      const it = items[+row.dataset.nfIdx];
      ctx.backOverlay('nf');
      onOpenTarget(it);
    }
  };
}
