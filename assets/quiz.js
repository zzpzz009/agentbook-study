/* 进度、自测、复习、多端自动同步（GitHub 私有 Gist）—— 断网也能记，联网自动补同步 */
(function (w, d) {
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

  /* ---------- 本机进度状态 ---------- */
  function blank() { return { v: 3, d: {}, rv: {}, rec: {}, del: {} }; }
  function ent(x, o) { if (typeof x === 'string') return { t: dISO(x), o: o || '旧版' }; if (x && x.t) return { t: x.t, o: x.o || o || '' }; return { t: '', o: o || '' }; }
  function load() {
    var raw = null, s = null;
    try { raw = JSON.parse(localStorage.getItem(K_STATE)); } catch (e) { }
    if (raw && raw.d) { s = raw; s.d = s.d || {}; s.rv = s.rv || {}; s.rec = s.rec || {}; s.del = s.del || {}; return s; }
    s = blank();
    var v2 = null;
    try { v2 = JSON.parse(localStorage.getItem(K_V2)); } catch (e) { }
    if (v2 && v2.d) {
      Object.keys(v2.d).forEach(function (k) { s.d[k] = { t: dISO(v2.d[k]), o: '旧版记录' }; });
      Object.keys(v2.rv || {}).forEach(function (k) { s.rv[k] = (v2.rv[k] || []).map(function (x) { return { t: dISO(x), o: '旧版记录' }; }); });
      Object.keys(v2.rec || {}).forEach(function (k) { var r = v2.rec[k] || {}; s.rec[k] = { got: r.got || '', stuck: r.stuck || '', t: '' }; });
      try { localStorage.setItem(K_STATE, JSON.stringify(s)); } catch (e) { }
    }
    return s;
  }
  var S = load();
  function save() { try { localStorage.setItem(K_STATE, JSON.stringify(S)); } catch (e) { } }

  /* ---------- 同步配置：只存在这台设备的 localStorage ---------- */
  function guessName() {
    var ua = (w.navigator && navigator.userAgent) || '';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iPhone/iPad';
    if (/Android/i.test(ua)) return 'Android';
    if (/Macintosh/i.test(ua)) return 'Mac';
    if (/Windows/i.test(ua)) return 'Windows';
    return '浏览器';
  }
  function loadCfg() {
    var c = null;
    try { c = JSON.parse(localStorage.getItem(K_CFG)); } catch (e) { }
    if (!c) c = {};
    if (!c.devId) c.devId = 'dev-' + Math.random().toString(36).slice(2, 8);
    if (!c.devName) c.devName = guessName();
    c.token = c.token || ''; c.gistId = c.gistId || ''; c.lastSync = c.lastSync || ''; c.lastErr = ''; c.conflicts = c.conflicts || []; c.dirty = !!c.dirty;
    return c;
  }
  var C = loadCfg();
  function saveCfg() { try { localStorage.setItem(K_CFG, JSON.stringify(C)); } catch (e) { } }
  function configured() { return !!(C.token && C.gistId); }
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
  function markDone(kp, on) {
    if (on === false) {
      delete S.d[kp]; delete S.rv[kp];
      S.del[kp] = { t: nowISO(), o: C.devName };          /* 本机删除：不推给别的设备 */
    } else if (!S.d[kp]) {
      S.d[kp] = { t: nowISO(), o: C.devName };
      S.rv[kp] = [];
      delete S.del[kp];
    }
    save(); markDirty(); render(); scheduleSync();
  }
  function finishReview(kp) {
    S.rv[kp] = S.rv[kp] || [];
    S.rv[kp].push({ t: nowISO(), o: C.devName });
    save(); markDirty(); render(); scheduleSync();
  }
  function touchRec(kp, kind, val) {
    var r = recOf(kp);
    r[kind] = val; r.t = nowISO();
    save(); markDirty(); scheduleSync();
  }

  /* ---------- 合并：每个知识点取最后完成时间，冲突记录是哪端覆盖的 ---------- */
  function payload() {
    return { v: 3, app: 'agentbook', dev: { id: C.devId, name: C.devName }, updated: nowISO(), d: S.d, rv: S.rv, rec: S.rec };
  }
  function mergeRemote(rem) {
    var res = { add: 0, upd: 0, conf: [], kept: 0 };
    rem = rem || {};
    var rd = rem.d || {}, rrv = rem.rv || {}, rrec = rem.rec || {};
    Object.keys(rd).forEach(function (k) {
      var r = ent(rd[k], '另一台设备'), l = S.d[k];
      if (S.del[k] && (!r.t || S.del[k].t > r.t)) { res.kept++; return; }   /* 本机撤销得晚，就不复活 */
      if (!l) { S.d[k] = r; res.add++; return; }
      if (r.t > l.t) { res.conf.push({ kp: k, win: 'remote', l: l, r: r }); S.d[k] = r; res.upd++; }
      else if (l.t > r.t) { res.conf.push({ kp: k, win: 'local', l: l, r: r }); }
    });
    Object.keys(rrv).forEach(function (k) {
      var list = S.rv[k] || (S.rv[k] = []);
      (rrv[k] || []).forEach(function (x) {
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
    if (res.conf.length) {
      C.conflicts = res.conf.slice(0, 30).concat(C.conflicts || []).slice(0, 30);
    }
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
        var why = r.status === 401 ? 'token 无效或没勾 gist 权限'
          : r.status === 404 ? '找不到这个 Gist，检查地址'
            : r.status === 403 ? '权限不足或触发限流' : ('HTTP ' + r.status);
        var e = new Error(why + (t ? '：' + String(t).replace(/\s+/g, ' ').slice(0, 120) : ''));
        e.code = r.status;
        throw e;
      });
    });
  }
  var busy = false, retryTimer = null;
  function syncNow() {
    if (!configured()) { paintSync(); return Promise.resolve('unconfigured'); }
    if (!w.fetch) { C.lastErr = '这个浏览器不支持自动同步'; C.state = 'err'; paintSync(); return Promise.resolve('nofetch'); }
    if (busy) return Promise.resolve('busy');
    busy = true; C.state = 'syncing'; paintSync();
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
      if (!err.code && !viaQuery) { viaQuery = true; return round(); }   /* 预检被拦时改用查询参数兜底 */
      throw err;
    }).then(function (res) {
      C.lastSync = nowISO(); C.lastErr = ''; C.dirty = false; C.state = 'ok';
      C.lastMerge = { add: res.add, upd: res.upd, kept: res.kept };
      saveCfg(); busy = false; render(); paintSync();
      return 'ok';
    }).catch(function (err) {
      C.lastErr = (err && err.message) || '同步失败'; C.state = 'err';
      saveCfg(); busy = false; paintSync();
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = setTimeout(function () { retryTimer = null; syncNow(); }, 60000);   /* 联网后自动补同步 */
      return 'err';
    });
  }
  var syncTimer = null;
  function scheduleSync() {
    if (!configured()) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { syncTimer = null; syncNow(); }, 8000);
  }
  function createGist() {
    if (!C.token) { setMsg('先点「保存到本机」存好 token，再新建私有 Gist'); return; }
    if (C.gistId) { setMsg('这台设备已经绑定了一个 Gist：' + C.gistId.slice(0, 8) + '…（要换就先清除）'); return; }
    if (!w.fetch) { setMsg('这个浏览器不支持自动同步'); return; }
    C.state = 'syncing'; paintSync();
    var files = {}; files[GISTFILE] = { content: JSON.stringify(payload(), null, 1) };
    req('POST', '/gists', { description: 'Agent 工程学习进度（私有）', public: false, files: files }).then(function (g) {
      C.gistId = g.id; C.lastSync = nowISO(); C.lastErr = ''; C.dirty = false; C.state = 'ok'; C.lastMerge = { add: 0, upd: 0, kept: 0 };
      saveCfg(); setMsg('已新建私有 Gist：' + g.id + '（另一台设备填这个地址和同一个 token 即可）'); paintSync();
    }).catch(function (err) {
      C.lastErr = (err && err.message) || '新建失败'; C.state = 'err'; saveCfg(); setMsg('新建失败：' + C.lastErr); paintSync();
    });
  }
  function gistIdFrom(s) {
    s = String(s || '').trim(); if (!s) return '';
    var m = s.match(/\/([0-9a-f]{8,})/i) || s.match(/^([0-9a-f]{8,})$/i);
    if (m) return m[1];
    return /^[0-9a-zA-Z]{8,}$/.test(s) ? s : '';
  }
  function setMsg(t) { var el = d.getElementById('syncMsg'); if (el) el.textContent = t || ''; }

  /* ---------- 界面渲染 ---------- */
  function paintSync() {
    var line = d.getElementById('syncLine');
    if (!line) return;
    var txt;
    if (!configured()) txt = '未配置：在这台设备填一次 token（可顺手新建一个私有 Gist），以后自动同步';
    else if (C.state === 'syncing') txt = '正在同步…';
    else if (C.lastErr) txt = '同步失败：' + esc(C.lastErr);
    else if (C.dirty) txt = '本机有未推送改动，联网后自动补同步';
    else if (C.lastSync) txt = '已同步 · 上次 ' + timeOf(C.lastSync);
    else txt = '已配置，等待首次同步';
    line.innerHTML = txt;
    var meta = d.getElementById('syncMeta');
    if (meta) {
      meta.textContent = '设备：' + (C.devName || '') + ' ｜ 私有 Gist：' + (C.gistId ? C.gistId.slice(0, 8) + '…' : '未设置')
        + ' ｜ 上次同步：' + (C.lastSync ? timeOf(C.lastSync) : '—')
        + ' ｜ 未推送改动：' + (C.dirty ? '有' : '无')
        + (C.lastMerge ? ' ｜ 上次合并：新增 ' + C.lastMerge.add + '，更新 ' + C.lastMerge.upd : '');
    }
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
    var tk = d.getElementById('tokInput');
    if (tk && d.activeElement !== tk) { tk.value = ''; tk.placeholder = C.token ? '已保存 token（重新粘贴可替换）' : '粘贴 GitHub 细粒度 token（只勾 gist 读写）'; }
    var gi = d.getElementById('gistInput');
    if (gi && d.activeElement !== gi && !gi.dataset.touched) gi.value = C.gistId || '';
    var dn = d.getElementById('devInput');
    if (dn && d.activeElement !== dn) dn.value = C.devName || '';
    var btn = d.getElementById('syncNow');
    if (btn) btn.textContent = C.state === 'syncing' ? '同步中…' : '立即同步';
  }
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
        var r = recOf(L.id), g = art.querySelector('.rec-got'), s2 = art.querySelector('.rec-stuck');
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
      h.innerHTML = '<div class="now">' + (first ? '现在学：' + esc(first.t) + '（第 ' + first.o + ' 节）' : '46 节都学完了，今天只做复习') + '</div>' +
        '<div class="meta">今日建议用时约 ' + minutes + ' 分钟：' + parts.join(' + ') + '</div>' +
        '<div class="meta">' + (due.length ? due.length + ' 节到期复习，去「复习」页看一眼。' : '没有到期复习。') + '</div>';
    }
    var rl = d.getElementById('reviewList');
    if (rl) rl.innerHTML = due.length ? due.map(function (L) {
      return '<div class="card"><h3>' + L.o + '. ' + esc(L.t) + '</h3><div class="row">上次完成 ' + dateOf(S.d[L.id].t) + '，应复习 ' + nextDue(L.id) + '</div>' +
        '<p class="row">不看答案，回答这节的 ' + L.qn + ' 道回忆题。</p><button class="btn small" data-goto="' + L.id + '">去作答</button> <button class="btn ghost small" data-rvdone="' + L.id + '">完成复习</button> ' + label(L.id) + '</div>';
    }).join('') : '<p class="sub">今天没有到期复习。学完一节后会在第 2、7、30 天提醒你回来做回忆题。</p>';
    var rcount = d.getElementById('reviewCount');
    if (rcount) rcount.textContent = due.length ? '（' + due.length + '）' : '';
    var pct = d.getElementById('progressBar');
    if (pct) { var doneN = M.filter(function (L) { return S.d[L.id]; }).length; pct.textContent = '已完成 ' + doneN + ' / ' + M.length + ' 节'; }
    var rl2 = d.getElementById('recList');
    if (rl2) rl2.innerHTML = Object.keys(S.rec).filter(function (k) { return S.rec[k].got || S.rec[k].stuck; }).sort().map(function (k) {
      var L = M.filter(function (x) { return x.id === k; })[0] || { t: k, o: '' };
      return '<div class="card"><h3>' + L.o + '. ' + esc(L.t) + '</h3><div class="row">学到了：' + esc(S.rec[k].got || '—') + '</div><div class="row">卡在：' + esc(S.rec[k].stuck || '—') + '</div></div>';
    }).join('') || '<p class="sub">还没有学习记录。每节底部有两行手写框，写完自动存在本机、并同步到你的私有 Gist。</p>';
    paintSync();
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
  function merge(raw) {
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
    save(); markDirty(); render(); scheduleSync();
    return add;
  }
  function overwrite(raw) {
    var txt = (raw || '').trim();
    if (txt.indexOf('ABP2-') !== 0) throw new Error('覆盖导入需要 ABP2 同步码');
    var o = JSON.parse(b64d(txt.slice(5))), n = blank();
    Object.keys(o.d || {}).forEach(function (k) { n.d[k] = { t: dISO(o.d[k]), o: '同步码' }; });
    Object.keys(o.rv || {}).forEach(function (k) { n.rv[k] = (o.rv[k] || []).map(function (x) { return { t: dISO(x), o: '同步码' }; }); });
    Object.keys(o.rec || {}).forEach(function (k) { var r = o.rec[k] || {}; n.rec[k] = { got: r.got || '', stuck: r.stuck || '', t: '' }; });
    n.del = S.del; S = n; save(); markDirty(); render(); scheduleSync();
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
    if (t.dataset.goto) { var art = d.getElementById('l-' + t.dataset.goto); if (art) { show('catalog'); art.hidden = false; art.scrollIntoView({ block: 'start' }); } }
    if (t.dataset.rvdone) { finishReview(t.dataset.rvdone); return; }
    if (t.classList.contains('donebtn')) { var kp = t.dataset.kp, on = !S.d[kp]; markDone(kp, on); t.textContent = on ? '↺ 撤销完成' : '✓ 学完这一节'; }
    if (t.id === 'expBtn') { d.getElementById('expCode').value = code(); }
    if (t.id === 'impMerge' || t.id === 'impOver') {
      try {
        var v = d.getElementById('impCode').value;
        if (t.id === 'impMerge') { var n = merge(v); d.getElementById('impMsg').textContent = '已合并，新增 ' + n + ' 节完成记录。'; }
        else { overwrite(v); d.getElementById('impMsg').textContent = '已按同步码整体覆盖。'; }
        render();
      } catch (err) { d.getElementById('impMsg').textContent = '导入失败：' + err.message; }
    }
    if (t.id === 'saveTok') {
      var tk = d.getElementById('tokInput'), val = (tk.value || '').trim();
      if (!val) { setMsg('先粘贴 token'); return; }
      C.token = val; saveCfg(); tk.value = ''; tk.placeholder = '已保存 token（重新粘贴可替换）';
      setMsg('token 只存在这台设备的浏览器里。' + (C.gistId ? '正在同步…' : '下一步：填 Gist 地址或点「新建私有 Gist」。'));
      paintSync(); if (C.gistId) syncNow();
    }
    if (t.id === 'createGist') createGist();
    if (t.id === 'useGist') {
      var gi = d.getElementById('gistInput'), id = gistIdFrom(gi.value);
      if (!id) { setMsg('没看懂这个 Gist 地址，直接粘 https://gist.github.com/… 或那串 id'); return; }
      C.gistId = id; C.lastErr = ''; saveCfg(); gi.dataset.touched = '1'; setMsg('已绑定 Gist ' + id.slice(0, 8) + '…，正在同步…'); paintSync(); syncNow();
    }
    if (t.id === 'syncNow') { setMsg(''); syncNow(); }
    if (t.id === 'forgetSync') {
      C.token = ''; C.gistId = ''; C.lastErr = ''; C.lastSync = ''; C.dirty = false; C.state = ''; C.lastMerge = null;
      saveCfg(); setMsg('已清除本机的 token 和 Gist 绑定（本机进度还在，也还能用同步码搬家）。'); paintSync();
    }
    if (t.dataset.tab) { show(t.dataset.tab); }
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
    if (t.id === 'devInput') { C.devName = t.value || guessName(); saveCfg(); }
    if (t.id === 'gistInput') t.dataset.touched = '1';
  }
  d.addEventListener('click', onQuiz, false);
  d.addEventListener('click', onClick, false);
  d.addEventListener('input', onEdit, false);
  d.addEventListener('change', function (e) { if (e.target.id === 'devInput') { C.devName = e.target.value || guessName(); saveCfg(); paintSync(); } }, false);
  if (d.addEventListener) d.addEventListener('visibilitychange', function () { if (!d.hidden && C.dirty) syncNow(); }, false);
  w.addEventListener('online', function () { if (C.dirty) syncNow(); }, false);
  function boot() {
    render();
    if (configured()) setTimeout(function () { if (C.dirty || !C.lastSync) syncNow(); }, 1200);
    setInterval(function () { if (C.dirty && configured()) syncNow(); }, 90000);   /* 断网时留下来，联网自动补 */
  }
  if (d.readyState !== 'loading') boot(); else d.addEventListener('DOMContentLoaded', boot);
  w.ABP = {
    state: S, cfg: C, save: save, saveCfg: saveCfg, render: render, paintSync: paintSync,
    markDone: markDone, finishReview: finishReview, code: code, merge: merge, overwrite: overwrite,
    mergeRemote: mergeRemote, payload: payload, syncNow: syncNow, createGist: createGist,
    gistIdFrom: gistIdFrom, nextDue: nextDue, isDue: isDue, show: show, dateOf: dateOf
  };
})(window, document);
