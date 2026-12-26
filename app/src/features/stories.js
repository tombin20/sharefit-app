// 24h Stories Viewer, Multi-Image Lightbox, and Circular Pan/Zoom Avatar Cropper
import { getCachedMediaUrlSync } from '../storage/db.js';
import { store, parseImgs } from '../services/sync.js';

const SEEN = () => {
  try {
    return JSON.parse(localStorage.seen || '{}');
  } catch (e) {
    return {};
  }
};

function markSeen(d, id) {
  const s = SEEN();
  const ids = new Set(d.posts.map((p) => p.id));
  s[id] = 1;
  for (const k in s) if (!ids.has(+k)) delete s[k];
  localStorage.seen = JSON.stringify(s);
}

export function getStoryGroups(d) {
  const lim = Date.now() - 864e5;
  const seen = SEEN();
  const g = {};
  d.posts
    .filter((p) => p.created > lim)
    .forEach((p) => (g[p.user_id] = g[p.user_id] || []).push(p));
  return Object.entries(g)
    .map(([id, ps]) => {
      ps.sort((a, b) => a.created - b.created);
      return { id, ps, un: ps.filter((p) => !seen[p.id]).length, last: ps[ps.length - 1].created };
    })
    .sort((a, b) => (a.id === d.me ? -1 : b.id === d.me ? 1 : !!b.un - !!a.un || b.last - a.last));
}

const ago = (t) => {
  const m = Math.floor((Date.now() - t) / 6e4);
  return m < 1 ? 'Vừa xong' : m < 60 ? m + ' phút trước' : Math.floor(m / 60) + ' giờ trước';
};

export function openStoryViewer(gi, ctx) {
  const G = getStoryGroups(ctx.data);
  if (!G.length || !G[gi]) return;
  const o = document.createElement('div');
  o.className = 'sv';
  document.body.appendChild(o);
  document.body.style.overflow = 'hidden';

  const firstUnseen = (g) => {
    const s = SEEN();
    const i = g.ps.findIndex((p) => !s[p.id]);
    return i < 0 ? 0 : i;
  };

  let curG = gi,
    curS = firstUnseen(G[gi]),
    el = 0,
    last = 0,
    hold = false,
    typing = false,
    raf = 0;
  const dur = 5500;

  const cleanup = () => {
    cancelAnimationFrame(raf);
    o.remove();
    document.body.style.overflow = '';
    ctx.render(true);
  };
  ctx.pushOverlay('st', cleanup);

  const show = () => {
    cancelAnimationFrame(raf);
    const grp = G[curG];
    const p = grp.ps[curS];
    const u = ctx.getUser(grp.id);
    const imgUrl = getCachedMediaUrlSync(parseImgs(p)[0], false);
    markSeen(ctx.data, p.id);
    el = 0;
    last = 0;
    hold = false;

    const likes = ctx.data.likes.filter((l) => l.post_id === p.id);
    const liked = likes.some((l) => l.user_id === ctx.data.me);

    o.innerHTML = `<div class="sb">
      <div class="sm"><img src="${ctx.esc(imgUrl)}"></div>
      <div class="sh"></div>
      <div class="sp">${grp.ps.map((_, i) => `<i><b style="width:${i < curS ? 100 : 0}%"></b></i>`).join('')}</div>
      <div class="su"><button id="st-x">‹</button>${ctx.avatarHtml(u, 36)}<div class="f"><b>${ctx.esc(u.name)}</b><span>${ago(p.created)}</span></div></div>
      <div class="sc">${p.title ? `<div class="pt">${ctx.esc(p.title)}</div>` : ''}${p.note ? `<div class="pn" style="color:#fff">${ctx.esc(p.note)}</div>` : ''}</div>
      <div class="sf">
        <input id="st-ci" maxlength="300" placeholder="Gửi bình luận...">
        <button class="${liked ? 'on' : ''}" id="st-lk">❤ ${likes.length || ''}</button>
      </div>
    </div>`;

    o.querySelector('#st-x').onclick = () => ctx.backOverlay('st');
    const ci = o.querySelector('#st-ci');
    ci.onfocus = () => (typing = true);
    ci.onblur = () => (typing = false);
    ci.onkeydown = async (e) => {
      if (e.key === 'Enter' && ci.value.trim()) {
        const txt = ci.value.trim();
        ci.value = '';
        await store.addComment(p.id, txt);
        ci.placeholder = 'Đã gửi ✓';
        setTimeout(() => (ci.placeholder = 'Gửi bình luận...'), 1500);
      }
    };
    o.querySelector('#st-lk').onclick = async () => {
      await store.toggleLike(p.id);
      const lks = ctx.data.likes.filter((l) => l.post_id === p.id);
      const on = lks.some((l) => l.user_id === ctx.data.me);
      const b = o.querySelector('#st-lk');
      b.classList.toggle('on', on);
      b.textContent = '❤ ' + (lks.length || '');
    };

    const sm = o.querySelector('.sm');
    let down = null,
      tm = 0;
    sm.onpointerdown = (e) => {
      down = { x: e.clientX, y: e.clientY, h: 0 };
      tm = setTimeout(() => {
        if (down) {
          down.h = 1;
          hold = true;
        }
      }, 220);
    };
    sm.onpointerup = (e) => {
      if (!down) return;
      clearTimeout(tm);
      hold = false;
      const dx = e.clientX - down.x,
        dy = e.clientY - down.y,
        h = down.h;
      down = null;
      if (dy > 90) return ctx.backOverlay('st');
      if (Math.abs(dx) > 60) return goGroup(dx < 0 ? 1 : -1);
      if (h || Math.abs(dx) > 12 || Math.abs(dy) > 12) return;
      e.clientX < sm.offsetWidth * 0.33 ? prev() : next();
    };

    const tick = (ts) => {
      if (hold || typing) {
        last = ts;
        raf = requestAnimationFrame(tick);
        return;
      }
      el += ts - (last || ts);
      last = ts;
      const bar = o.querySelectorAll('.sp b')[curS];
      if (bar) bar.style.width = Math.min(100, (el / dur) * 100) + '%';
      if (el >= dur) return next();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };

  const next = () => {
    if (curS < G[curG].ps.length - 1) {
      curS++;
      show();
    } else goGroup(1);
  };
  const prev = () => {
    if (curS > 0) {
      curS--;
      show();
    } else goGroup(-1);
  };
  const goGroup = (dir) => {
    const n = curG + dir;
    if (n < 0) return show();
    if (n >= G.length) return ctx.backOverlay('st');
    curG = n;
    curS = dir > 0 ? firstUnseen(G[n]) : 0;
    show();
  };

  show();
}

export function openLightbox(post, startIdx, ctx) {
  const imgs = parseImgs(post).map((u) => getCachedMediaUrlSync(u, false)).filter(Boolean);
  if (!imgs.length) return;
  let i = startIdx || 0;
  const o = document.createElement('div');
  o.className = 'lb';
  document.body.appendChild(o);
  document.body.style.overflow = 'hidden';

  const cleanup = () => {
    o.remove();
    document.body.style.overflow = '';
  };
  ctx.pushOverlay('lb', cleanup);

  const draw = () => {
    o.innerHTML = `<button class="lx">✕</button><img src="${ctx.esc(imgs[i])}">${
      imgs.length > 1 ? `<button class="ln l">‹</button><button class="ln r">›</button><span class="cn">${i + 1}/${imgs.length}</span>` : ''
    }`;
    o.querySelector('.lx').onclick = () => ctx.backOverlay('lb');
    if (imgs.length > 1) {
      o.querySelector('.ln.l').onclick = (e) => {
        e.stopPropagation();
        i = (i - 1 + imgs.length) % imgs.length;
        draw();
      };
      o.querySelector('.ln.r').onclick = (e) => {
        e.stopPropagation();
        i = (i + 1) % imgs.length;
        draw();
      };
    }
  };
  o.onclick = () => ctx.backOverlay('lb');
  draw();
}

export function openAvatarCropper(file) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const W = 280;
      const o = document.createElement('div');
      o.className = 'ov';
      o.innerHTML = `<div class="cb" style="text-align:center">
        <b>Kéo để căn chỉnh, trượt để thu phóng</b>
        <canvas width="${W}" height="${W}"></canvas>
        <input type="range" min="1" max="4" step="0.01" value="1">
        <div class="row"><button class="f" id="cr-no">Huỷ</button><button class="p f" id="cr-ok">Dùng ảnh này</button></div>
      </div>`;
      document.body.appendChild(o);
      const cv = o.querySelector('canvas'),
        g = cv.getContext('2d'),
        zm = o.querySelector('input');
      const b0 = Math.max(W / img.width, W / img.height);
      let z = 1,
        x = (W - img.width * b0) / 2,
        y = (W - img.height * b0) / 2,
        p = null;
      const dr = (c = g, k = 1) => {
        const w = img.width * b0 * z,
          h = img.height * b0 * z;
        x = Math.min(0, Math.max(W - w, x));
        y = Math.min(0, Math.max(W - h, y));
        c.fillStyle = '#000';
        c.fillRect(0, 0, W * k, W * k);
        c.drawImage(img, x * k, y * k, w * k, h * k);
      };
      const zoom = (n) => {
        const w = img.width * b0 * z,
          h = img.height * b0 * z;
        const cx = (W / 2 - x) / w,
          cy = (W / 2 - y) / h;
        z = n;
        x = W / 2 - cx * img.width * b0 * z;
        y = W / 2 - cy * img.height * b0 * z;
        dr();
      };
      zm.oninput = () => zoom(+zm.value);
      cv.onpointerdown = (e) => {
        p = e;
        cv.setPointerCapture(e.pointerId);
      };
      cv.onpointerup = cv.onpointercancel = () => (p = null);
      cv.onpointermove = (e) => {
        if (!p) return;
        const s = W / cv.getBoundingClientRect().width;
        x += (e.clientX - p.clientX) * s;
        y += (e.clientY - p.clientY) * s;
        p = e;
        dr();
      };
      o.querySelector('#cr-no').onclick = () => {
        o.remove();
        resolve(null);
      };
      o.querySelector('#cr-ok').onclick = () => {
        const c = document.createElement('canvas');
        c.width = c.height = 512;
        dr(c.getContext('2d'), 512 / W);
        o.remove();
        c.toBlob(resolve, 'image/webp', 0.82);
      };
      dr();
    };
    img.src = URL.createObjectURL(file);
  });
}
