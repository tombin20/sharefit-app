const enc = new TextEncoder();
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha1 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', enc.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const today = () => new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10); // UTC+7 Vietnam
const yest = () => new Date(Date.now() + 7 * 36e5 - 864e5).toISOString().slice(0, 10);
const SAFE = /^[\w\-.\/%,=:+~@?&]+$/;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

const okCloudImg = (env, u) =>
  typeof u === 'string' &&
  u.length < 600 &&
  env.CLOUDINARY_CLOUD_NAME &&
  u.startsWith('https://res.cloudinary.com/' + env.CLOUDINARY_CLOUD_NAME + '/') &&
  SAFE.test(u.slice(8));

const okDriveImg = (u) =>
  typeof u === 'string' &&
  u.length < 600 &&
  (u.startsWith('https://lh3.googleusercontent.com/d/') ||
    u.startsWith('https://drive.google.com/uc?export=view&id=') ||
    u.startsWith('https://drive.google.com/thumbnail?id=')) &&
  SAFE.test(u.slice(8));

const okImg = (env, u) => okCloudImg(env, u) || okDriveImg(u);

const okAv = (env, u) =>
  okImg(env, u) ||
  (typeof u === 'string' && u.length < 600 && u.startsWith('https://lh3.googleusercontent.com/') && SAFE.test(u.slice(8)));

const used = (db, u) =>
  db
    .prepare('SELECT 1 x FROM posts WHERE img=? OR instr(imgs, ?)>0 UNION ALL SELECT 1 FROM users WHERE avatar=?')
    .bind(u, '"' + u + '"', u)
    .first();

const urls = (r) => {
  try {
    const a = JSON.parse(r.imgs);
    if (Array.isArray(a) && a.length) return a;
  } catch (e) {}
  return r.img ? [r.img] : [];
};

const extractDriveId = (u) => {
  if (typeof u !== 'string') return null;
  let m = u.match(/lh3\.googleusercontent\.com\/d\/([A-Za-z0-9_-]+)/);
  if (m) return m[1];
  m = u.match(/[?&]id=([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
};

async function sign(env, data) {
  const k = await crypto.subtle.importKey('raw', enc.encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}

async function mk(env, id) {
  const p = id + '.' + (Date.now() + 90 * 864e5); // 90-day session for mobile convenience
  return p + '.' + (await sign(env, p));
}

async function chk(env, req) {
  const [id, exp, sig] = (req.headers.get('Authorization') || '').slice(7).split('.');
  if (!sig || +exp < Date.now() || sig !== (await sign(env, id + '.' + exp))) return null;
  return id;
}

async function destroyCloud(env, url) {
  if (!url.startsWith('https://res.cloudinary.com/')) return;
  const m = url.match(/\/(image|video)\/upload\/(?:v\d+\/)?(.+)\.[^.\/]+$/);
  if (!m) return;
  if (!env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) throw 'Thiếu biến CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET trên Cloudflare';
  const type = m[1],
    id = decodeURIComponent(m[2]),
    ts = Math.floor(Date.now() / 1000);
  const fd = new FormData();
  fd.append('public_id', id);
  fd.append('timestamp', ts);
  fd.append('api_key', env.CLOUDINARY_API_KEY);
  fd.append('invalidate', 'true');
  fd.append('signature', await sha1(`invalidate=true&public_id=${id}&timestamp=${ts}${env.CLOUDINARY_API_SECRET}`));
  const j = await (await fetch(`https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/${type}/destroy`, { method: 'POST', body: fd })).json();
  if (j.result !== 'ok' && j.result !== 'not found') throw 'Cloudinary: ' + (j.error?.message || j.result);
}

const destroyAllCloud = async (env, list) => {
  const cl = list.filter((u) => typeof u === 'string' && u.startsWith('https://res.cloudinary.com/'));
  if (!cl.length) return [];
  return (await Promise.allSettled(cl.map((u) => destroyCloud(env, u))))
    .filter((x) => x.status == 'rejected')
    .map((x) => String(x.reason));
};

function genGroupCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(6);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => chars[b % chars.length]).join('');
}

let ready;
const init = (db) =>
  ready ||
  (ready = (async () => {
    await db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT,avatar TEXT,gender TEXT,height REAL,weight REAL)'),
      db.prepare('CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT,date TEXT,img TEXT,weight REAL,height REAL,created INTEGER)'),
      db.prepare('CREATE TABLE IF NOT EXISTS body_logs(user_id TEXT,date TEXT,weight REAL,height REAL,PRIMARY KEY(user_id,date))'),
      db.prepare('CREATE TABLE IF NOT EXISTS likes(post_id INTEGER,user_id TEXT,PRIMARY KEY(post_id,user_id))'),
      db.prepare('CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY AUTOINCREMENT,post_id INTEGER,user_id TEXT,text TEXT,created INTEGER)'),
      db.prepare('CREATE TABLE IF NOT EXISTS groups(id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT UNIQUE,name TEXT,owner_id TEXT,created INTEGER)'),
      db.prepare('CREATE TABLE IF NOT EXISTS group_members(group_id INTEGER,user_id TEXT,joined INTEGER,PRIMARY KEY(group_id,user_id))'),
      db.prepare(
        'CREATE TABLE IF NOT EXISTS walks(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT,date TEXT,activity TEXT,started INTEGER,duration INTEGER,distance REAL,steps INTEGER,calories INTEGER,elev_gain REAL,avg_pace REAL,route TEXT,note TEXT,created INTEGER,min_ver INTEGER DEFAULT 2)'
      ),
      db.prepare('CREATE TABLE IF NOT EXISTS walk_likes(walk_id INTEGER,user_id TEXT,PRIMARY KEY(walk_id,user_id))'),
      db.prepare('CREATE TABLE IF NOT EXISTS walk_comments(id INTEGER PRIMARY KEY AUTOINCREMENT,walk_id INTEGER,user_id TEXT,text TEXT,created INTEGER)'),
    ]);
    for (const col of ['title TEXT', 'note TEXT', 'imgs TEXT', 'min_ver INTEGER DEFAULT 1', 'feature_tag TEXT']) {
      try {
        await db.prepare('ALTER TABLE posts ADD COLUMN ' + col).run();
      } catch (e) {}
    }
  })());

function mobileAuthHtml(gid, mode) {
  const isDriveOnly = mode === 'drive';
  return `<!doctype html>
<html lang="vi"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>ShareFit · Đăng nhập Google</title>
<script src="https://accounts.google.com/gsi/client" async defer></script>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;
    background:radial-gradient(600px 400px at 50% 0%,#1a2c4e,#070a10 70%);color:#f2f5fa;
    font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;text-align:center}
  .box{max-width:360px;width:100%;background:#12161f;border:1px solid #242c3d;border-radius:28px;padding:32px 24px;box-shadow:0 20px 60px #000a}
  img{width:76px;height:76px;border-radius:20px;margin-bottom:14px;box-shadow:0 8px 24px #4da3ff44}
  h1{margin:0 0 8px;font-size:24px;font-weight:800}
  p{margin:0 0 22px;color:#8e9ab0;font-size:14px;line-height:1.5}
  button{width:100%;padding:15px 18px;border:0;border-radius:16px;font-size:16px;font-weight:700;cursor:pointer;
    background:linear-gradient(135deg,#4da3ff,#7c5cff);color:#fff;box-shadow:0 8px 24px #4da3ff44}
  button:disabled{opacity:.6}
  .err{color:#ff6b6b;font-size:13px;margin-top:14px;min-height:18px}
  .note{font-size:12px;color:#6c778c;margin-top:16px;line-height:1.45}
</style></head><body>
<div class="box">
  <img src="/icon-192.png" alt="ShareFit">
  <h1>${isDriveOnly ? 'Kết nối Google Drive' : 'Đăng nhập ShareFit'}</h1>
  <p>${
    isDriveOnly
      ? 'Cấp quyền lưu ảnh & dữ liệu tập luyện tự động vào thư mục riêng trên Google Drive của bạn.'
      : 'Đăng nhập Google để đồng bộ dữ liệu cũ trên web và tự động lưu ảnh vào Google Drive của bạn.'
  }</p>
  <button id="go" onclick="startAuth()">${isDriveOnly ? 'Kết nối Google Drive' : 'Tiếp tục với Google'}</button>
  <div id="err" class="err"></div>
  <div class="note">ShareFit chỉ truy cập duy nhất các tệp do ứng dụng tạo ra (drive.file), không thể đọc tệp khác trong Drive của bạn.</div>
</div>
<script>
const GID = ${JSON.stringify(gid || '')};
const MODE = ${JSON.stringify(mode || 'login')};
function setErr(m){ document.getElementById('err').textContent = m || ''; document.getElementById('go').disabled = false; }
function startAuth(){
  const btn = document.getElementById('go');
  if(!window.google || !google.accounts || !google.accounts.oauth2){ setErr('Đang tải dịch vụ Google, vui lòng bấm lại sau 1 giây...'); return; }
  btn.disabled = true; setErr('');
  const scope = 'openid email profile https://www.googleapis.com/auth/drive.file';
  const client = google.accounts.oauth2.initTokenClient({
    client_id: GID,
    scope: scope,
    prompt: MODE === 'drive' ? '' : 'consent',
    callback: async (r) => {
      if(r.error){ setErr('Không cấp được quyền: ' + (r.error_description || r.error)); return; }
      const driveExp = Date.now() + (+r.expires_in || 3500) * 1000;
      if(MODE === 'drive'){
        location.href = 'sharefit://auth-callback#mode=drive&drive_token=' + encodeURIComponent(r.access_token) + '&drive_exp=' + driveExp;
        return;
      }
      try{
        const res = await fetch('/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ access_token: r.access_token })
        });
        const j = await res.json();
        if(!res.ok || !j.token){ setErr(j.error || 'Đăng nhập thất bại'); return; }
        location.href = 'sharefit://auth-callback#mode=login&token=' + encodeURIComponent(j.token) + '&drive_token=' + encodeURIComponent(r.access_token) + '&drive_exp=' + driveExp;
      }catch(e){ setErr('Lỗi kết nối máy chủ: ' + e); }
    },
    error_callback: (e) => {
      setErr(e && e.type === 'popup_closed' ? 'Bạn đã đóng cửa sổ đăng nhập.' : 'Không mở được cửa sổ Google.');
    }
  });
  client.requestAccessToken();
}
</script></body></html>`;
}

async function getVisibleUserIds(db, uid, groupIdParam) {
  if (!groupIdParam || groupIdParam === 'personal') return [uid];
  const gid = +groupIdParam;
  if (!(gid > 0)) return [uid];
  const mem = await db.prepare('SELECT 1 x FROM group_members WHERE group_id=? AND user_id=?').bind(gid, uid).first();
  if (!mem) return [uid];
  const rows = (await db.prepare('SELECT user_id FROM group_members WHERE group_id=?').bind(gid).all()).results;
  return rows.map((r) => r.user_id);
}

async function canAccessUser(db, uid, targetUid) {
  if (uid === targetUid) return true;
  const shared = await db
    .prepare('SELECT 1 x FROM group_members a JOIN group_members b ON a.group_id=b.group_id WHERE a.user_id=? AND b.user_id=? LIMIT 1')
    .bind(uid, targetUid)
    .first();
  return !!shared;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname,
      m = req.method,
      db = env.DB;

    if (m === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    const J = (o, s = 200) => Response.json(o, { status: s, headers: CORS });

    try {
      await init(db);

      if (p === '/auth/mobile') {
        const mode = url.searchParams.get('mode') || 'login';
        return new Response(mobileAuthHtml(env.GOOGLE_CLIENT_ID, mode), {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }

      if (p === '/api/config') {
        return J({
          gid: env.GOOGLE_CLIENT_ID,
          cloud: env.CLOUDINARY_CLOUD_NAME,
          preset: env.CLOUDINARY_UPLOAD_PRESET,
          api_ver: 2,
        });
      }

      if (p === '/api/login' && m === 'POST') {
        const body = await req.json();
        let sub, name, picture, email;

        if (body.access_token) {
          const ti = await (await fetch('https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=' + encodeURIComponent(body.access_token))).json();
          const audMatch = ti.aud === env.GOOGLE_CLIENT_ID || ti.azp === env.GOOGLE_CLIENT_ID;
          if (!audMatch || !ti.sub) return J({ error: 'Google access token không hợp lệ' }, 401);
          const ui = await (
            await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
              headers: { Authorization: 'Bearer ' + body.access_token },
            })
          ).json();
          sub = ui.sub || ti.sub;
          name = ui.name || 'User';
          picture = ui.picture || '';
          email = ui.email || ti.email || '';
        } else if (body.credential) {
          const t = await (await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(body.credential))).json();
          if (t.aud !== env.GOOGLE_CLIENT_ID || !t.sub) return J({ error: 'Google token không hợp lệ' }, 401);
          sub = t.sub;
          name = t.name || 'User';
          picture = t.picture || '';
          email = t.email || '';
        } else {
          return J({ error: 'Thiếu thông tin xác thực Google' }, 400);
        }

        if (
          env.ALLOWED_EMAILS &&
          !env.ALLOWED_EMAILS.toLowerCase()
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .includes((email || '').toLowerCase())
        ) {
          return J({ error: 'Email này không được phép' }, 403);
        }

        await db
          .prepare('INSERT INTO users(id,name,avatar) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING')
          .bind(sub, name, picture)
          .run();
        return J({ token: await mk(env, sub), uid: sub });
      }

      const uid = await chk(env, req);
      if (!uid) return J({ error: 'auth' }, 401);

      if (p === '/api/all') {
        const groupParam = url.searchParams.get('group_id') || 'personal';
        const clientVer = +(url.searchParams.get('client_ver') || 999);
        const memberIds = await getVisibleUserIds(db, uid, groupParam);
        const ph = memberIds.map(() => '?').join(',');

        const [myGroupsRes, us, ps, ls, lk, cm, ws, wlk, wcm] = await db.batch([
          db
            .prepare(
              `SELECT g.id, g.code, g.name, g.owner_id, g.created,
                (SELECT COUNT(*) FROM group_members gm2 WHERE gm2.group_id=g.id) AS member_count
               FROM groups g
               JOIN group_members gm ON gm.group_id=g.id
               WHERE gm.user_id=?
               ORDER BY g.created DESC`
            )
            .bind(uid),
          db.prepare(`SELECT id,name,avatar,gender FROM users WHERE id IN (${ph})`).bind(...memberIds),
          db
            .prepare(
              `SELECT id,user_id,date,img,imgs,weight,height,created,title,note,COALESCE(min_ver,1) as min_ver,feature_tag
               FROM posts WHERE user_id IN (${ph}) ORDER BY date,created`
            )
            .bind(...memberIds),
          db.prepare(`SELECT user_id,date,weight,height FROM body_logs WHERE user_id IN (${ph}) ORDER BY date`).bind(...memberIds),
          db.prepare(`SELECT post_id,user_id FROM likes WHERE post_id IN (SELECT id FROM posts WHERE user_id IN (${ph}))`).bind(...memberIds),
          db
            .prepare(
              `SELECT id,post_id,user_id,text,created FROM comments WHERE post_id IN (SELECT id FROM posts WHERE user_id IN (${ph})) ORDER BY created`
            )
            .bind(...memberIds),
          db
            .prepare(
              `SELECT id,user_id,date,activity,started,duration,distance,steps,calories,elev_gain,avg_pace,route,note,created,COALESCE(min_ver,2) as min_ver
               FROM walks WHERE user_id IN (${ph}) ORDER BY date DESC, started DESC`
            )
            .bind(...memberIds),
          db.prepare(`SELECT walk_id,user_id FROM walk_likes WHERE walk_id IN (SELECT id FROM walks WHERE user_id IN (${ph}))`).bind(...memberIds),
          db
            .prepare(
              `SELECT id,walk_id,user_id,text,created FROM walk_comments WHERE walk_id IN (SELECT id FROM walks WHERE user_id IN (${ph})) ORDER BY created`
            )
            .bind(...memberIds),
        ]);

        const allPosts = ps.results || [];
        const allWalks = ws.results || [];
        const hiddenPosts = allPosts.filter((x) => (x.min_ver || 1) > clientVer).length;
        const hiddenWalks = allWalks.filter((x) => (x.min_ver || 2) > clientVer).length;

        return J({
          me: uid,
          now: Date.now(),
          today: today(),
          active_group: groupParam === 'personal' ? null : +groupParam || null,
          groups: myGroupsRes.results || [],
          users: us.results || [],
          posts: allPosts.filter((x) => (x.min_ver || 1) <= clientVer),
          logs: ls.results || [],
          likes: lk.results || [],
          comments: cm.results || [],
          walks: allWalks.filter((x) => (x.min_ver || 2) <= clientVer),
          walk_likes: wlk.results || [],
          walk_comments: wcm.results || [],
          hidden_new_items: hiddenPosts + hiddenWalks,
        });
      }

      /* ===== GROUPS ===== */
      if (p === '/api/groups' && m === 'POST') {
        const b = await req.json();
        const name = String(b.name || '').trim().slice(0, 40) || 'Nhóm ShareFit';
        let code = '';
        for (let i = 0; i < 8; i++) {
          const c = genGroupCode();
          if (!(await db.prepare('SELECT 1 x FROM groups WHERE code=?').bind(c).first())) {
            code = c;
            break;
          }
        }
        if (!code) return J({ error: 'Không tạo được mã nhóm, thử lại sau' }, 500);
        const now = Date.now();
        const r = await db.prepare('INSERT INTO groups(code,name,owner_id,created) VALUES(?,?,?,?)').bind(code, name, uid, now).run();
        const gid = r.meta.last_row_id;
        await db.prepare('INSERT INTO group_members(group_id,user_id,joined) VALUES(?,?,?)').bind(gid, uid, now).run();
        return J({ id: gid, code, name, owner_id: uid, created: now, member_count: 1 });
      }

      if (p === '/api/groups/join' && m === 'POST') {
        const b = await req.json();
        const code = String(b.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (code.length < 4) return J({ error: 'Mã nhóm không hợp lệ' }, 400);
        const g = await db.prepare('SELECT id,code,name,owner_id,created FROM groups WHERE code=?').bind(code).first();
        if (!g) return J({ error: 'Không tìm thấy nhóm với mã "' + code + '"' }, 404);
        await db.prepare('INSERT INTO group_members(group_id,user_id,joined) VALUES(?,?,?) ON CONFLICT(group_id,user_id) DO NOTHING').bind(g.id, uid, Date.now()).run();
        return J(g);
      }

      if (p.match(/^\/api\/groups\/\d+\/leave$/) && m === 'POST') {
        const gid = +p.split('/')[3];
        await db.prepare('DELETE FROM group_members WHERE group_id=? AND user_id=?').bind(gid, uid).run();
        const left = (await db.prepare('SELECT user_id FROM group_members WHERE group_id=? ORDER BY joined LIMIT 1').bind(gid).first())?.user_id;
        if (!left) {
          await db.prepare('DELETE FROM groups WHERE id=?').bind(gid).run();
        } else {
          await db.prepare('UPDATE groups SET owner_id=? WHERE id=? AND owner_id=?').bind(left, gid, uid).run();
        }
        return J({ ok: 1 });
      }

      if (p.match(/^\/api\/groups\/\d+$/) && m === 'DELETE') {
        const gid = +p.split('/')[3];
        const g = await db.prepare('SELECT owner_id FROM groups WHERE id=?').bind(gid).first();
        if (!g || g.owner_id !== uid) return J({ error: 'Chỉ trưởng nhóm mới được xoá nhóm' }, 403);
        await db.batch([
          db.prepare('DELETE FROM group_members WHERE group_id=?').bind(gid),
          db.prepare('DELETE FROM groups WHERE id=?').bind(gid),
        ]);
        return J({ ok: 1 });
      }

      /* ===== PROFILE ===== */
      if (p === '/api/me' && m === 'PUT') {
        const b = await req.json();
        const na = b.avatar || '';
        const old = (await db.prepare('SELECT avatar FROM users WHERE id=?').bind(uid).first())?.avatar;
        if (na && !okAv(env, na)) return J({ error: 'Ảnh đại diện không hợp lệ' }, 400);
        if (na && na !== old && (na.startsWith('https://res.cloudinary.com/') || okDriveImg(na)) && (await used(db, na)))
          return J({ error: 'Ảnh đại diện không hợp lệ' }, 400);
        await db
          .prepare('UPDATE users SET name=?,avatar=?,gender=? WHERE id=?')
          .bind(String(b.name || '').slice(0, 30) || 'User', na, b.gender || null, uid)
          .run();
        let deletedDriveId = null;
        if (old && old !== na) {
          if (old.startsWith('https://res.cloudinary.com/')) {
            try {
              await destroyCloud(env, old);
            } catch (e) {}
          } else {
            deletedDriveId = extractDriveId(old);
          }
        }
        return J({ ok: 1, deleted_drive_id: deletedDriveId });
      }

      if (p === '/api/me' && m === 'DELETE') {
        const rows = (await db.prepare('SELECT img,imgs FROM posts WHERE user_id=?').bind(uid).all()).results;
        const list = rows.flatMap(urls);
        const av = (await db.prepare('SELECT avatar FROM users WHERE id=?').bind(uid).first())?.avatar;
        if (av) list.push(av);
        const fails = await destroyAllCloud(env, list);
        if (fails.length) return J({ error: 'Chưa xoá được ảnh trên Cloudinary (' + fails[0] + '). Tài khoản CHƯA bị xoá.' }, 502);
        const driveIds = list.map(extractDriveId).filter(Boolean);
        await db.batch([
          db.prepare('DELETE FROM likes WHERE post_id IN (SELECT id FROM posts WHERE user_id=?) OR user_id=?').bind(uid, uid),
          db.prepare('DELETE FROM comments WHERE post_id IN (SELECT id FROM posts WHERE user_id=?) OR user_id=?').bind(uid, uid),
          db.prepare('DELETE FROM walk_likes WHERE walk_id IN (SELECT id FROM walks WHERE user_id=?) OR user_id=?').bind(uid, uid),
          db.prepare('DELETE FROM walk_comments WHERE walk_id IN (SELECT id FROM walks WHERE user_id=?) OR user_id=?').bind(uid, uid),
          db.prepare('DELETE FROM walks WHERE user_id=?').bind(uid),
          db.prepare('DELETE FROM posts WHERE user_id=?').bind(uid),
          db.prepare('DELETE FROM body_logs WHERE user_id=?').bind(uid),
          db.prepare('DELETE FROM group_members WHERE user_id=?').bind(uid),
          db.prepare('DELETE FROM users WHERE id=?').bind(uid),
        ]);
        return J({ ok: 1, deleted_drive_ids: driveIds });
      }

      /* ===== BODY LOGS ===== */
      if (p === '/api/body' && m === 'POST') {
        const b = await req.json();
        if (!(b.weight > 0) || !(b.height > 0)) return J({ error: 'Dữ liệu sai' }, 400);
        await db
          .prepare('INSERT INTO body_logs(user_id,date,weight,height) VALUES(?,?,?,?) ON CONFLICT(user_id,date) DO UPDATE SET weight=excluded.weight,height=excluded.height')
          .bind(uid, today(), +b.weight, +b.height)
          .run();
        if (b.gender) await db.prepare('UPDATE users SET gender=? WHERE id=?').bind(b.gender, uid).run();
        return J({ ok: 1 });
      }

      /* ===== POSTS ===== */
      if (p === '/api/posts' && m === 'POST') {
        const b = await req.json();
        if (b.date !== today() && b.date !== yest()) return J({ error: 'Chỉ được đăng bài cho hôm nay hoặc đăng bù cho hôm qua' }, 400);
        if (b.date === yest() && (await db.prepare('SELECT 1 x FROM posts WHERE user_id=? AND date=?').bind(uid, b.date).first()))
          return J({ error: 'Hôm qua bạn đã có bài đăng, không cần đăng bù' }, 400);
        const arr = Array.isArray(b.imgs) ? b.imgs : b.img ? [b.img] : [];
        if (!arr.length || arr.length > 10 || new Set(arr).size !== arr.length || !arr.every((u) => okImg(env, u)))
          return J({ error: 'Dữ liệu ảnh không hợp lệ' }, 400);
        for (const u of arr) if (await used(db, u)) return J({ error: 'Ảnh này đã được dùng' }, 400);
        const r = await db
          .prepare('INSERT INTO posts(user_id,date,img,imgs,weight,height,created,title,note,min_ver,feature_tag) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
          .bind(
            uid,
            b.date,
            arr[0],
            JSON.stringify(arr),
            +b.weight > 0 ? +b.weight : null,
            +b.height > 0 ? +b.height : null,
            Date.now(),
            String(b.title || '').slice(0, 80),
            String(b.note || '').slice(0, 500),
            +b.min_ver > 0 ? +b.min_ver : 1,
            b.feature_tag ? String(b.feature_tag).slice(0, 32) : null
          )
          .run();
        return J({ ok: 1, id: r.meta.last_row_id });
      }

      if (p.match(/^\/api\/posts\/\d+$/) && m === 'PUT') {
        const id = +p.split('/')[3],
          b = await req.json();
        const row = await db.prepare('SELECT img,imgs FROM posts WHERE id=? AND user_id=?').bind(id, uid).first();
        if (!row) return J({ error: 'Không tìm thấy bài' }, 404);
        const old = urls(row);
        const title = String(b.title || '').slice(0, 80),
          note = String(b.note || '').slice(0, 500);
        const w = +b.weight > 0 ? +b.weight : null,
          h = +b.height > 0 ? +b.height : null;
        if (Array.isArray(b.imgs)) {
          const arr = b.imgs;
          if (!arr.length || arr.length > 10 || new Set(arr).size !== arr.length || !arr.every((u) => okImg(env, u)))
            return J({ error: 'Dữ liệu ảnh sai' }, 400);
          for (const u of arr) if (!old.includes(u) && (await used(db, u))) return J({ error: 'Ảnh này đã được dùng' }, 400);
          await db
            .prepare('UPDATE posts SET title=?,note=?,weight=?,height=?,img=?,imgs=? WHERE id=? AND user_id=?')
            .bind(title, note, w, h, arr[0], JSON.stringify(arr), id, uid)
            .run();
          const removed = old.filter((u) => !arr.includes(u));
          for (const u of removed) {
            if (u.startsWith('https://res.cloudinary.com/')) {
              try {
                await destroyCloud(env, u);
              } catch (e) {}
            }
          }
          return J({ ok: 1, deleted_drive_ids: removed.map(extractDriveId).filter(Boolean) });
        }
        await db.prepare('UPDATE posts SET title=?,note=?,weight=?,height=? WHERE id=? AND user_id=?').bind(title, note, w, h, id, uid).run();
        return J({ ok: 1, deleted_drive_ids: [] });
      }

      if (p.match(/^\/api\/posts\/\d+$/) && m === 'DELETE') {
        const id = +p.split('/')[3];
        const r = await db.prepare('SELECT img,imgs FROM posts WHERE id=? AND user_id=?').bind(id, uid).first();
        if (!r) return J({ error: 'Không tìm thấy bài' }, 404);
        const list = urls(r);
        const fails = await destroyAllCloud(env, list);
        if (fails.length) return J({ error: 'Chưa xoá được ảnh trên Cloudinary (' + fails[0] + '). Bài CHƯA bị xoá.' }, 502);
        await db.batch([
          db.prepare('DELETE FROM likes WHERE post_id=?').bind(id),
          db.prepare('DELETE FROM comments WHERE post_id=?').bind(id),
          db.prepare('DELETE FROM posts WHERE id=? AND user_id=?').bind(id, uid),
        ]);
        return J({ ok: 1, deleted_drive_ids: list.map(extractDriveId).filter(Boolean) });
      }

      /* ===== WALKS (GPS TRACKING) ===== */
      if (p === '/api/walks' && m === 'POST') {
        const b = await req.json();
        const dist = +b.distance || 0;
        const dur = Math.max(1, Math.round(+b.duration || 0));
        if (dist < 0 || dur < 1) return J({ error: 'Dữ liệu buổi tập không hợp lệ' }, 400);
        const routeStr = typeof b.route === 'string' ? b.route : JSON.stringify(b.route || []);
        if (routeStr.length > 180000) return J({ error: 'Dữ liệu lộ trình quá lớn' }, 400);
        const started = +b.started > 0 ? Math.floor(+b.started) : Date.now() - dur * 1000;
        const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? b.date : new Date(started + 7 * 36e5).toISOString().slice(0, 10);
        const activity = String(b.activity || 'Walk').slice(0, 24);
        const steps = Math.max(0, Math.round(+b.steps || 0));
        const calories = Math.max(0, Math.round(+b.calories || 0));
        const elevGain = Math.max(0, Math.round((+b.elev_gain || 0) * 10) / 10);
        const avgPace = +b.avg_pace > 0 ? Math.round(+b.avg_pace) : dist > 0.01 ? Math.round(dur / dist) : 0;
        const note = String(b.note || '').slice(0, 300);
        const r = await db
          .prepare(
            'INSERT INTO walks(user_id,date,activity,started,duration,distance,steps,calories,elev_gain,avg_pace,route,note,created,min_ver) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
          )
          .bind(uid, dateStr, activity, started, dur, Math.round(dist * 1000) / 1000, steps, calories, elevGain, avgPace, routeStr, note, Date.now(), 2)
          .run();
        return J({ ok: 1, id: r.meta.last_row_id });
      }

      if (p.match(/^\/api\/walks\/\d+$/) && m === 'DELETE') {
        const id = +p.split('/')[3];
        const w = await db.prepare('SELECT id FROM walks WHERE id=? AND user_id=?').bind(id, uid).first();
        if (!w) return J({ error: 'Không tìm thấy buổi tập' }, 404);
        await db.batch([
          db.prepare('DELETE FROM walk_likes WHERE walk_id=?').bind(id),
          db.prepare('DELETE FROM walk_comments WHERE walk_id=?').bind(id),
          db.prepare('DELETE FROM walks WHERE id=? AND user_id=?').bind(id, uid),
        ]);
        return J({ ok: 1 });
      }

      if (p === '/api/walk-like' && m === 'POST') {
        const { walk_id } = await req.json();
        const w = await db.prepare('SELECT user_id FROM walks WHERE id=?').bind(+walk_id).first();
        if (!w || !(await canAccessUser(db, uid, w.user_id))) return J({ error: 'Buổi tập không tồn tại' }, 404);
        const d = await db.prepare('DELETE FROM walk_likes WHERE walk_id=? AND user_id=?').bind(+walk_id, uid).run();
        if (!d.meta.changes) await db.prepare('INSERT INTO walk_likes(walk_id,user_id) VALUES(?,?)').bind(+walk_id, uid).run();
        return J({ ok: 1 });
      }

      if (p === '/api/walk-comments' && m === 'POST') {
        const b = await req.json(),
          t = String(b.text || '').trim().slice(0, 300);
        if (!t) return J({ error: 'Bình luận trống' }, 400);
        const w = await db.prepare('SELECT user_id FROM walks WHERE id=?').bind(+b.walk_id).first();
        if (!w || !(await canAccessUser(db, uid, w.user_id))) return J({ error: 'Buổi tập không tồn tại' }, 404);
        await db.prepare('INSERT INTO walk_comments(walk_id,user_id,text,created) VALUES(?,?,?,?)').bind(+b.walk_id, uid, t, Date.now()).run();
        return J({ ok: 1 });
      }

      if (p.match(/^\/api\/walk-comments\/\d+$/) && m === 'DELETE') {
        await db
          .prepare('DELETE FROM walk_comments WHERE id=? AND (user_id=? OR walk_id IN (SELECT id FROM walks WHERE user_id=?))')
          .bind(+p.split('/')[3], uid, uid)
          .run();
        return J({ ok: 1 });
      }

      /* ===== IMPORT / RESTORE ===== */
      if (p === '/api/import' && m === 'POST') {
        const b = await req.json(),
          T = today(),
          D = /^\d{4}-\d{2}-\d{2}$/;
        let added = 0,
          skipped = 0,
          logs = 0,
          walksAdded = 0;
        for (const x of (Array.isArray(b.posts) ? b.posts : []).slice(0, 5)) {
          const arr = Array.isArray(x.imgs) ? x.imgs : [],
            created = +x.created > 0 ? Math.floor(+x.created) : Date.now();
          if (!D.test(String(x.date || '')) || x.date > T || !arr.length || arr.length > 10 || new Set(arr).size !== arr.length || !arr.every((u) => okImg(env, u))) {
            skipped++;
            continue;
          }
          if (await db.prepare('SELECT 1 x FROM posts WHERE user_id=? AND date=? AND created=?').bind(uid, x.date, created).first()) {
            skipped++;
            continue;
          }
          let dup = false;
          for (const u of arr) if (await used(db, u)) dup = true;
          if (dup) {
            skipped++;
            continue;
          }
          await db
            .prepare('INSERT INTO posts(user_id,date,img,imgs,weight,height,created,title,note,min_ver) VALUES(?,?,?,?,?,?,?,?,?,1)')
            .bind(uid, x.date, arr[0], JSON.stringify(arr), +x.weight > 0 ? +x.weight : null, +x.height > 0 ? +x.height : null, created, String(x.title || '').slice(0, 80), String(x.note || '').slice(0, 500))
            .run();
          added++;
        }
        const ls = (Array.isArray(b.logs) ? b.logs : []).slice(0, 300).filter((l) => D.test(String(l.date || '')) && l.date <= T && +l.weight > 0 && +l.height > 0);
        if (ls.length) {
          const rs = await db.batch(
            ls.map((l) => db.prepare('INSERT INTO body_logs(user_id,date,weight,height) VALUES(?,?,?,?) ON CONFLICT(user_id,date) DO NOTHING').bind(uid, l.date, +l.weight, +l.height))
          );
          logs = rs.reduce((n, r) => n + (r.meta?.changes || 0), 0);
        }
        for (const w of (Array.isArray(b.walks) ? b.walks : []).slice(0, 30)) {
          if (!D.test(String(w.date || '')) || !(+w.started > 0)) continue;
          if (await db.prepare('SELECT 1 x FROM walks WHERE user_id=? AND started=?').bind(uid, +w.started).first()) continue;
          const routeStr = typeof w.route === 'string' ? w.route : JSON.stringify(w.route || []);
          await db
            .prepare(
              'INSERT INTO walks(user_id,date,activity,started,duration,distance,steps,calories,elev_gain,avg_pace,route,note,created,min_ver) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,2)'
            )
            .bind(
              uid,
              w.date,
              String(w.activity || 'Walk').slice(0, 24),
              Math.floor(+w.started),
              Math.max(1, Math.round(+w.duration || 1)),
              +w.distance || 0,
              Math.round(+w.steps || 0),
              Math.round(+w.calories || 0),
              +w.elev_gain || 0,
              Math.round(+w.avg_pace || 0),
              routeStr.slice(0, 180000),
              String(w.note || '').slice(0, 300),
              +w.created || Date.now()
            )
            .run();
          walksAdded++;
        }
        return J({ added, skipped, logs, walks: walksAdded });
      }

      /* ===== POST LIKES & COMMENTS ===== */
      if (p === '/api/like' && m === 'POST') {
        const { post_id } = await req.json();
        const postRow = await db.prepare('SELECT user_id FROM posts WHERE id=?').bind(+post_id).first();
        if (!postRow || !(await canAccessUser(db, uid, postRow.user_id))) return J({ error: 'Bài không tồn tại' }, 404);
        const d = await db.prepare('DELETE FROM likes WHERE post_id=? AND user_id=?').bind(+post_id, uid).run();
        if (!d.meta.changes) await db.prepare('INSERT INTO likes(post_id,user_id) VALUES(?,?)').bind(+post_id, uid).run();
        return J({ ok: 1 });
      }

      if (p === '/api/comments' && m === 'POST') {
        const b = await req.json(),
          t = String(b.text || '').trim().slice(0, 300);
        if (!t) return J({ error: 'Bình luận trống' }, 400);
        const postRow = await db.prepare('SELECT user_id FROM posts WHERE id=?').bind(+b.post_id).first();
        if (!postRow || !(await canAccessUser(db, uid, postRow.user_id))) return J({ error: 'Bài không tồn tại' }, 404);
        await db.prepare('INSERT INTO comments(post_id,user_id,text,created) VALUES(?,?,?,?)').bind(+b.post_id, uid, t, Date.now()).run();
        return J({ ok: 1 });
      }

      if (p.match(/^\/api\/comments\/\d+$/) && m === 'DELETE') {
        await db
          .prepare('DELETE FROM comments WHERE id=? AND (user_id=? OR post_id IN (SELECT id FROM posts WHERE user_id=?))')
          .bind(+p.split('/')[3], uid, uid)
          .run();
        return J({ ok: 1 });
      }
    } catch (e) {
      return J({ error: String(e) }, 500);
    }
    return J({ error: 'not found' }, 404);
  },
};
