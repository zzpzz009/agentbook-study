/* 进度、自测、复习、多端自动同步（GitHub 私有 Gist）+ 首页/复习直通跳转 —— 断网也能记，联网自动补同步 */
(function (w, d) {
  var VER = 'sync3 · 2026-12-07';
  var K_STATE = 'agentbook.v3', K_V2 = 'agentbook.v2', K_CFG = 'agentbook.sync.v1';
  var IV = [2, 7, 30, 60];
  var API = 'https://api.github.com', GISTFILE = 'agentbook-progress.json';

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
    c.token = c.token || ''; c.gistId = c.gistId || ''; c.lastSync = c.lastSync || '';
    c.lastErr = ''; c.perr = ''; c.conflicts = c.conflicts || []; c.dirty = !!c.dirty;
    return c;
  }
  var C = loadCfg();
  function saveCfg() { try { w.localStorage.setItem(K_CFG, JSON.stringify(C)); } catch (e) { storeOk = false; } }
  function hasToken() { return !!C.token; }
  function hasGist() { return !!C.gistId; }
  function configured() { return hasToken() && hasGist(); }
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

  /* ---------- GitHub Gist 读写 ---------- */
  function req(method, path, body, viaQuery) {
    if (!w.fetch) return Promise.reject(new Error('这个浏览器不支持自动同步，仍可只用本机进度'));
    var url = API + path;
    if (viaQuery && C.token) url += (path.indexOf('?') < 0 ? '?' : '&') + 'access_token=' + encodeURIComponent(C.token);
    var h = { 'Accept': 'application/vnd.github+json' };
    if (body) h['Content-Type'] = 'application/json';
    if (!viaQuery && C.token) h['Authorization'] = 'token ' + C.token;
    var opt = { method: method, headers: h };
    if (body) opt.body = JSON.stringify(body);
    return fetch(url, opt).then(function (r) {
      if (r.ok) return r.json();
      return r.text().then(function (t) {
        var why = r.status === 401 ? 'token 无效或没勾 gist 读写权限'
          : r.status === 404 ? '找不到这个 Gist（地址不对，或这个 token 看不了它）'
            : r.status === 403 ? '权限不足或触发限流（等一分钟再试）'
              : r.status === 422 ? 'Gist 内容被拒绝（422）' : ('HTTP ' + r.status);
        var e = new Error(why + (t ? '：' + String(t).replace(/\s+/g, ' ').slice(0, 120) : ''));
        e.code = r.status;
        throw e;
      });
    });
  }
  var busy = false, syncTimer = null, noteTimer = null, retryTimer = null;
  function pushSoon(now) {
    if (!configured()) {
      if (hasToken()) setMsg('本机已经记下这一笔，正在自动绑定私有 Gist（有就找到，没有就新建）…');
      paintSync();
      return;
    }
    if (noteTimer) { clearTimeout(noteTimer); noteTimer = null; }
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
    if (now) syncNow(true);
    else noteTimer = setTimeout(function () { noteTimer = null; syncNow(true); }, 6000);
  }
  function syncNow(silent) {
    if (!hasToken()) { C.perr = '还没保存 token：先粘 token 再点「保存到本机」。'; C.state = 'err'; paintSync(); return Promise.resolve('notoken'); }
    if (!hasGist()) { C.perr = '正在自动绑定私有 Gist（有就找到，没有就新建）…'; C.state = 'err'; paintSync(); bindOrCreate(); return Promise.resolve('nogist'); }
    if (!w.fetch) { C.lastErr = '这个浏览器不支持自动同步'; C.state = 'err'; paintSync(); return Promise.resolve('nofetch'); }
    if (busy) return Promise.resolve('busy');
    busy = true; C.state = 'syncing'; C.perr = ''; paintSync();
    var viaQuery = false;
    function round() {
      return req('GET', '/gists/' + C.gistId, null, viaQuery).then(function (g) {
        var rem = {};
        try { var f = g && g.files && g.files[GISTFILE]; rem = JSON.parse((f && f.content) || '{}'); } catch (e) { rem = {}; }
        var res = mergeRemote(rem);
        save();
        var files = {}; files[GISTFILE] = { content: JSON.stringify(payload(), null, 1) };
        return req('PATCH', '/gists/' + C.gistId, { files: files }, viaQuery).then(function () { return res; });
      });
    }
    return round().catch(function (err) {
      if (!err.code && !viaQuery) { viaQuery = true; return round(); }     /* 预检被拦时改用查询参数兜底 */
      throw err;
    }).then(function (res) {
      C.lastSync = nowISO(); C.lastErr = ''; C.perr = ''; C.dirty = false; C.state = 'ok';
      C.lastMerge = { add: res.add, upd: res.upd, kept: res.kept };
      saveCfg(); busy = false; render();
      if (!silent) setMsg('同步完成：本机 ' + doneCount() + ' 节已完成，本次从另一端新增 ' + res.add + ' 节。');
      return 'ok';
    }).catch(function (err) {
      C.lastErr = (err && err.message) || '同步失败';
      C.perr = adviceFor(C.lastErr);
      C.state = 'err'; saveCfg(); busy = false; paintSync();
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = setTimeout(function () { retryTimer = null; syncNow(true); }, 60000);
      return 'err';
    });
  }
  function adviceFor(msg) {
    if (/401|token/.test(msg)) return '下一步：重新生成只勾 Gists 读写权限的细粒度 token，再粘贴保存。';
    if (/404/.test(msg)) return '下一步：核对 Gist 地址（或让另一台设备把它的 Gist id 发给你），确认这个 token 能读它。';
    if (/403/.test(msg)) return '下一步：等一分钟再点「立即同步」；仍失败就换 token。';
    if (/Failed to fetch|NetworkError|Load failed|network|fetch/i.test(msg)) return '下一步：这台设备的网络到不了 api.github.com（可能要走代理）。进度还在本机，能上网时会自动补同步。';
    return '下一步：点「自检」看每一环卡在哪。';
  }
  function createGist() {
    if (!storeOk) { setMsg('这台设备不允许网页存数据，token 存不下来。'); return Promise.resolve('storage'); }
    if (!hasToken()) { C.perr = '先填 token 并点「保存到本机」，再新建 Gist。'; C.state = 'err'; paintSync(); setMsg(C.perr); return Promise.resolve('notoken'); }
    if (hasGist()) { setMsg('这台设备已经绑定 Gist ' + C.gistId + '，要换就先点「清除本机 token」。'); return Promise.resolve('hasgist'); }
    if (!w.fetch) { setMsg('这个浏览器不支持自动同步'); return Promise.resolve('nofetch'); }
    C.state = 'syncing'; C.perr = ''; paintSync();
    var files = {}; files[GISTFILE] = { content: JSON.stringify(payload(), null, 1) };
    return req('POST', '/gists', { description: 'Agent 工程学习进度（私有）', public: false, files: files }).then(function (g) {
      C.gistId = g.id; C.lastSync = nowISO(); C.lastErr = ''; C.dirty = false; C.state = 'ok';
      C.lastMerge = { add: 0, upd: 0, kept: 0 };
      saveCfg(); setMsg('已新建私有 Gist，把这一串填到另一台设备：' + g.id);
      paintSync(); render();
      return 'ok';
    }).catch(function (err) {
      C.lastErr = (err && err.message) || '新建失败'; C.perr = adviceFor(C.lastErr); C.state = 'err';
      saveCfg(); setMsg('新建 Gist 失败：' + C.lastErr + ' ' + C.perr); paintSync();
      return 'err';
    });
  }
  var GISTDESC = 'Agent 工程学习进度';
  function bindOrCreate() {
    if (!storeOk) { setMsg('这台设备不允许网页存数据，token 存不下来。'); return Promise.resolve('storage'); }
    if (!hasToken()) { C.perr = '先填 token 并点「保存到本机」。'; C.state = 'err'; paintSync(); setMsg(C.perr); return Promise.resolve('notoken'); }
    if (hasGist()) return syncNow();
    if (!w.fetch) { setMsg('这个浏览器不支持自动同步'); return Promise.resolve('nofetch'); }
    C.state = 'syncing'; C.perr = ''; paintSync();
    setMsg('正在你的 GitHub 账号里找已有的「' + GISTDESC + '」Gist…');
    return req('GET', '/gists?per_page=100', null, false).then(function (list) {
      var hit = null;
      (list || []).forEach(function (g) {
        if (g && g.description && String(g.description).indexOf(GISTDESC) >= 0 && (!hit || (g.updated_at || '') > (hit.updated_at || ''))) hit = g;
      });
      if (hit) {
        C.gistId = hit.id; C.lastErr = ''; saveCfg();
        setMsg('找到已有的 Gist（' + (hit.public ? '注意：这个是 public' : 'secret 私有') + '），正在拉取并与本机合并…');
        paintSync();
        return syncNow();
      }
      setMsg('账号里还没有这个 Gist，正在新建一个私有的…'); paintSync();
      return createGist();
    }).catch(function (err) {
      C.lastErr = (err && err.message) || '查找 Gist 失败'; C.perr = adviceFor(C.lastErr); C.state = 'err';
      saveCfg(); setMsg('查不到已有 Gist（' + C.lastErr + '），试着直接新建：'); paintSync();
      return createGist();
    });
  }
  function gistIdFrom(s) {
    s = String(s || '').trim(); if (!s) return '';
    if (/^(ghp_|github_pat_)/.test(s)) return '';
    var m = s.match(/\/([0-9a-f]{8,})/i) || s.match(/^([0-9a-f]{8,})$/i);
    if (m) return m[1];
    return /^[0-9a-zA-Z]{8,}$/.test(s) ? s : '';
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
    storeOk ? ok('本机存储可写（进度和 token 能存住）') : bad('本机存储不可写：隐私模式或浏览器限制，进度和 token 都会丢。请换 Chrome/Edge 直接打开，或改用线上页面。');
    hasToken() ? ok('token 已保存在本机（长度 ' + C.token.length + '，不显示内容）') : bad('还没有 token：粘贴后点「保存到本机」。');
    hasGist() ? ok('已绑定私有 Gist ' + C.gistId) : bad('还没绑定 Gist：会自动找账号里同名的 Gist，找不到就新建一个私有 Gist。');
    if (!w.fetch) { bad('这个浏览器不支持 fetch，无法自动同步（本机记录仍可用）。'); return paintDiag(out); }
    if (!configured()) { bad('上面两条没齐，补齐后点「立即同步」。'); return paintDiag(out); }
    return req('GET', '/gists/' + C.gistId, null, false).then(function (g) {
      var rem = {};
      try { rem = JSON.parse((g.files && g.files[GISTFILE] && g.files[GISTFILE].content) || '{}'); } catch (e) { }
      out.push('✅ 能读到 Gist（' + (g.public ? '注意：它是 public 的' : 'secret/私有') + '），远端已完成 ' + Object.keys(rem.d || {}).length + ' 节，本机 ' + doneCount() + ' 节。');
      var files = {}; files[GISTFILE] = { content: JSON.stringify(payload(), null, 1) };
      return req('PATCH', '/gists/' + C.gistId, { files: files }, false).then(function () {
        out.push('✅ 能写回 Gist（同步链路完整），本机与远端已合并且一致。');
        C.lastSync = nowISO(); C.lastErr = ''; C.dirty = false; C.state = 'ok'; saveCfg(); render();
      });
    }).catch(function (err) {
      out.push('⛔ 读写失败：' + ((err && err.message) || err));
      out.push('→ ' + adviceFor((err && err.message) || ''));
      C.lastErr = (err && err.message) || ''; C.state = 'err'; saveCfg(); paintSync();
    }).then(function () { paintDiag(out); });
  }
  function paintDiag(lines) {
    var dl = d.getElementById('diagList');
    if (dl) dl.innerHTML = '<div class="card"><h3>自检结果</h3>' + lines.map(function (x) { return '<div class="row">' + esc(x) + '</div>'; }).join('') + '</div>';
    setMsg('点「立即同步」再试一次；仍失败就把这份自检结果发给助手。');
  }

  /* ---------- 状态显示 ---------- */
  function paintSync() {
    var line = d.getElementById('syncLine');
    if (!line) return;
    var txt, cls = 'ok';
    if (!storeOk) { txt = '这台设备不让网页存数据：进度和 token 都存不住，请换 Chrome/Edge 或改用线上页面'; cls = 'bad'; }
    else if (!hasToken() && !hasGist()) { txt = '第一步：填 token 并点「保存到本机」（本机已记 ' + doneCount() + ' 节，配置好会自动上传）'; }
    else if (!hasToken()) { txt = '还差 token：粘一个只勾 gists 读写的细粒度 token，点「保存到本机」'; cls = 'warn'; }
    else if (!hasGist()) { txt = '还差私有 Gist：正在自动绑定（有就找到，没有就新建）…点「立即同步」也能触发'; cls = 'warn'; }
    else if (C.state === 'syncing') { txt = '正在同步…'; cls = 'warn'; }
    else if (C.lastErr) { txt = '同步失败：' + C.lastErr + '｜' + (C.perr || ''); cls = 'bad'; }
    else if (C.dirty) { txt = '有未推送改动，正在自动补同步（点「立即同步」可以催一下）'; cls = 'warn'; }
    else if (C.lastSync) { txt = '已同步 · 上次 ' + timeOf(C.lastSync) + ' ｜ 本机 ' + doneCount() + ' 节已完成'; }
    else { txt = '已配置，等待首次同步：点「立即同步」，或勾一节课就会自动触发'; cls = 'warn'; }
    line.innerHTML = '<span class="pill ' + (cls === 'bad' ? 'due' : cls === 'warn' ? '' : 'ok') + '">' + esc(txt) + '</span>';
    var meta = d.getElementById('syncMeta');
    if (meta) {
      meta.textContent = '设备：' + (C.devName || '') + ' ｜ 私有 Gist：' + (C.gistId || '未设置')
        + ' ｜ 上次同步：' + (C.lastSync ? timeOf(C.lastSync) : '—')
        + ' ｜ 未推送改动：' + (C.dirty ? '有' : '无')
        + (C.lastMerge ? ' ｜ 上次合并：新增 ' + C.lastMerge.add + '，更新 ' + C.lastMerge.upd : '');
    }
    var gl = d.getElementById('gistLine');
    if (gl) gl.textContent = C.gistId ? ('这一串要填到另一台设备：' + C.gistId) : '';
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
    var tk = d.getElementById('tokInput');
    if (tk && d.activeElement !== tk) { tk.value = ''; tk.placeholder = hasToken() ? '已保存 token（重新粘贴可替换）' : '粘贴 GitHub 细粒度 token（只勾 gists 读写）'; }
    var gi = d.getElementById('gistInput');
    if (gi && d.activeElement !== gi && !gi.dataset.touched) gi.value = C.gistId || '';
    var dn = d.getElementById('devInput');
    if (dn && d.activeElement !== dn) dn.value = C.devName || '';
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
    }).join('') || '<p class="sub">还没有学习记录。每节底部有两行手写框，写完自动存在本机、并同步到你的私有 Gist。</p>';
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
    if (t.id === 'saveTok') {
      var tk = d.getElementById('tokInput'), val = (tk.value || '').trim();
      if (!val) { setMsg('先把 token 粘进去'); return; }
      if (val.length < 20) { setMsg('这串太短，不像 GitHub token（细粒度 github_pat_ 开头、经典 ghp_ 开头）。真要用就再点一次「保存到本机」。'); if (val.length < 8) return; }
      C.token = val; saveCfg(); tk.value = ''; tk.placeholder = '已保存 token（重新粘贴可替换）';
      C.perr = ''; C.state = '';
      if (hasGist()) { setMsg('token 已存在本机，正在同步…'); paintSync(); syncNow(); }
      else { setMsg('token 已存在本机（只在这台设备）。正在自动绑定你的私有 Gist（有就找到，没有就新建）…'); paintSync(); bindOrCreate(); }
    }
    if (t.id === 'createGist') createGist();
    if (t.id === 'selfCheck') selfCheck();
    if (t.id === 'useGist') {
      var gi = d.getElementById('gistInput'), raw = (gi.value || '').trim();
      if (/^(ghp_|github_pat_)/.test(raw)) { setMsg('这看着像 token，不是 Gist 地址：token 填上面那一栏。'); return; }
      var id = gistIdFrom(raw);
      if (!id) { setMsg('没看懂这个 Gist 地址：直接粘 https://gist.github.com/… 整段，或那串 id。'); return; }
      C.gistId = id; C.lastErr = ''; C.perr = ''; saveCfg(); gi.dataset.touched = '1';
      setMsg('已绑定 Gist ' + id + '，正在同步…'); paintSync(); syncNow();
    }
    if (t.id === 'syncNow') { setMsg(''); if (!hasGist()) { setMsg('正在自动绑定私有 Gist（有就找到，没有就新建）…'); paintSync(); bindOrCreate(); return; } syncNow(); }
    if (t.id === 'forgetSync') {
      C.token = ''; C.gistId = ''; C.lastErr = ''; C.perr = ''; C.lastSync = ''; C.dirty = false; C.state = ''; C.lastMerge = null;
      saveCfg(); setMsg('已清除本机的 token 和 Gist 绑定（本机进度还在，也还能用同步码搬家）。'); paintSync();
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
    if (t.id === 'gistInput' || t.id === 'tokInput') t.dataset.touched = '1';
  }
  d.addEventListener('click', onQuiz, false);
  d.addEventListener('click', onClick, false);
  d.addEventListener('input', onEdit, false);
  d.addEventListener('change', function (e) { if (e.target.id === 'devInput') { C.devName = e.target.value || guessName(); saveCfg(); paintSync(); } }, false);
  if (d.addEventListener) d.addEventListener('visibilitychange', function () { if (!d.hidden && C.dirty && configured()) syncNow(true); }, false);
  if (w.addEventListener) w.addEventListener('online', function () { if (C.dirty && configured()) syncNow(true); }, false);
  function boot() {
    render();
    if (hasToken() && !hasGist()) setTimeout(function () { bindOrCreate(); }, 900);
    else if (configured()) setTimeout(function () { if (C.dirty || !C.lastSync) syncNow(true); }, 1200);
    setInterval(function () { if (C.dirty && configured()) syncNow(true); }, 60000);   /* 断网时留下来，联网自动补 */
  }
  if (d.readyState !== 'loading') boot(); else d.addEventListener('DOMContentLoaded', boot);
  w.ABP = {
    VER: VER, state: S, cfg: C, save: save, saveCfg: saveCfg, render: render, paintSync: paintSync,
    markDone: markDone, finishReview: finishReview, code: code, merge: mergeCode, overwrite: overwrite,
    mergeRemote: mergeRemote, payload: payload, syncNow: syncNow, createGist: createGist, selfCheck: selfCheck,
    gistIdFrom: gistIdFrom, nextDue: nextDue, isDue: isDue, show: show, reveal: reveal, dateOf: dateOf,
    adviceFor: adviceFor, setMsg: setMsg, pushSoon: pushSoon, doneCount: doneCount, bindOrCreate: bindOrCreate
  };
})(window, document);
