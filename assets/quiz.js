/* 进度、自测、复习、同步 —— 离线可用，只用 localStorage */
(function (w, d) {
  var KEY = 'agentbook.v2';
  var IV = [2, 7, 30, 60];
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function iso(dt) { return dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate()); }
  function today() { return iso(new Date()); }
  function addDays(s, n) { var dt = new Date(s + 'T00:00:00'); dt.setDate(dt.getDate() + n); return iso(dt); }
  function days(a, b) { return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000); }
  function load() { try { var s = JSON.parse(localStorage.getItem(KEY)); if (!s) throw 0; s.d = s.d || {}; s.rv = s.rv || {}; s.rec = s.rec || {}; return s; } catch (e) { return { d: {}, rv: {}, rec: {} }; } }
  var S = load();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
  function recOf(kp) { return S.rec[kp] || (S.rec[kp] = { got: '', stuck: '' }); }
  function rvN(kp) { return (S.rv[kp] || []).length; }
  function nextDue(kp) {
    if (!S.d[kp]) return null;
    var base = rvN(kp) ? S.rv[kp][S.rv[kp].length - 1] : S.d[kp];
    return addDays(base, IV[Math.min(rvN(kp), IV.length - 1)]);
  }
  function isDue(kp) { var n = nextDue(kp); return !!n && n <= today(); }
  function b64e(s) { return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function b64d(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return decodeURIComponent(escape(atob(s))); }
  function code() { return 'ABP2-' + b64e(JSON.stringify({ v: 2, t: today(), d: S.d, rv: S.rv, rec: S.rec })); }
  function merge(raw) {
    var txt = (raw || '').trim(), add = 0;
    if (txt.indexOf('ABP2-') === 0) {
      var o = JSON.parse(b64d(txt.slice(5)));
      Object.keys(o.d || {}).forEach(function (k) { if (!S.d[k]) { S.d[k] = o.d[k]; add++; } });
      Object.keys(o.rv || {}).forEach(function (k) { S.rv[k] = S.rv[k] || []; (o.rv[k] || []).forEach(function (x) { if (S.rv[k].indexOf(x) < 0) S.rv[k].push(x); }); });
      Object.keys(o.rec || {}).forEach(function (k) { var r = recOf(k); if (!r.got && o.rec[k].got) r.got = o.rec[k].got; if (!r.stuck && o.rec[k].stuck) r.stuck = o.rec[k].stuck; });
    } else if (txt.indexOf('ABP1-') === 0) {
      var p = JSON.parse(b64d(txt.slice(5))), m = {};
      (p.o || []).forEach(function (n) { m[pad(n).replace(/^0/, '')] = 1; });
      (w.LESSON_META || []).forEach(function (L) { if (m[L.o] && !S.d[L.id]) { S.d[L.id] = p.t || today(); add++; } });
    } else { throw new Error('同步码格式不对'); }
    save(); return add;
  }
  function overwrite(raw) {
    var txt = (raw || '').trim();
    if (txt.indexOf('ABP2-') !== 0) throw new Error('覆盖导入需要 ABP2 同步码');
    var o = JSON.parse(b64d(txt.slice(5)));
    S = { d: o.d || {}, rv: o.rv || {}, rec: o.rec || {} }; save();
  }
  function markDone(kp, on) {
    if (on === false) { delete S.d[kp]; delete S.rv[kp]; }
    else if (!S.d[kp]) { S.d[kp] = today(); S.rv[kp] = []; }
    save(); render();
  }
  function finishReview(kp) { S.rv[kp] = S.rv[kp] || []; if (S.rv[kp].indexOf(today()) < 0) S.rv[kp].push(today()); save(); render(); }
  function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  function label(kp) {
    if (!S.d[kp]) return '<span class="pill">未学</span>';
    if (isDue(kp)) return '<span class="pill due">待复习 ' + nextDue(kp) + '</span>';
    return '<span class="pill ok">已完成 ' + S.d[kp] + '</span>';
  }
  function render() {
    var M = w.LESSON_META || [];
    M.forEach(function (L) {
      var el = d.getElementById('c-' + L.id); if (el) {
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
      return '<div class="card"><h3>' + L.o + '. ' + esc(L.t) + '</h3><div class="row">上次完成 ' + S.d[L.id] + '，应复习 ' + nextDue(L.id) + '</div>' +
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
    }).join('') || '<p class="sub">还没有学习记录。每节底部有两行手写框，写完自动存在本机。</p>';
  }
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
    var cb = t.classList.contains('donebtn') ? t : null;
    if (cb) { var kp = cb.dataset.kp, on = !S.d[kp]; markDone(kp, on); cb.textContent = on ? '↺ 撤销完成' : '✓ 学完这一节'; }
    if (t.id === 'expBtn') { var c = code(); d.getElementById('expCode').value = c; }
    if (t.id === 'impMerge' || t.id === 'impOver') {
      try {
        var v = d.getElementById('impCode').value;
        if (t.id === 'impMerge') { var n = merge(v); d.getElementById('impMsg').textContent = '已合并，新增 ' + n + ' 节完成记录。'; }
        else { overwrite(v); d.getElementById('impMsg').textContent = '已按同步码整体覆盖。'; }
        render();
      } catch (err) { d.getElementById('impMsg').textContent = '导入失败：' + err.message; }
    }
    if (t.dataset.tab) { show(t.dataset.tab); }
  }
  function show(id) {
    Array.prototype.forEach.call(d.querySelectorAll('.tabs button'), function (b) { b.setAttribute('aria-selected', b.dataset.tab === id ? 'true' : 'false'); });
    Array.prototype.forEach.call(d.querySelectorAll('[data-panel]'), function (p) { p.hidden = p.dataset.panel !== id; });
    if (id !== 'catalog') Array.prototype.forEach.call(d.querySelectorAll('.lesson'), function (a) { a.hidden = true; });
  }
  function onEdit(e) {
    var t = e.target; if (t.classList.contains('rec-got') || t.classList.contains('rec-stuck')) {
      t.dataset.touched = '1'; var art = t.closest('.lesson'); if (!art) return;
      var kp = art.dataset.kp, r = recOf(kp);
      if (t.classList.contains('rec-got')) r.got = t.value; else r.stuck = t.value;
      save();
    }
  }
  d.addEventListener('click', onQuiz, false);
  d.addEventListener('click', onClick, false);
  d.addEventListener('input', onEdit, false);
  if (d.readyState !== 'loading') render(); else d.addEventListener('DOMContentLoaded', render);
  w.ABP = { state: S, save: save, render: render, markDone: markDone, finishReview: finishReview, code: code, merge: merge, overwrite: overwrite, nextDue: nextDue, isDue: isDue, show: show };
})(window, document);
