// Bubikine Poklady: malý server bez ďalších balíčkov.
// Obsluhuje stránky, výrobky, objednávky, správy a Dielňu (správu obchodu).
// Údaje ukladá do Replit Database (REPLIT_DB_URL), inak do súboru data/db.json.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 5000;
const HESLO = process.env.DIELNA_HESLO || '';
const DB_URL = process.env.REPLIT_DB_URL || '';

// ---------- úložisko ----------
const FILE = path.join(ROOT, 'data', 'db.json');
let fileCache = null;
function fileLoad() {
  if (!fileCache) {
    try { fileCache = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { fileCache = {}; }
  }
  return fileCache;
}
function fileSave() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(fileCache));
}
const db = {
  async get(key) {
    if (!DB_URL) { const v = fileLoad()[key]; return v === undefined ? null : v; }
    const r = await fetch(DB_URL + '/' + encodeURIComponent(key));
    if (r.status === 404) return null;
    const t = await r.text();
    if (!t) return null;
    try { return JSON.parse(t); } catch (e) { return null; }
  },
  async set(key, val) {
    if (!DB_URL) { fileLoad()[key] = val; fileSave(); return; }
    await fetch(DB_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: encodeURIComponent(key) + '=' + encodeURIComponent(JSON.stringify(val)) });
  },
  async del(key) {
    if (!DB_URL) { delete fileLoad()[key]; fileSave(); return; }
    await fetch(DB_URL + '/' + encodeURIComponent(key), { method: 'DELETE' });
  },
  async list(prefix) {
    if (!DB_URL) return Object.keys(fileLoad()).filter((k) => k.startsWith(prefix));
    const r = await fetch(DB_URL + '?prefix=' + encodeURIComponent(prefix));
    const t = await r.text();
    return t ? t.split('\n').filter(Boolean).map(decodeURIComponent) : [];
  },
  async all(prefix) {
    const keys = await this.list(prefix);
    const out = [];
    for (const k of keys) { const v = await this.get(k); if (v) out.push(v); }
    return out;
  }
};

// ---------- ukážkové poklady (len raz; staré ukážky nahradí novými) ----------
const POPIS_UKAZKA = 'Ukážka. Uprav cenu a text v Dielni, alebo ma zmaž.';
async function seed() {
  if (await db.get('nastavenie:seeded2')) return;
  // staré ukážky z prvej verzie zmaž, ak ich nikto neupravil
  for (const p of await db.all('produkt:')) {
    if (/^Ukážka\. Zmaž ma/.test(p.popis || '') && /^img\/0\d\.jpg$/.test(p.fotoUrl || '')) await db.del('produkt:' + p.id);
  }
  const now = Date.now();
  const ukazky = [
    { nazov: 'Náramok s hematitovým srdiečkom', cena: 24, kategoria: 'Náramky', fotoUrl: 'img/naramok-srdce.jpg', popis: 'Čierne korálky, jantárové a tyrkysové kamienky, srdiečko z hematitu. Vyrobený ručne v mojej dielničke.' },
    { nazov: 'Perličkové prstene A a O', cena: 16, kategoria: 'Prstene', fotoUrl: 'img/perla-prstene.jpg', popis: 'Dva pružné prstene z riečnych perál, žltých korálok a zlatých zrniek. Písmenká si môžeš vybrať.' },
    { nazov: 'Starožitný prsteň s rubínom', cena: 189, kategoria: 'Prstene', fotoUrl: 'img/prsten-rubin.jpg', popis: 'Zlatý prsteň so zdobeným rámikom a červeným kameňom.' },
    { nazov: 'Prsteň s ružovým kameňom', cena: 219, kategoria: 'Prstene', fotoUrl: 'img/prsten-ruzovy.jpg', popis: 'Podlhovastý ružový kameň v prelamovanom zlatom rámiku.' },
    { nazov: 'Prsteň so zeleným kameňom', cena: 169, kategoria: 'Prstene', fotoUrl: 'img/prsten-zeleny.jpg', popis: 'Zelený kameň obkolesený drobnými kamienkami, gravírovaná obrúčka.' },
    { nazov: 'Dvojfarebný prsteň s kamienkami', cena: 149, kategoria: 'Prstene', fotoUrl: 'img/prsten-vlna.jpg', popis: 'Žlté a ružové zlato, rad čírych kamienkov.' }
  ];
  let i = 0;
  for (const u of ukazky) {
    const id = (now + i).toString(36);
    i++;
    await db.set('produkt:' + id, Object.assign({ id, stav: 'v_predaji', vytvorene: now - i * 1000 }, u, { popis: u.popis + ' ' + POPIS_UKAZKA }));
  }
  await db.set('nastavenie:seeded', true);
  await db.set('nastavenie:seeded2', true);
}

// ---------- pomocné ----------
function send(res, code, obj, headers) {
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {}));
  res.end(JSON.stringify(obj));
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('velke')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const txt = (v, max) => String(v == null ? '' : v).trim().slice(0, max || 500);
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; };

function sign(exp) { return crypto.createHmac('sha256', 'bp:' + HESLO).update(String(exp)).digest('hex'); }
function makeToken() { const exp = Date.now() + 30 * 24 * 3600 * 1000; return exp + '.' + sign(exp); }
function isAdmin(req) {
  if (!HESLO) return false;
  const m = /(?:^|;\s*)dielna=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return false;
  const [exp, sig] = decodeURIComponent(m[1]).split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const good = sign(exp);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}

const DEFAULT_NAST = { iban: '', majitel: '', email: 'bubikinepoklady@gmail.com', instagram: 'bubikinepoklady', packeta: 3.9, pribeh: '' };
async function nastavenia() { return Object.assign({}, DEFAULT_NAST, (await db.get('nastavenie:obchod')) || {}); }
function verejnyProdukt(p) {
  return { id: p.id, nazov: p.nazov, cena: p.cena, kategoria: p.kategoria, popis: p.popis, stav: p.stav,
    foto: p.fotoUrl || (p.maFoto ? '/foto/' + p.id + '?v=' + (p.upravene || p.vytvorene) : '') };
}

// ---------- API ----------
async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;

  if (p === '/api/produkty' && m === 'GET') {
    const all = (await db.all('produkt:')).filter((x) => x.stav !== 'skryte').sort((a, b) => b.vytvorene - a.vytvorene);
    return send(res, 200, all.map(verejnyProdukt));
  }
  if (p === '/api/nastavenia' && m === 'GET') {
    const n = await nastavenia();
    return send(res, 200, { email: n.email, instagram: n.instagram, packeta: n.packeta, pribeh: n.pribeh });
  }
  if (p === '/api/objednavka' && m === 'POST') {
    const b = await readBody(req, 50000);
    const meno = txt(b.meno, 120), email = txt(b.email, 160), telefon = txt(b.telefon, 40);
    if (!meno || !/^\S+@\S+\.\S+$/.test(email)) return send(res, 400, { chyba: 'Vyplň meno a platný e-mail.' });
    const ids = Array.isArray(b.polozky) ? b.polozky.map((x) => txt(x, 40)).slice(0, 30) : [];
    const polozky = [];
    for (const id of ids) {
      const pr = await db.get('produkt:' + id);
      if (!pr || pr.stav !== 'v_predaji') return send(res, 409, { chyba: 'Niektorý poklad už medzitým niekto kúpil. Obnov košík.' });
      polozky.push({ id: pr.id, nazov: pr.nazov, cena: pr.cena });
    }
    if (!polozky.length) return send(res, 400, { chyba: 'Košík je prázdny.' });
    const n = await nastavenia();
    const doprava = b.doprava === 'osobne' ? 'osobne' : 'packeta';
    const postovne = doprava === 'packeta' ? num(n.packeta) : 0;
    const suma = Math.round((polozky.reduce((s, x) => s + x.cena, 0) + postovne) * 100) / 100;
    const poc = ((await db.get('nastavenie:pocitadlo')) || 0) + 1;
    await db.set('nastavenie:pocitadlo', poc);
    const cislo = String(new Date().getFullYear()).slice(2) + String(poc).padStart(4, '0');
    const obj = { cislo, vytvorene: Date.now(), meno, email, telefon, doprava, packeta: txt(b.packeta, 200), poznamka: txt(b.poznamka, 1000), polozky, postovne, suma, stav: 'nova' };
    await db.set('objednavka:' + cislo, obj);
    for (const x of polozky) {
      const pr = await db.get('produkt:' + x.id);
      if (pr) { pr.stav = 'rezervovane'; pr.upravene = Date.now(); await db.set('produkt:' + x.id, pr); }
    }
    return send(res, 200, { cislo, suma, iban: n.iban, majitel: n.majitel, email: n.email });
  }
  if (p === '/api/sprava' && m === 'POST') {
    const b = await readBody(req, 20000);
    const meno = txt(b.meno, 120), email = txt(b.email, 160), text = txt(b.text, 3000);
    if (!meno || !/^\S+@\S+\.\S+$/.test(email) || !text) return send(res, 400, { chyba: 'Vyplň meno, e-mail a správu.' });
    const id = Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
    await db.set('sprava:' + id, { id, vytvorene: Date.now(), meno, email, text, vybavena: false });
    return send(res, 200, { ok: true });
  }

  // --- Dielňa ---
  if (p === '/api/login' && m === 'POST') {
    if (!HESLO) return send(res, 503, { chyba: 'Heslo Dielne ešte nie je nastavené. Pridaj v Replite tajomstvo DIELNA_HESLO.' });
    const b = await readBody(req, 2000);
    const a = Buffer.from(String(b.heslo || '')), g = Buffer.from(HESLO);
    if (a.length !== g.length || !crypto.timingSafeEqual(a, g)) return send(res, 401, { chyba: 'Nesprávne heslo.' });
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'dielna=' + encodeURIComponent(makeToken()) + '; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=2592000' });
  }
  if (p === '/api/logout' && m === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': 'dielna=; Path=/; Max-Age=0' });
  if (p.startsWith('/api/dielna')) {
    if (!isAdmin(req)) return send(res, 401, { chyba: 'Prihlás sa do Dielne.' });
    if (p === '/api/dielna/vsetko' && m === 'GET') {
      const produkty = (await db.all('produkt:')).sort((a, b) => b.vytvorene - a.vytvorene).map((x) => Object.assign(verejnyProdukt(x), { stav: x.stav }));
      const objednavky = (await db.all('objednavka:')).sort((a, b) => b.vytvorene - a.vytvorene);
      const spravy = (await db.all('sprava:')).sort((a, b) => b.vytvorene - a.vytvorene);
      return send(res, 200, { produkty, objednavky, spravy, nastavenia: await nastavenia() });
    }
    if (p === '/api/dielna/produkt' && m === 'POST') {
      const b = await readBody(req, 4 * 1024 * 1024);
      const id = txt(b.id, 40) || Date.now().toString(36);
      const old = (await db.get('produkt:' + id)) || { id, vytvorene: Date.now() };
      const nazov = txt(b.nazov, 120);
      if (!nazov) return send(res, 400, { chyba: 'Poklad potrebuje názov.' });
      const pr = Object.assign(old, { nazov, cena: num(b.cena), kategoria: txt(b.kategoria, 40) || 'Iné', popis: txt(b.popis, 600),
        stav: ['v_predaji', 'rezervovane', 'predane', 'skryte'].includes(b.stav) ? b.stav : (old.stav || 'v_predaji'), upravene: Date.now() });
      if (typeof b.foto === 'string' && b.foto.startsWith('data:image/jpeg;base64,')) {
        await db.set('foto:' + id, b.foto.slice('data:image/jpeg;base64,'.length));
        pr.maFoto = true; delete pr.fotoUrl;
      }
      await db.set('produkt:' + id, pr);
      return send(res, 200, verejnyProdukt(pr));
    }
    let mm;
    if ((mm = /^\/api\/dielna\/produkt\/([\w-]+)$/.exec(p)) && m === 'DELETE') {
      await db.del('produkt:' + mm[1]); await db.del('foto:' + mm[1]);
      return send(res, 200, { ok: true });
    }
    if ((mm = /^\/api\/dielna\/objednavka\/(\w+)$/.exec(p)) && m === 'POST') {
      const b = await readBody(req, 2000);
      const o = await db.get('objednavka:' + mm[1]);
      if (!o) return send(res, 404, { chyba: 'Objednávka neexistuje.' });
      if (['nova', 'zaplatena', 'odoslana', 'zrusena'].includes(b.stav)) o.stav = b.stav;
      await db.set('objednavka:' + o.cislo, o);
      for (const x of o.polozky) {
        const pr = await db.get('produkt:' + x.id);
        if (!pr) continue;
        if (o.stav === 'zrusena' && pr.stav === 'rezervovane') pr.stav = 'v_predaji';
        if ((o.stav === 'zaplatena' || o.stav === 'odoslana') && pr.stav === 'rezervovane') pr.stav = 'predane';
        await db.set('produkt:' + x.id, pr);
      }
      return send(res, 200, o);
    }
    if ((mm = /^\/api\/dielna\/sprava\/([\w-]+)$/.exec(p)) && m === 'POST') {
      const s = await db.get('sprava:' + mm[1]);
      if (!s) return send(res, 404, { chyba: 'Správa neexistuje.' });
      s.vybavena = !s.vybavena; await db.set('sprava:' + s.id, s);
      return send(res, 200, s);
    }
    if (p === '/api/dielna/nastavenia' && m === 'POST') {
      const b = await readBody(req, 20000);
      const n = { iban: txt(b.iban, 40).replace(/\s+/g, ' '), majitel: txt(b.majitel, 120), email: txt(b.email, 160), instagram: txt(b.instagram, 60).replace(/^@/, ''), packeta: num(b.packeta), pribeh: txt(b.pribeh, 4000) };
      await db.set('nastavenie:obchod', n);
      return send(res, 200, n);
    }
  }
  return send(res, 404, { chyba: 'Nenájdené.' });
}

// ---------- statické súbory ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const PUBLIC = new Set(['/index.html', '/kosik.html', '/napiste.html', '/dielna.html']);
function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  if (p === '/dielna') p = '/dielna.html';
  const ok = PUBLIC.has(p) || /^\/(img|css|js|audio)\/[\w.\-]+$/.test(p);
  if (!ok || p.includes('..')) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Nenájdené'); }
  const f = path.join(ROOT, p);
  fs.readFile(f, (err, data) => {
    // poistka: ak sa správa od Ježiška ešte nestiahla, prehrá sa priamo zo zálohy
    if (err && p === '/audio/sprava-od-jeziska.mp3') { stiahniSpravu(); res.writeHead(302, { Location: SPRAVA_URL, 'Cache-Control': 'no-cache' }); return res.end(); }
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Nenájdené'); }
    const ext = path.extname(f).toLowerCase();
    const head = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400', 'Accept-Ranges': 'bytes' };
    // Safari (iPhone, iPad) prehrá zvuk len keď server vie posielať časti súboru
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m) {
      let a = m[1] === '' ? data.length - Number(m[2]) : Number(m[1]);
      let b = m[1] !== '' && m[2] !== '' ? Number(m[2]) : data.length - 1;
      if (a < 0) a = 0; if (b >= data.length) b = data.length - 1;
      if (a > b) { res.writeHead(416, { 'Content-Range': 'bytes */' + data.length }); return res.end(); }
      res.writeHead(206, Object.assign(head, { 'Content-Range': 'bytes ' + a + '-' + b + '/' + data.length, 'Content-Length': b - a + 1 }));
      return res.end(data.subarray(a, b + 1));
    }
    res.writeHead(200, Object.assign(head, { 'Content-Length': data.length }));
    res.end(data);
  });
}

// ---------- správa od Ježiška: stiahne sa pri štarte, ak chýba ----------
const SPRAVA_URL = 'https://d2ol7oe51mr4n9.cloudfront.net/user_3JoXPshLBcMJqLl4ZcEw2a2nuvi/c99bac31-1843-461c-be57-a0d19f82aedb.mp3';
const SPRAVA_SUBOR = path.join(ROOT, 'audio', 'sprava-od-jeziska.mp3');
async function stiahniSpravu() {
  try {
    const znacka = SPRAVA_SUBOR + '.zdroj';
    const rovnaka = fs.existsSync(znacka) && fs.readFileSync(znacka, 'utf8') === SPRAVA_URL;
    if (rovnaka && fs.existsSync(SPRAVA_SUBOR) && fs.statSync(SPRAVA_SUBOR).size > 100000) return;
    const r = await fetch(SPRAVA_URL);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    fs.mkdirSync(path.dirname(SPRAVA_SUBOR), { recursive: true });
    fs.writeFileSync(SPRAVA_SUBOR, Buffer.from(await r.arrayBuffer()));
    fs.writeFileSync(znacka, SPRAVA_URL);
    console.log('Správa od Ježiška stiahnutá.');
  } catch (e) { console.error('Správu od Ježiška sa nepodarilo stiahnuť:', e.message); }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    // !!! NEMENIŤ: vytlačená kartička má QR kód https://bubikinepoklady.sk/od-jeziska
    // a vedie na https://bubikinepoklady.sk/?pre=alzbetka. Obe adresy musia fungovať navždy.
    // Poistka: povolí aj veľké písmená, lomku na konci, index.html a podobné zápisy.
    if (/^\/(od-?jeziska|od-?ježiška|jezisko|ježiško|pre|darcek|darček)(\/|\/index\.html|\.html)?$/i.test(decodeURIComponent(url.pathname))) {
      res.writeHead(302, { Location: '/?pre=alzbetka', 'Cache-Control': 'no-store' }); return res.end();
    }
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const fm = /^\/foto\/([\w-]+)$/.exec(url.pathname);
    if (fm) {
      const b64 = await db.get('foto:' + fm[1]);
      if (!b64) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' });
      return res.end(Buffer.from(b64, 'base64'));
    }
    serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    send(res, e.message === 'velke' ? 413 : 500, { chyba: e.message === 'velke' ? 'Súbor je príliš veľký.' : 'Niečo sa pokazilo, skús to znova.' });
  }
}).listen(PORT, '0.0.0.0', async () => {
  try { await seed(); } catch (e) { console.error('seed', e); }
  stiahniSpravu();
  console.log('Bubikine Poklady beží na porte ' + PORT + (DB_URL ? ' (Replit Database)' : ' (súbor data/db.json)') + (HESLO ? '' : ' · POZOR: chýba DIELNA_HESLO'));
});
