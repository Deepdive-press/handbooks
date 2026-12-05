(function () {
  'use strict';
  // 深潜手册 · 事件统计（GoatCounter）：只在 GC_CODE 启用时被页面引用。无 cookie；只发事件名与计数，不发页面内容；搜索词截断到 24 字。
  var q = [], timer = null, tries = 0;
  function flush() {
    if (window.goatcounter && typeof window.goatcounter.count === 'function') {
      var a = q; q = [];
      a.forEach(function (o) { try { window.goatcounter.count(o); } catch (e) {} });
      return true;
    }
    return false;
  }
  // count.v2.js 是 async 的：脚本没到之前先把事件排队，到了再补发（最多等 15 秒）
  function ev(path, title) {
    q.push({ path: path, title: title || '', event: true });
    if (flush()) return;
    if (timer) return;
    timer = setInterval(function () { tries++; if (flush() || tries > 30) { clearInterval(timer); timer = null; } }, 500);
  }
  var book = document.body.getAttribute('data-book') || '';
  var cut = function (s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 24); };
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('a') : null;
    if (!el) return;
    var dl = el.getAttribute('data-dl');
    if (dl) {
      var host = el.closest('[data-base]');
      ev('dl/' + (book || (host ? host.getAttribute('data-base') : '')) + '/' + dl, '下载 ' + dl);
      return;
    }
    if (book && el.closest('.src') && /^https?:/i.test(el.getAttribute('href') || '')) {
      var d = el.hostname.replace(/^www\./, '');
      ev('out/' + d, '来源点击 ' + d);
    }
  });
  var qi = document.getElementById('q');
  if (qi) qi.addEventListener('change', function () { var v = cut(qi.value); if (v.length >= 2) ev('search/home/' + encodeURIComponent(v), '首页搜书'); });
  var bq = document.getElementById('bq');
  if (bq) bq.addEventListener('keydown', function (e) { if (e.key === 'Enter') { var v = cut(bq.value); if (v.length >= 2) ev('search/book/' + encodeURIComponent(v), '书内搜索'); } });
  if (book) {
    // 读到某章：章节顶越过视口 60% 线时记一次（每本书每次会话每章只记一次）
    var seen = {};
    try { seen = JSON.parse(sessionStorage.getItem('hb:ev:' + book) || '{}'); } catch (err) {}
    var secs = Array.prototype.slice.call(document.querySelectorAll('section[id]')).filter(function (s) { return /^c\d+$/.test(s.id); });
    var tick = false;
    function chk() {
      tick = false;
      var line = window.scrollY + window.innerHeight * 0.6;
      secs.forEach(function (s) { if (!seen[s.id] && s.offsetTop <= line) { seen[s.id] = 1; ev('ch/' + book + '/' + s.id, book + ' 读到 ' + s.id); } });
      try { sessionStorage.setItem('hb:ev:' + book, JSON.stringify(seen)); } catch (err) {}
    }
    window.addEventListener('scroll', function () { if (!tick) { tick = true; setTimeout(chk, 350); } }, { passive: true });
    chk();
  }
})();