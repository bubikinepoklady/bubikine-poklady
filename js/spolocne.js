// Spoločné pomôcky: košík v prehliadači, ceny, bezpečné vkladanie textu.
window.BP = (function () {
  'use strict';
  var KEY = 'bp_kosik';
  function read() { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }
  function write(a) { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) {} badge(); }
  function badge() {
    var n = read().length;
    document.querySelectorAll('[data-kosik-pocet]').forEach(function (el) {
      el.textContent = n; el.classList.toggle('on', n > 0);
      var a = el.closest('a'); if (a) a.setAttribute('aria-label', 'Košík, ' + n + ' ks');
    });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function eur(n) { var v = Math.round(Number(n) * 100) / 100; return (v % 1 ? v.toFixed(2) : String(v)).replace('.', ',') + ' €'; }
  async function json(url, opts) {
    var r = await fetch(url, opts);
    var d = {}; try { d = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error(d.chyba || 'Niečo sa pokazilo, skús to znova.');
    return d;
  }
  document.addEventListener('DOMContentLoaded', badge);
  return {
    kosik: read,
    pridaj: function (id) { var a = read(); if (a.indexOf(id) < 0) { a.push(id); write(a); } },
    odober: function (id) { write(read().filter(function (x) { return x !== id; })); },
    vyprazdni: function () { write([]); },
    vKosiku: function (id) { return read().indexOf(id) >= 0; },
    badge: badge, esc: esc, eur: eur, json: json
  };
})();
