/* 进度、自测、复习、多端自动同步（公共 JSON 存储 textdb.dev，内置随机 ID，无需注册/登录/填 token）+ 首页/复习直通跳转
   断网也能记，联网自动补同步；本机 localStorage 永远是主副本，远端只是两头对账的地方。 */
(function (w, d) {
  var VER = 'cloud1 · 2026-12-09';
  var K_STATE = 'agentbook.v3', K_V2 = 'agentbook.v2', K_CFG = 'agentbook.cloud.v1', K_OLDCFG = 'agentbook.sync.v1';
  var IV = [2, 7, 30, 60];
  var STORE = 'https://textdb.dev/api/data/';
  var DOCID = 'abk46-caf074e4fdf6a304de4e26d9';          /* 内置同步 ID：两台设备打开页面就用同一个，谁都不用填 */
  var LEGACY_API = 'https://api.github.com', LEGACY_FILE = 'agentbook-progress.json';

  /* ---------- 时间小工具 ---------- */
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function iso(dt) { return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate()); }
  function today() { return iso(new Date()); }
  function nowISO() { return new Date().toISOString(); }
  function dISO(s) { var dt = new Date(String(s) + 'T00:00:00'); return isNaN(dt) ? nowISO() : dt.toISOString(); }
  function addDays(s, n) { var dt = new Date(s + 'T00:00:00'); dt.setDate(dt.getDate() + n); return iso(dt); }
  function days(a, b) { return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000); }
  function dateOf(t) { if (!t) return today(); var dt = new Date(t); return isNaN(dt) ? String(t).slice(0, 10) : iso(dt); }
  function timeOf(t) { if (!t) return '—'; var dt = new Date(t); if (isNaN(dt)) return '—'; return pad(dt.getMonth() + 1) + '-' + pad(dt.getDate()) + ' ' + pad(dt.getHours()) + ':' + pad(dt.getMinutes()); }
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* ---------- 本机存储是否可用 ---------- */
  var storeOk = true;
  try { w.localStorage.setItem('agentbook.probe', '1'); w.localStorage.removeItem('agentbook.probe'); }
  catch (e) { storeOk = false; }

  /* ---------- 本机进度状态 ---------- */
  function blank() { return { v: 3, d: {}, rv: {}, rec: {}, del: {} }; }
  function ent(x, o) { if (typeof x === 'string') return { t: dISO(x), o: o || '旧版' }; if (x && x.t) return { t: x.t, o: x.o || o || '' }; return { t: '', o: o || '' }; }
  function load() {
    var raw = null, s = null;
    try { raw = JSON.parse(w.localStorage.getItem(K_STATE)); } catch (e) { }
    if (raw && raw.d) { s = raw; s.d = s.d || {}; s.rv = s.rv || {}; s.rec = s.rec || {}; s.del = s.del || {}; return s; }
    s = blank();
    var v2 = null;
    try { v2 = JSON.parse(w.localStorage.getItem(K_V2)); } catch (e) { }
    if (v2 && v2.d) {
      Object.keys(v2.d).forEach(function (k) { s.d[k] = { t: dISO(v2.d[k]), o: '旧版记录' }; });
      Object.keys(v2.rv || {}).forEach(function (k) { s.rv[k] = (v2.rv[k] || []).map(function (x) { return { t: dISO(x), o: '旧版记录' }; }); });
      Object.keys(v2.rec || {}).forEach(function (k) { var r = v2.rec[k] || {}; s.rec[k] = { got: r.got || '', stuck: r.stuck || '', t: '' }; });
      save();
    }
    return s;
  }
  var S = load();
  function save() { try { w.localStorage.setItem(K_STATE, JSON.stringify(S)); } catch (e) { storeOk = false; } }

  /* ---------- 同步配置：只存在这台设备的 localStorage ---------- */
  function guessName() {
    var ua = (w.navigator && w.navigator.userAgent) || '';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iPhone/iPad';
    if (/Android/i.test(ua)) return 'Android';
    if (/Macintosh/i.test(ua)) return 'Mac';
    if (/Windows/i.test(ua)) return 'Windows';
    return '浏览器';
  }
  function loadCfg() {
    var c = null;
    try { c = JSON.parse(w.localStorage.getItem(K_CFG)); } catch (e) { }
    if (!c) c = {};
    if (!c.devId) c.devId = 'dev-' + Math.random().toString(36).slice(2, 8);
    if (!c.devName) c.devName = guessName();
    c.docId = c.docId || DOCID; c.lastSync = c.lastSync || '';
    c.lastErr = ''; c.perr = ''; c.conflicts = c.conflicts || []; c.dirty = !!c.dirty;
    return c;
  }
  var C = loadCfg();
  function saveCfg() { try { w.localStorage.setItem(K_CFG, JSON.stringify(C)); } catch (e) { storeOk = false; } }
  function configured() { return true; }                      /* 内置 ID：永远处于可同步状态 */
  function oldCfg() {                                        /* 以前配过 Gist？用来做一次性搬家 */
    try { var o = JSON.parse(w.localStorage.getItem(K_OLDCFG)); if (o && o.token && o.gistId) return o; } catch (e) { }
    return null;
  }
  function setDocId(id) { C.docId = id; C.lastErr = ''; C.perr = ''; C.lastSync = ''; C.dirty = true; saveCfg(); }
  function markDirty() { C.dirty = true; saveCfg(); paintSync(); }

  /* ---------- 学习进度读写 ---------- */
  function recOf(kp) { return S.rec[kp] || (S.rec[kp] = { got: '', stuck: '', t: '' }); }
  function rvN(kp) { return (S.rv[kp] || []).length; }
  function nextDue(kp) {
    if (!S.d[kp]) return null;
    var base = rvN(kp) ? dateOf(S.rv[kp][S.rv[kp].length - 1].t) : dateOf(S.d[kp].t);
    return addDays(base, IV[Math.min(rvN(kp), IV.length - 1)]);
  }
  function isDue(kp) { var n = nextDue(kp); return !!n && n <= today(); }
  function doneCount() { return Object.keys(S.d).length; }
  function markDone(kp, on) {
    if (on === false) {
      delete S.d[kp]; delete S.rv[kp];
      S.del[kp] = { t: nowISO(), o: C.devName };            /* 本机撤销：不推给别的设备 */
    } else if (!S.d[kp]) {
      S.d[kp] = { t: nowISO(), o: C.devName };
      S.rv[kp] = [];
      delete S.del[kp];
    }
    save(); markDirty(); render(); pushSoon(true);
  }
  function finishReview(kp) {
    S.rv[kp] = S.rv[kp] || [];
    S.rv[kp].push({ t: nowISO(), o: C.devName });
    save(); markDirty(); render(); pushSoon(true);
  }
  function touchRec(kp, kind, val) {
    var r = recOf(kp);
    r[kind] = val; r.t = nowISO();
    save(); markDirty(); pushSoon(false);
  }

  /* ---------- 合并：每个知识点取最后完成时间 ---------- */
  function payload() {
    var rv = {}, rec = {};
    Object.keys(S.rv).forEach(function (k) { if ((S.rv[k] || []).length) rv[k] = S.rv[k]; });
    Object.keys(S.rec).forEach(function (k) { var r = S.rec[k] || {}; if (r.got || r.stuck) rec[k] = r; });
    return { v: 3, app: 'agentbook', ver: VER, dev: { id: C.devId, name: C.devName }, updated: nowISO(), d: S.d, rv: rv, rec: rec };
  }
  function mergeRemote(rem) {
    var res = { add: 0, upd: 0, conf: [], kept: 0 };
    rem = rem || {};
    var rd = rem.d || {}, rrv = rem.rv || {}, rrec = rem.rec || {};
    Object.keys(rd).forEach(function (k) {
      var r = ent(rd[k], '另一台设备'), l = S.d[k];
      if (S.del[k] && (!r.t || S.del[k].t > r.t)) { res.kept++; return; }
      if (!l) { S.d[k] = r; res.add++; return; }
      if (r.t > l.t) { res.conf.push({ kp: k, win: 'remote', l: l, r: r }); S.d[k] = r; res.upd++; }
      else if (l.t > r.t) { res.conf.push({ kp: k, win: 'local', l: l, r: r }); }
    });
    Object.keys(rrv).forEach(function (k) {
      var src = rrv[k] || [];
      if (!src.length) return;                       /* 空的复习记录不留 key，避免推送里出现无意义的条目 */
      var list = S.rv[k] || (S.rv[k] = []);
      src.forEach(function (x) {
        var e = ent(x, '另一台设备'), has = false;
        for (var i = 0; i < list.length; i++) { if (list[i].t === e.t) { has = true; break; } }
        if (!has) { list.push(e); res.upd++; }
      });
      list.sort(function (a, b) { return a.t < b.t ? -1 : 1; });
    });
    Object.keys(rrec).forEach(function (k) {
      var r = rrec[k] || {}, l = S.rec[k];
      if (!l) { S.rec[k] = { got: r.got || '', stuck: r.stuck || '', t: r.t || '' }; return; }
      var newer = (r.t || '') > (l.t || '') ? r : l;
      S.rec[k] = {
        got: newer.got || l.got || r.got || '',
        stuck: newer.stuck || l.stuck || r.stuck || '',
        t: (r.t || '') > (l.t || '') ? r.t : l.t
      };
    });
    if (res.conf.length) C.conflicts = res.conf.slice(0, 30).concat(C.conflicts || []).slice(0, 30);
    return res;
  }

  /* ---------- 公共 JSON 存储读写（textdb.dev）：GET 读、POST 覆盖写，ID 就是钥匙 ---------- */
  function docUrl() { return STORE + encodeURIComponent(C.docId); }
  function probeUrl() { return STORE + encodeURIComponent(C.docId + '-selftest'); }
  function randHex(n) { var s = ''; for (var i = 0; i < n; i++) s += '0123456789abcdef'.charAt(Math.floor(Math.random() * 16)); return s; }
  function netErr(e) {
    var m = (e && (e.name || e.message)) || '';
    var err = new Error('连不上存储服务（' + (m || '网络错误') + '）');
    err.net = true; return err;
  }
  function httpErr(tag, r, t) {
    var why = r.status === 404 ? '远端还没有内容（第一次同步就是这样，会把本机进度写上去）'
      : r.status === 413 ? '内容太大，服务拒收'
        : r.status === 429 ? '请求太频繁，等一分钟会自己重试'
          : r.status >= 500 ? '存储服务暂时故障（HTTP ' + r.status + '）'
            : 'HTTP ' + r.status;
    var e = new Error(tag + '：' + why + (t ? '｜' + String(t).replace(/\s+/g, ' ').slice(0, 90) : ''));
    e.code = r.status; return e;
  }
  function cloud(url, opt) {
    if (!w.fetch) return Promise.reject(new Error('这个浏览器不支持自动同步，仍可只用本机进度'));
    opt = opt || {};
    if (typeof AbortController !== 'undefined') {
      var ctl = new AbortController(), tid = null, doneIt = false;
      var timer = setTimeout(function () { try { ctl.abort(); } catch (e) { } }, 15000);
      opt.signal = ctl.signal;
      return fetch(url, opt).then(function (r) { clearTimeout(timer); return handle(r); },
        function (e) { clearTimeout(timer); throw netErr(e); });
    }
    return fetch(url, opt).then(handle, function (e) { throw netErr(e); });
    function handle(r) {
      if (opt.method === 'POST') {
        if (r.ok || r.status === 201) return r.text();
        return r.text().then(function (t) { throw httpErr('写入失败', r, t); });
      }
      if (r.status === 404) return '';                     /* 这个 ID 还没写过：当成空文档 */
      if (!r.ok) return r.text().then(function (t) { throw httpErr('读取失败', r, t); });
      return r.text();
    }
  }
  function cloudRead() { return cloud(docUrl(), { method: 'GET', cache: 'no-store' }); }
  function cloudWrite(obj) { return cloud(docUrl(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) }); }
  function parseDoc(txt) {
    if (!txt || !String(txt).trim()) return null;
    var o = null;
    try { o = JSON.parse(txt); } catch (e) { o = null; }
    if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { o = null; } }   /* 该服务有时会把内容再编码一层 */
    if (o && typeof o === 'object') return o;
    return null;
  }
  function readRemote() {
    return cloudRead().then(function (txt) {
      var rem = parseDoc(txt);
      if (!rem && txt && String(txt).trim()) throw new Error('远端内容读不懂（可能存储服务改了返回格式）');
      return rem;
    });
  }

  var busy = false, noteTimer = null, retryTimer = null;
  function pushSoon(now) {                                   /* 勾选/写完笔记：马上推，连点则合并成一次 */
    C.dirty = true; saveCfg();
    if (now) { if (noteTimer) { clearTimeout(noteTimer); noteTimer = null; } syncNow(true); return; }
    if (noteTimer) return;
    noteTimer = setTimeout(function () { noteTimer = null; syncNow(true); }, 6000);
  }
  /* 读远端 → 按知识点取较晚一次 → 写回 → 读回来确认没有被别的设备同时覆盖 */
  function syncNow(silent) {
    if (!w.fetch) { setMsg('这个浏览器不支持自动同步，本机记录照常用'); return Promise.resolve('nofetch'); }
    if (busy) return Promise.resolve('busy');
    busy = true; C.state = 'syncing'; paintSync();
    var rounds = 0, tot = { add: 0, upd: 0 }, mine = '';
    function round() {
      rounds++;
      return readRemote().then(function (rem) {
        var res = rem ? mergeRemote(rem) : { add: 0, upd: 0, conf: [] };
        tot.add += res.add; tot.upd += res.upd;
        var pl = payload(); mine = pl.updated;
        return cloudWrite(pl).then(function () {
          return cloudRead().then(function (back) {
            var b = parseDoc(back);
            if (b && b.updated === mine) return { confirmed: true };
            if (b && rounds < 3) return round();           /* 这轮里别的设备也写了：合并后再写一遍 */
            return { confirmed: false };
          });
        });
      });
    }
    return round().then(function (r) {
      busy = false; C.state = ''; C.lastErr = ''; C.perr = ''; C.lastSync = nowISO(); C.dirty = false;
      C.lastMerge = { add: tot.add, upd: tot.upd };
      if (tot.conf && tot.conf.length) C.conflicts = tot.conf.slice(0, 30).concat(C.conflicts || []).slice(0, 30);
      saveCfg(); render();
      if (!r.confirmed) setMsg('刚写上去时另一台设备也在写，已经再合并了一次；两台都在连续点的话，多同步一次就一致。');
      else setMsg('');
      return 'ok';
    }).catch(function (err) {
      busy = false;
      var msg = (err && err.message) || String(err);
      C.lastErr = msg; C.perr = adviceFor(msg); C.state = 'err'; C.dirty = true; saveCfg(); render();
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = setTimeout(function () { retryTimer = null; syncNow(true); }, 60000);   /* 断网/故障：一分钟后再来 */
      return 'err';
    });
  }
  function adviceFor(msg) {
    msg = String(msg || '');
    if (/连不上|Failed to fetch|NetworkError|Load failed|network|abort|fetch/i.test(msg)) return '下一步：这台设备现在到不了 textdb.dev（网络不通或要走代理）。进度一直在本机，联网后会自己补同步；急着换设备可以先用下面的「同步码」。';
    if (/429|太频繁/.test(msg)) return '下一步：同步太勤了，等 1 分钟会自动重试，不用管。';
    if (/413|太大/.test(msg)) return '下一步：这次要上传的内容太大。把某几节的笔记写短一点，或先点「生成同步码」保底。';
    if (/5\d\d|暂时故障/.test(msg)) return '下一步：存储服务临时故障，等一会儿会自动重试，本机进度不受影响。';
    return '下一步：点「自检」看断在哪一环；进度一直在本机，不会丢。';
  }
  /* 一次性：把以前存在私有 Gist 里的进度合并进来，再写进新的公共存储 */
  function migrateGist() {
    var o = oldCfg();
    if (!o) { setMsg('这台设备以前没配过 Gist 同步，不用搬。'); return Promise.resolve('noold'); }
    setMsg('正在从 Gist 拉取旧进度…（只读，不会动那个 Gist）');
    return fetch(LEGACY_API + '/gists/' + o.gistId + '?per_page=1', { headers: { 'Accept': 'application/vnd.github+json', 'Authorization': 'token ' + o.token } })
      .then(function (r) {
        if (!r.ok) throw new Error('读旧 Gist 失败（HTTP ' + r.status + '，token 可能已过期）');
        return r.json();
      })
      .then(function (g) {
        var txt = (g.files && g.files[LEGACY_FILE] && g.files[LEGACY_FILE].content) || '';
        var rem = parseDoc(txt);
        var res = rem ? mergeRemote(rem) : { add: 0, upd: 0 };
        C.dirty = true; saveCfg(); render();
        setMsg('从 Gist 读到已完成 ' + Object.keys((rem && rem.d) || {}).length + ' 节，合并进本机：新增 ' + res.add + '，更新 ' + res.upd + '。正在写进新的公共存储…');
        return syncNow(true).then(function () {
          setMsg('搬完了：Gist 里的进度已合并并写进新的公共存储（新增 ' + res.add + '，更新 ' + res.upd + '）。原来那个 Gist 保持原样，以后不再用它。');
          return 'migrated';
        });
      })
      .catch(function (err) {
        setMsg('搬家失败：' + ((err && err.message) || err) + '｜' + adviceFor((err && err.message) || ''));
        return 'err';
      });
  }
  function docIdFrom(raw) {
    var s = String(raw || '').trim().replace(/^https?:\/\/[^/]+\/api\/data\//i, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
    try { s = decodeURIComponent(s); } catch (e) { }
    if (/^[A-Za-z0-9][A-Za-z0-9._-]{7,80}$/.test(s)) return s;
    return '';
  }
  function setMsg(t) { var el = d.getElementById('syncMsg'); if (el) el.textContent = t || ''; }

  /* ---------- 直通跳转：从首页/复习直接落到正文 ---------- */
  function reveal(kp, toQuiz) {
    var art = d.getElementById('l-' + kp);
    if (!art) return false;
    show('catalog');
    art.hidden = false;
    var tgt = art;
    if (toQuiz) { var q = art.querySelector('.quiz'); if (q) tgt = q; }
    try { if (tgt.scrollIntoView) tgt.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { }
    try { tgt.classList.add('flash'); setTimeout(function () { tgt.classList.remove('flash'); }, 1500); } catch (e) { }
    return true;
  }

  /* ---------- 自检：把「以为同步了其实没有」的原因摆出来 ---------- */
  function selfCheck() {
    var out = [], ok = function (t) { out.push('✅ ' + t); }, bad = function (t) { out.push('⛔ ' + t); };
    out.push('自检 ' + VER + ' ｜ ' + timeOf(nowISO()));
    storeOk ? ok('本机存储可写（进度和设置能存住）') : bad('本机存储不可写：隐私模式或浏览器限制，进度会丢。请用 Chrome/Edge 打开，或改用线上页面。');
    out.push('同步 ID：' + C.docId + (C.docId === DOCID ? '（内置，两台设备都不用填）' : '（自定义，另一台设备要填同一串）'));
    out.push('远端地址：' + docUrl());
    if (!w.fetch) { bad('这个浏览器不支持 fetch，无法自动同步（本机记录仍可用）。'); paintDiag(out); return Promise.resolve(out); }
    return readRemote().then(function (rem) {
      out.push('✅ 能读到远端：里面已完成 ' + Object.keys((rem && rem.d) || {}).length + ' 节' + (rem ? '' : '（还是空的，第一次同步会把本机进度写上去）') + '，本机 ' + doneCount() + ' 节。');
      return cloud(probeUrl(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: nowISO(), from: C.devName }) })
        .then(function () { return cloud(probeUrl(), { method: 'GET', cache: 'no-store' }); })
        .then(function (t2) {
          var p = parseDoc(t2);
          if (p && p.from) ok('能写入能读回（用的是另建的自检 ID，不动你的进度）'); else bad('写进去了但读回来不对。');
        });
    }).then(function () {
      return syncNow(true);
    }).then(function () {
      if (C.lastErr) bad('正式同步没跑通：' + C.lastErr + '｜' + (C.perr || ''));
      else ok('完整链路跑通：本机与远端已合并且一致，上次同步 ' + timeOf(C.lastSync));
    }).catch(function (err) {
      out.push('⛔ 失败：' + ((err && err.message) || err));
      out.push('→ ' + adviceFor((err && err.message) || ''));
    }).then(function () { paintDiag(out); });
  }
  function paintDiag(lines) {
    var dl = d.getElementById('diagList');
    if (dl) dl.innerHTML = '<div class="card"><h3>自检结果</h3>' + lines.map(function (x) { return '<div class="row">' + esc(x) + '</div>'; }).join('') + '</div>';
    setMsg('看完这份自检就知道卡在哪一环；仍不对就把这几行发给助手。');
  }

  /* ---------- 状态显示 ---------- */
  function paintSync() {
    var line = d.getElementById('syncLine');
    if (line) {
      var txt, cls = 'ok';
      if (!storeOk) { txt = '这台设备不让网页存数据：进度存不住，请换 Chrome/Edge 打开，或改用线上页面'; cls = 'bad'; }
      else if (C.state === 'syncing') { txt = '正在同步…'; cls = 'warn'; }
      else if (C.lastErr) { txt = '同步失败：' + C.lastErr + '｜' + (C.perr || ''); cls = 'bad'; }
      else if (C.dirty) { txt = '有未推送改动，正在自动补同步（点「立即同步」可以催一下）'; cls = 'warn'; }
      else if (C.lastSync) { txt = '已同步 · 上次 ' + timeOf(C.lastSync) + ' ｜ 本机 ' + doneCount() + ' 节已完成'; }
      else { txt = '还没同步过：打开页面就会自动同步（本机已记 ' + doneCount() + ' 节）'; cls = 'warn'; }
      line.innerHTML = '<span class="pill ' + (cls === 'bad' ? 'due' : cls === 'warn' ? '' : 'ok') + '">' + esc(txt) + '</span>';
    }
    var meta = d.getElementById('syncMeta');
    if (meta) {
      meta.textContent = '设备：' + (C.devName || '') + ' ｜ 上次同步：' + (C.lastSync ? timeOf(C.lastSync) : '—')
        + ' ｜ 未推送改动：' + (C.dirty ? '有' : '无')
        + (C.lastMerge ? ' ｜ 上次合并：新增 ' + C.lastMerge.add + '，更新 ' + C.lastMerge.upd : '');
    }
    var dl0 = d.getElementById('docLine');
    if (dl0) dl0.textContent = '同步 ID：' + C.docId + (C.docId === DOCID ? '（内置，两台设备都不用填）' : '（自定义：另一台设备要填同一串）');
    var dl = d.getElementById('conflictList');
    if (dl) {
      var cs = (C.conflicts || []).slice(0, 8);
      dl.innerHTML = cs.length ? '<p class="sub">最近合并里被改写的知识点（同一个知识点两台设备都做过，取较晚的那次）：</p>' + cs.map(function (c) {
        var L = (w.LESSON_META || []).filter(function (x) { return x.id === c.kp; })[0] || { o: '?', t: c.kp };
        return '<div class="row">第 ' + esc(L.o) + ' 节 ' + esc(L.t) + '：' + (c.win === 'local'
          ? '本机 ' + esc(c.l.o || '') + ' ' + timeOf(c.l.t) + ' 覆盖了 ' + esc(c.r.o || '另一台设备') + ' 的 ' + timeOf(c.r.t)
          : esc(c.r.o || '另一台设备') + ' ' + timeOf(c.r.t) + ' 覆盖了本机的 ' + timeOf(c.l.t)) + '</div>';
      }).join('') : '';
    }
    var vline = d.getElementById('verLine');
    if (vline) vline.textContent = '页面版本 ' + VER;
    var dn = d.getElementById('devInput');
    if (dn && d.activeElement !== dn) dn.value = C.devName || '';
    var di = d.getElementById('docInput');
    if (di && d.activeElement !== di && !di.dataset.touched) di.value = (C.docId === DOCID ? '' : C.docId);
    var gm = d.getElementById('gistMigrate');
    if (gm) gm.hidden = !oldCfg();
    var btn = d.getElementById('syncNow');
    if (btn) btn.textContent = C.state === 'syncing' ? '同步中…' : '立即同步';
  }

  /* ---------- 页面渲染 ---------- */
  function label(kp) {
    if (!S.d[kp]) return '<span class="pill">未学</span>';
    if (isDue(kp)) return '<span class="pill due">待复习 ' + nextDue(kp) + '</span>';
    return '<span class="pill ok">已完成 ' + dateOf(S.d[kp].t) + '</span>';
  }
  function render() {
    var M = w.LESSON_META || [];
    M.forEach(function (L) {
      var el = d.getElementById('c-' + L.id);
      if (el) {
        var b = el.querySelector('.stat'); if (b) b.innerHTML = label(L.id);
        var cb = el.querySelector('input.done'); if (cb) cb.checked = !!S.d[L.id];
      }
      var art = d.getElementById('l-' + L.id);
      if (art) {
        var st = art.querySelector('.stat'); if (st) st.innerHTML = label(L.id);
        var cb2 = art.querySelector('input.done'); if (cb2) cb2.checked = !!S.d[L.id];
        var r = S.rec[L.id] || { got: '', stuck: '' }, g = art.querySelector('.rec-got'), s2 = art.querySelector('.rec-stuck');
        if (g && g.value !== r.got && !g.dataset.touched) g.value = r.got;
        if (s2 && s2.value !== r.stuck && !s2.dataset.touched) s2.value = r.stuck;
      }
    });
    var due = M.filter(function (L) { return isDue(L.id); });
    var first = M.filter(function (L) { return !S.d[L.id]; })[0];
    var h = d.getElementById('hero');
    if (h) {
      var minutes = 0, parts = [];
      if (first) { parts.push('新课 1 节'); minutes += 10; }
      if (due.length) { parts.push('复习 ' + due.length + ' 节'); minutes += Math.min(due.length, 4) * 3; }
      parts.push('随手记 2 分钟'); minutes += 2;
      h.innerHTML =
        '<div class="now">' + (first ? '现在学：' + esc(first.t) + '（第 ' + first.o + ' 节）' : '46 节都学完了，今天只做复习') + '</div>' +
        '<div class="meta">今日建议用时约 ' + minutes + ' 分钟：' + parts.join(' + ') + '</div>' +
        '<div class="meta">' + (due.length ? due.length + ' 节到期复习，下面可以直接跳过去。' : '没有到期复习。') + '</div>' +
        '<p class="jumprow">' +
        (first ? '<button class="btn primary big" data-goto="' + first.id + '">直接开始这一节 →</button>' : '<button class="btn primary big" data-tab="review">去做今天的复习 →</button>') +
        (due.length ? '<button class="btn ghost" data-tab="review">看复习清单（' + due.length + '）</button>' : '') +
        '<button class="btn ghost small" data-tab="catalog">回目录</button>' +
        '</p>' +
        '<div class="meta sub">点按钮会直接跳到这一节的正文（要点 + 动手任务 + 回忆题），不用自己找。</div>';
    }
    var rl = d.getElementById('reviewList');
    if (rl) rl.innerHTML = due.length ? due.map(function (L) {
      return '<div class="card"><h3>' + L.o + '. ' + esc(L.t) + '</h3>' +
        '<div class="row">上次完成 ' + dateOf(S.d[L.id].t) + '，应复习 ' + nextDue(L.id) + '（D+' + days(dateOf(S.d[L.id].t), today()) + '）</div>' +
        '<p class="row">不看答案，回答这节的 ' + L.qn + ' 道回忆题。</p>' +
        '<p class="jumprow"><button class="btn primary" data-goto-quiz="' + L.id + '">直接跳去复习 →</button> ' +
        '<button class="btn ghost small" data-goto="' + L.id + '">看要点</button> ' +
        '<button class="btn ghost small" data-rvdone="' + L.id + '">完成复习</button> ' + label(L.id) + '</p></div>';
    }).join('') : '<p class="sub">今天没有到期复习。学完一节后会在第 2、7、30 天提醒你回来做回忆题。</p>';
    var rcount = d.getElementById('reviewCount');
    if (rcount) rcount.textContent = due.length ? '（' + due.length + '）' : '';
    var pct = d.getElementById('progressBar');
    if (pct) { var doneN = M.filter(function (L) { return S.d[L.id]; }).length; pct.textContent = '已完成 ' + doneN + ' / ' + M.length + ' 节'; }
    var rl2 = d.getElementById('recList');
    if (rl2) rl2.innerHTML = Object.keys(S.rec).filter(function (k) { return S.rec[k].got || S.rec[k].stuck; }).sort().map(function (k) {
      var L = M.filter(function (x) { return x.id === k; })[0] || { t: k, o: '' };
      return '<div class="card"><h3>' + L.o + '. ' + esc(L.t) + '</h3><div class="row">学到了：' + esc(S.rec[k].got || '—') + '</div><div class="row">卡在：' + esc(S.rec[k].stuck || '—') + '</div>' +
        '<p class="jumprow"><button class="btn ghost small" data-goto="' + k + '">回这一节</button></p></div>';
    }).join('') || '<p class="sub">还没有学习记录。每节底部有两行手写框，写完自动存在本机、并同步到公共存储里那一份。</p>';
    addBackLinks();
    paintSync();
  }
  function addBackLinks() {
    var M = w.LESSON_META || [];
    M.forEach(function (L) {
      var art = d.getElementById('l-' + L.id);
      if (!art || art.querySelector('.backrow')) return;
      var p = d.createElement('p');
      p.className = 'jumprow backrow';
      p.innerHTML = '<button class="btn ghost small" data-tab="catalog">← 回目录</button> <button class="btn ghost small" data-tab="today">回今日</button>' +
        (S.d[L.id] ? '' : ' <button class="btn small donebtn" data-kp="' + L.id + '">✓ 学完这一节</button>');
      art.appendChild(p);
    });
  }

  /* ---------- 兜底：ABP2 / ABP1 同步码 ---------- */
  function b64e(s) { return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function b64d(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return decodeURIComponent(escape(atob(s))); }
  function code() {
    var dd = {}, rv = {};
    Object.keys(S.d).forEach(function (k) { dd[k] = dateOf(S.d[k].t); });
    Object.keys(S.rv).forEach(function (k) { rv[k] = (S.rv[k] || []).map(function (x) { return dateOf(x.t); }); });
    return 'ABP2-' + b64e(JSON.stringify({ v: 2, t: today(), d: dd, rv: rv, rec: S.rec }));
  }
  function mergeCode(raw) {
    var txt = (raw || '').trim(), add = 0;
    if (txt.indexOf('ABP2-') === 0) {
      var o = JSON.parse(b64d(txt.slice(5)));
      Object.keys(o.d || {}).forEach(function (k) { if (!S.d[k] && !S.del[k]) { S.d[k] = { t: dISO(o.d[k]), o: '同步码' }; add++; } });
      Object.keys(o.rv || {}).forEach(function (k) {
        S.rv[k] = S.rv[k] || [];
        (o.rv[k] || []).forEach(function (x) {
          var t = dISO(x), has = false;
          for (var i = 0; i < S.rv[k].length; i++) { if (S.rv[k][i].t === t) { has = true; break; } }
          if (!has) S.rv[k].push({ t: t, o: '同步码' });
        });
        S.rv[k].sort(function (a, b) { return a.t < b.t ? -1 : 1; });
      });
      Object.keys(o.rec || {}).forEach(function (k) { var r = recOf(k); if (!r.got && o.rec[k].got) r.got = o.rec[k].got; if (!r.stuck && o.rec[k].stuck) r.stuck = o.rec[k].stuck; });
    } else if (txt.indexOf('ABP1-') === 0) {
      var p = JSON.parse(b64d(txt.slice(5))), m = {};
      (p.o || []).forEach(function (n) { m[String(n).replace(/^0+/, '')] = 1; });
      (w.LESSON_META || []).forEach(function (L) { if (m[String(L.o).replace(/^0+/, '')] && !S.d[L.id]) { S.d[L.id] = { t: dISO(p.t || today()), o: '同步码' }; add++; } });
    } else { throw new Error('同步码格式不对（应以 ABP2- 开头）'); }
    save(); markDirty(); render(); pushSoon(true);
    return add;
  }
  function overwrite(raw) {
    var txt = (raw || '').trim();
    if (txt.indexOf('ABP2-') !== 0) throw new Error('覆盖导入需要 ABP2 同步码');
    var o = JSON.parse(b64d(txt.slice(5))), n = blank();
    Object.keys(o.d || {}).forEach(function (k) { n.d[k] = { t: dISO(o.d[k]), o: '同步码' }; });
    Object.keys(o.rv || {}).forEach(function (k) { n.rv[k] = (o.rv[k] || []).map(function (x) { return { t: dISO(x), o: '同步码' }; }); });
    Object.keys(o.rec || {}).forEach(function (k) { var r = o.rec[k] || {}; n.rec[k] = { got: r.got || '', stuck: r.stuck || '', t: '' }; });
    n.del = S.del; S = n; save(); markDirty(); render(); pushSoon(true);
  }

  /* ---------- 事件 ---------- */
  function onQuiz(e) {
    var b = e.target.closest ? e.target.closest('.opt') : null; if (!b) return;
    var box = b.closest('.quiz'), a = +box.dataset.a, i = +b.dataset.i, fb = box.querySelector('.fb');
    Array.prototype.forEach.call(box.querySelectorAll('.opt'), function (o) { o.classList.remove('good', 'wrong'); o.disabled = false; });
    if (i === a) { b.classList.add('good'); fb.textContent = '对了。' + (box.dataset.why || ''); }
    else { b.classList.add('wrong'); var g = box.querySelector('.opt[data-i="' + a + '"]'); if (g) g.classList.add('good'); fb.textContent = '再想想。正确答案是上面标绿的那条。' + (box.dataset.why || ''); }
    box.dataset.tried = '1';
  }
  function onClick(e) {
    var t = e.target;
    if (t.dataset && t.dataset.goto) { reveal(t.dataset.goto, false); return; }
    if (t.dataset && t.dataset.gotoQuiz) { reveal(t.dataset.gotoQuiz, true); return; }
    if (t.dataset && t.dataset.rvdone) { finishReview(t.dataset.rvdone); return; }
    if (t.classList.contains('donebtn')) { var kp = t.dataset.kp, on = !S.d[kp]; markDone(kp, on); t.textContent = on ? '↺ 撤销完成' : '✓ 学完这一节'; }
    if (t.id === 'expBtn') { d.getElementById('expCode').value = code(); }
    if (t.id === 'impMerge' || t.id === 'impOver') {
      try {
        var v = d.getElementById('impCode').value;
        if (t.id === 'impMerge') { var n = mergeCode(v); d.getElementById('impMsg').textContent = '已合并，新增 ' + n + ' 节完成记录。'; }
        else { overwrite(v); d.getElementById('impMsg').textContent = '已按同步码整体覆盖。'; }
        render();
      } catch (err) { d.getElementById('impMsg').textContent = '导入失败：' + err.message; }
    }
    if (t.id === 'syncNow') { setMsg(''); syncNow(); }
    if (t.id === 'selfCheck') selfCheck();
    if (t.id === 'genDoc') {
      var nid = 'abk46-' + randHex(12);
      setDocId(nid); render(); setMsg('已换成新 ID：' + nid + '。把这一串抄到另一台设备「高级」里点「用这个 ID」，两台就同步到同一份了。');
      syncNow(true);
    }
    if (t.id === 'useDoc') {
      var di = d.getElementById('docInput'), id = docIdFrom((di && di.value) || '');
      if (!id) { setMsg('这串看着不对：同步 ID 是字母数字加短横线，至少 8 位（也可以直接粘远端地址）。'); return; }
      setDocId(id); render(); setMsg('已换成这个 ID，正在同步…'); syncNow(true);
    }
    if (t.id === 'resetDoc') { setDocId(DOCID); render(); setMsg('已恢复内置 ID。两台设备都恢复内置，才会互相同步。'); syncNow(true); }
    if (t.id === 'migrateGist') migrateGist();
    if (t.id === 'forgetSync') {
      C.lastErr = ''; C.perr = ''; C.lastSync = ''; C.dirty = false; C.state = ''; C.lastMerge = null; C.conflicts = [];
      saveCfg(); setMsg('已清空本机的同步状态（进度还在本机；下次打开页面会重新和远端对账）。'); paintSync();
    }
    if (t.id === 'expBtn') d.getElementById('expCode').value = code();
    if (t.id === 'impMerge' || t.id === 'impOver') {
      try {
        var v = (d.getElementById('impCode') || {}).value || '';
        if (t.id === 'impMerge') { var n = mergeCode(v); d.getElementById('impMsg').textContent = '已合并，新增 ' + n + ' 节完成记录。'; }
        else { overwrite(v); d.getElementById('impMsg').textContent = '已按同步码整体覆盖。'; }
        render();
      } catch (err) { d.getElementById('impMsg').textContent = '导入失败：' + err.message; }
    }
    if (t.dataset && t.dataset.tab) { show(t.dataset.tab); }
  }
  function show(id) {
    Array.prototype.forEach.call(d.querySelectorAll('.tabs button'), function (b) { b.setAttribute('aria-selected', b.dataset.tab === id ? 'true' : 'false'); });
    Array.prototype.forEach.call(d.querySelectorAll('[data-panel]'), function (p) { p.hidden = p.dataset.panel !== id; });
    if (id !== 'catalog') Array.prototype.forEach.call(d.querySelectorAll('.lesson'), function (a) { a.hidden = true; });
  }
  function onEdit(e) {
    var t = e.target;
    if (t.classList.contains('rec-got') || t.classList.contains('rec-stuck')) {
      t.dataset.touched = '1';
      var art = t.closest('.lesson'); if (!art) return;
      touchRec(art.dataset.kp, t.classList.contains('rec-got') ? 'got' : 'stuck', t.value);
    }
    if (t.id === 'devInput') { C.devName = t.value || guessName(); saveCfg(); C.dirty = true; }
    if (t.id === 'docInput') t.dataset.touched = '1';
  }
  d.addEventListener('click', onQuiz, false);
  d.addEventListener('click', onClick, false);
  d.addEventListener('input', onEdit, false);
  d.addEventListener('change', function (e) { if (e.target.id === 'devInput') { C.devName = e.target.value || guessName(); saveCfg(); paintSync(); } }, false);
  if (d.addEventListener) d.addEventListener('visibilitychange', function () { if (!d.hidden) syncNow(true); }, false);
  if (w.addEventListener) w.addEventListener('online', function () { syncNow(true); }, false);
  function boot() {
    render();
    setTimeout(function () { syncNow(true); }, 900);                       /* 打开页面就对一次账 */
    setInterval(function () { if (C.dirty) syncNow(true); }, 90000);       /* 断网/失败时留下的改动，联网自动补 */
  }
  if (d.readyState !== 'loading') boot(); else d.addEventListener('DOMContentLoaded', boot);
  w.ABP = {
    VER: VER, state: S, cfg: C, save: save, saveCfg: saveCfg, render: render, paintSync: paintSync,
    markDone: markDone, finishReview: finishReview, code: code, merge: mergeCode, overwrite: overwrite,
    mergeRemote: mergeRemote, payload: payload, syncNow: syncNow, selfCheck: selfCheck, docUrl: docUrl,
    docIdFrom: docIdFrom, setDocId: setDocId, migrateGist: migrateGist, oldCfg: oldCfg, DOCID: DOCID, STORE: STORE,
    nextDue: nextDue, isDue: isDue, show: show, reveal: reveal, dateOf: dateOf, cloudRead: cloudRead,
    adviceFor: adviceFor, setMsg: setMsg, pushSoon: pushSoon, doneCount: doneCount, randHex: randHex, readRemote: readRemote
  };
})(window, document);
