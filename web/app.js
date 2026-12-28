'use strict';
// ---------------------------------------------------------------------------
//  Araştırma Panosu — sahne, etkileşim, arayüz, kayıt
// ---------------------------------------------------------------------------
const $ = s => document.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const hex3 = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

const BOARD = { w: 760, h: 480 }, FRAME = 8;
const FOV = 38 * Math.PI / 180;
const PIN_COLORS = { kirmizi: '#d81a12', sari: '#f2b705', mavi: '#1f5fd6', yesil: '#1f9a4a', beyaz: '#ece9e2', siyah: '#1a1a1c' };
const NOTE_COLORS = { sari: '#f3d96a', beyaz: '#f4f0e6', pembe: '#f1a9ba', mavi: '#a8d0ee', yesil: '#c2e3a6' };
const STRING_COLORS = { kirmizi: '#d01810', sari: '#e0a800', mavi: '#2457c5', yesil: '#1f8a40', beyaz: '#e8e4da', siyah: '#202022' };
const PIN_NAMES = { kirmizi: 'Kırmızı', sari: 'Sarı', mavi: 'Mavi', yesil: 'Yeşil', beyaz: 'Beyaz', siyah: 'Siyah' };
const NOTE_NAMES = { sari: 'Sarı', beyaz: 'Fiş kartı', pembe: 'Pembe', mavi: 'Mavi', yesil: 'Yeşil' };

// ------------------------------- Durum --------------------------------------
let S, IMGS = {};
const RT = new Map();          // düğüm başına çalışma verisi (kaydedilmez)
const LRT = new Map();         // ip başına
const rt = n => { let r = RT.get(n.id); if (!r) { r = { th: n.rot || 0, om: 0, push: 0, pushV: 0, lift: 0, hov: 0, vx: 0, lx: n.x, ly: n.y, born: 0 }; RT.set(n.id, r); } return r; };
const byId = id => S.nodes.find(n => n.id === id);
const noPriv = (k, v) => (k[0] === '_' ? undefined : v);
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

function freshState(no = 1) {
  const now = Date.now();
  return { v: 2, id: newId('c'), name: `Araştırma ${no}`, no, created: now, updated: now, saved: false,
    nodes: [{ id: 'kok', x: 0, y: 0, kind: 'pin', pin: 'kirmizi', root: true }], links: [], cam: { x: 0, y: 0, d: 95 }, tip: true };
}

// ------------------------------- Kayıt --------------------------------------
// Her araştırma ayrı kaydedilir. Masaüstünde Python köprüsü (dosyalar), telefonda/tarayıcıda localStorage.
let CASES = [];   // araştırma listesi (özet)
const Store = {
  native: !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.pano),
  _cb: 0, _pend: {},
  post(o) { window.webkit.messageHandlers.pano.postMessage(JSON.stringify(o)); },
  rpc(op, args = {}) {
    if (this.native) return new Promise(res => { const cb = ++this._cb; this._pend[cb] = res; this.post({ t: 'rpc', cb, op, args }); });
    return Promise.resolve(this.local(op, args));
  },
  resolve(cb, r) { const f = this._pend[cb]; delete this._pend[cb]; f && f(r); },
  // --- tarayıcı yedeği
  lget(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  lcases() { const o = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('pano.c.')) { const b = this.lget(k); if (b) o.push(b); } } return o; },
  limgs(b) { const im = {}; for (const n of b.nodes || []) if (n.img) { const d = localStorage.getItem('pano.img.' + n.img); if (d) im[n.img] = d; } return im; },
  local(op, a) {
    if (op === 'list') return this.lcases().map(meta);
    if (op === 'open') { const b = this.lget('pano.c.' + a.id); if (!b) return null; localStorage.setItem('pano.active', a.id); return { board: b, images: this.limgs(b) }; }
    if (op === 'delete') { localStorage.removeItem('pano.c.' + a.id); return true; }
    if (op === 'search') return webSearchJS(a.q, a.offset || 0);
    if (op === 'fetch') return fetchJS(a.urls || []);
  },
  initial() {
    const d = window.__PANO__;
    try { const old = !d && this.lget('pano.board'); if (old) { old.id = old.id || newId('c'); old.no = 1; old.name = old.name || 'Araştırma 1'; old.saved = true; localStorage.setItem('pano.c.' + old.id, JSON.stringify(old)); localStorage.removeItem('pano.board'); } } catch (e) {}
    if (d) { CASES = d.list || []; if (d.board) { IMGS = d.images || {}; return d.board; } return null; }
    const cs = this.lcases(); CASES = cs.map(meta);
    const aid = localStorage.getItem('pano.active');
    const b = cs.find(c => c.id === aid) || cs.sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
    if (b) { IMGS = this.limgs(b); return b; }
    return null;
  },
  saveBoard(thumb = false) {
    if (!S || !S.id || this.off) return;
    S.updated = Date.now(); S.cam = { x: Cam.tx, y: Cam.ty, d: Cam.td };
    if (thumb || !S.thumb || Date.now() - (Store.lastThumb || 0) > 8000) { const t = makeThumb(); if (t) { S.thumb = t; Store.lastThumb = Date.now(); } }
    const js = JSON.parse(JSON.stringify(S, noPriv));
    if (this.native) this.post({ t: 'board', data: js });
    else try { localStorage.setItem('pano.c.' + S.id, JSON.stringify(js)); localStorage.setItem('pano.active', S.id); } catch (e) { toast('Kaydedilemedi (yer yok)'); }
    const m = meta(js), i = CASES.findIndex(c => c.id === m.id); if (i >= 0) CASES[i] = m; else CASES.push(m);
    updateHud();
  },
  saveImage(id, data) {
    if (this.native) this.post({ t: 'img', id, data });
    else try { localStorage.setItem('pano.img.' + id, data); } catch (e) { toast('Resim tarayıcıya kaydedilemedi (yer yok)'); }
  },
};
// Python köprüsü yokken (tarayıcı/telefon) aynı arama: Wikimedia API CORS'a izin verir
const WAPI = (host, p) => fetch(`https://${host}/w/api.php?` + new URLSearchParams({ ...p, format: 'json', formatversion: 2, origin: '*' }), { headers: { 'Api-User-Agent': 'ArastirmaPanosu/1.0' } }).then(r => r.json());
function bigger(th, w) { const m = th.match(/\/(\d+)px-/); const o = []; if (m) for (const s of [1280, 960]) if ((w || 0) > s && s > +m[1]) o.push(th.replace(m[0], `/${s}px-`)); return [...o, th]; }
async function webSearchJS(q, offset) {
  const items = [];
  try {
    if (!offset) for (const h of ['tr.wikipedia.org', 'en.wikipedia.org']) {
      const d = await WAPI(h, { action: 'query', generator: 'search', gsrsearch: q, gsrlimit: 8, prop: 'pageimages', piprop: 'thumbnail|original', pithumbsize: 400 }).catch(() => null);
      for (const pg of (d?.query?.pages || []).sort((a, b) => a.index - b.index)) if (pg.thumbnail && pg.original && !/\.svg$/i.test(pg.original.source))
        items.push({ thumb: pg.thumbnail.source, full: bigger(pg.thumbnail.source, pg.original.width), title: pg.title, src: h.startsWith('tr') ? 'Vikipedi' : 'Wikipedia' });
    }
    const d = await WAPI('commons.wikimedia.org', { action: 'query', generator: 'search', gsrsearch: q + ' filetype:bitmap', gsrnamespace: 6, gsrlimit: 40, gsroffset: offset, prop: 'imageinfo', iiprop: 'url|size', iiurlwidth: 400 });
    for (const pg of (d?.query?.pages || []).sort((a, b) => a.index - b.index)) { const ii = (pg.imageinfo || [])[0]; if (ii?.thumburl) items.push({ thumb: ii.thumburl, full: bigger(ii.thumburl, ii.width), title: pg.title.replace(/^File:/, '').replace(/\.\w+$/, ''), src: 'Commons' }); }
    const seen = new Set(); return { items: items.filter(i => { const k = i.thumb.split('px-').pop(); if (seen.has(k)) return false; seen.add(k); return true; }), next: d?.continue?.gsroffset ?? null };
  } catch (e) { return items.length ? { items, next: null } : { error: String(e.message || e) }; }
}
async function fetchJS(urls) {
  for (const u of urls) {
    try { const r = await fetch(u); const b = await r.blob(); if (!b.type.startsWith('image/')) continue;
      return { data: await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }) }; } catch (e) {}
  }
  return { error: 'indirilemedi' };
}
function meta(b) {
  return { id: b.id, name: b.name, no: b.no, created: b.created, updated: b.updated, saved: b.saved, thumb: b.thumb,
    nodes: Math.max(0, (b.nodes || []).length - 1), links: (b.links || []).length };
}
// panonun küçük önizlemesi (listede görünür)
function makeThumb() {
  if (!R || !W) return null;
  try {
    const hv = [I.hoverNode, I.hoverLink]; I.hoverNode = I.hoverLink = null;
    R.render(buildScene()); [I.hoverNode, I.hoverLink] = hv;
    const c = document.createElement('canvas'); c.width = 384; c.height = 240;
    const x = c.getContext('2d'), sw = R.cv.width, sh = R.cv.height, a = 384 / 240;
    let w = sw, h = sw / a; if (h > sh) { h = sh; w = sh * a; }
    x.drawImage(R.cv, (sw - w) / 2, (sh - h) / 2, w, h, 0, 0, 384, 240);
    return c.toDataURL('image/jpeg', .72);
  } catch (e) { return null; }
}
let saveTimer = 0;
const scheduleSave = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => Store.saveBoard(), 600); };
const saveNow = (thumb) => { clearTimeout(saveTimer); Store.saveBoard(thumb); };

// ------------------------------- Geri al ------------------------------------
const Hist = { past: [], fut: [] };
const snap = () => JSON.stringify({ nodes: S.nodes, links: S.links }, noPriv);
function commit() { Hist.past.push(snap()); if (Hist.past.length > 120) Hist.past.shift(); Hist.fut.length = 0; }
function changed() { scheduleSave(); updateHud(); wake(); }
function restore(js) { const o = JSON.parse(js); S.nodes = o.nodes; S.links = o.links; for (const n of S.nodes) { const r = rt(n); r.lx = n.x; r.ly = n.y; } changed(); }
function undo() { if (!Hist.past.length) return; Hist.fut.push(snap()); restore(Hist.past.pop()); toast('Geri alındı'); }
function redo() { if (!Hist.fut.length) return; Hist.past.push(snap()); restore(Hist.fut.pop()); toast('Yinelendi'); }

// ------------------------------- Kamera -------------------------------------
const Cam = { x: 0, y: 0, d: 95, tx: 0, ty: 0, td: 95, px: 0, py: 0, tpx: 0, tpy: 0, lx: 0, ly: 0, ld: 95 };
function clampCam() {
  Cam.td = clamp(Cam.td, 22, 720);
  Cam.tx = clamp(Cam.tx, -BOARD.w / 2 - 20, BOARD.w / 2 + 20); Cam.ty = clamp(Cam.ty, -BOARD.h / 2 - 20, BOARD.h / 2 + 20);
}
function eye() { return [Cam.x + Cam.px * Cam.d * .10, Cam.y + Cam.py * Cam.d * .08 - Cam.d * .06, Cam.d]; }

// ------------------------------- Kartlar ------------------------------------
const capH = n => !n.cap ? 2.8 : n.cap.length > 90 ? 7.2 : n.cap.length > 45 ? 5.6 : 4.2;
function cardDims(n) {
  if (n.kind === 'note') return n.color === 'beyaz' ? [20, 13] : [15, 15];
  if (n.kind === 'photo') {
    const a = clamp(n.asp || 1, .6, 1.8), M = 14.5;
    const iw = a >= 1 ? M : M * a, ih = a >= 1 ? M / a : M;
    return [iw + 2, ih + 1 + capH(n)];
  }
  return null;
}
const PPC = 64; // cm başına piksel
const imgCache = {};
function getImg(id, cb) {
  if (!id || !IMGS[id]) return null;
  let e = imgCache[id];
  if (!e) { e = imgCache[id] = { img: new Image(), ok: false }; e.img.onload = () => { e.ok = true; cb && cb(); }; e.img.src = IMGS[id]; }
  return e.ok ? e.img : null;
}
function wrapLines(ctx, text, maxW) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const w0 of para.split(/\s+/)) {
      let w = w0;
      while (ctx.measureText(w).width > maxW && w.length > 1) { // tek kelime çok uzunsa böl
        let k = w.length; while (k > 1 && ctx.measureText(w.slice(0, k)).width > maxW) k--;
        if (line) { out.push(line); line = ''; } out.push(w.slice(0, k)); w = w.slice(k);
      }
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}
function fitText(ctx, text, family, maxW, maxH, start, min, lh = 1.2, wt = '') {
  for (let sz = start; sz >= min; sz -= 2) {
    ctx.font = `${wt}${sz}px ${family}`; const L = wrapLines(ctx, text, maxW);
    if (L.length * sz * lh <= maxH) return { L, sz };
  }
  ctx.font = `${wt}${min}px ${family}`; const L = wrapLines(ctx, text, maxW); const k = Math.max(1, Math.floor(maxH / (min * lh)));
  return { L: L.slice(0, k), sz: min };
}
function paperNoise(ctx, w, h, amt, seed) {
  let s = seed * 9301 + 49297;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < 26; i++) { // lekeler / yıpranma
    const x = rnd() * w, y = rnd() * h, r = (rnd() * .25 + .05) * w;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(90,60,20,${amt * rnd()})`); g.addColorStop(1, 'rgba(90,60,20,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
}
function hashStr(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
function drawCard(n) {
  const [w, h] = cardDims(n), c = document.createElement('canvas');
  c.width = Math.round(w * PPC); c.height = Math.round(h * PPC);
  const x = c.getContext('2d'), W = c.width, H = c.height, s = PPC;
  const seed = hashStr(n.id);
  let gloss = null;
  if (n.kind === 'note') {
    const base = NOTE_COLORS[n.color] || NOTE_COLORS.sari;
    x.fillStyle = base; x.fillRect(0, 0, W, H);
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(0,0,0,0.06)'); g.addColorStop(.18, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(60,40,0,0.10)');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    paperNoise(x, W, H, .07, seed);
    let top = 2.4 * s;
    if (n.color === 'beyaz') { // fiş kartı: mavi çizgiler + kırmızı başlık çizgisi
      x.strokeStyle = 'rgba(70,120,200,.45)'; x.lineWidth = 2;
      for (let yy = 3.6 * s; yy < H - .4 * s; yy += .95 * s) { x.beginPath(); x.moveTo(0, yy); x.lineTo(W, yy); x.stroke(); }
      x.strokeStyle = 'rgba(205,40,40,.7)'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, 2.75 * s); x.lineTo(W, 2.75 * s); x.stroke();
      top = 2.5 * s;
    }
    const pad = 1.1 * s;
    let y = top;
    if (n.title) {
      const t = fitText(x, n.title.toLocaleUpperCase('tr'), "'PanoDaktilo', monospace", W - pad * 2, 2.6 * s, 1.2 * s, .6 * s, 1.1, 'bold ');
      x.fillStyle = '#1d1a17'; x.textBaseline = 'alphabetic';
      t.L.forEach((l, i) => x.fillText(l, pad, y + t.sz * (i + .85) * 1.1));
      y += t.L.length * t.sz * 1.1 + .45 * s;
    }
    if (n.text) {
      const t = fitText(x, n.text, "'PanoEl', cursive", W - pad * 2, H - y - .7 * s, 1.55 * s, .55 * s, 1.12);
      x.fillStyle = '#1c2d5c';
      t.L.forEach((l, i) => x.fillText(l, pad, y + t.sz * (i + .85) * 1.12));
    }
    if (!n.title && !n.text) { x.fillStyle = 'rgba(0,0,0,.25)'; x.font = `${.8 * s}px 'PanoEl', cursive`; x.fillText('…', pad, top + s); }
  } else if (n.kind === 'photo') {
    x.fillStyle = '#f2efe6'; x.fillRect(0, 0, W, H);
    paperNoise(x, W, H, .05, seed);
    const ix = 1 * s, iy = 1 * s, iw = W - 2 * s, ih = H - (1 + capH(n)) * s;
    x.fillStyle = '#26231f'; x.fillRect(ix, iy, iw, ih);
    const im = getImg(n.img, () => { n._dirty = true; wake(); });
    if (im) {
      const a = im.width / im.height, b = iw / ih; let sw = im.width, sh = im.height, sx = 0, sy = 0;
      if (a > b) { sw = im.height * b; sx = (im.width - sw) / 2; } else { sh = im.width / b; sy = (im.height - sh) / 2; }
      x.drawImage(im, sx, sy, sw, sh, ix, iy, iw, ih);
      const v = x.createRadialGradient(ix + iw / 2, iy + ih / 2, Math.min(iw, ih) * .35, ix + iw / 2, iy + ih / 2, Math.max(iw, ih) * .75);
      v.addColorStop(0, 'rgba(255,230,190,0.04)'); v.addColorStop(1, 'rgba(40,20,0,0.28)'); x.fillStyle = v; x.fillRect(ix, iy, iw, ih);
    }
    x.strokeStyle = 'rgba(0,0,0,.25)'; x.lineWidth = 2; x.strokeRect(ix, iy, iw, ih);
    if (n.cap) {
      const t = fitText(x, n.cap, "'PanoEl', cursive", W - 2 * s, (capH(n) - 1) * s, 1.5 * s, .55 * s, 1.1);
      x.fillStyle = '#1c2d5c'; x.textAlign = 'center';
      const y0 = iy + ih + (H - iy - ih) / 2 - t.L.length * t.sz * 1.1 / 2;
      t.L.forEach((l, i) => x.fillText(l, W / 2, y0 + t.sz * (i + .82) * 1.1));
      x.textAlign = 'left';
    }
    gloss = [ix / W, 1 - (iy + ih) / H, (ix + iw) / W, 1 - iy / H];
  }
  return { canvas: c, gloss };
}
function cardKey(n) { return [n.kind, n.title, n.text, n.color, n.img, n.cap, n.asp, !!(imgCache[n.img] && imgCache[n.img].ok), document.fonts.status].join('|'); }

// ------------------------------- Sahne --------------------------------------
let R, M = {};
const planeCache = {};
function cardMesh(w, h) { const k = w.toFixed(2) + 'x' + h.toFixed(2); return planeCache[k] || (planeCache[k] = R.mesh(Geo.plane(w, h, 14, 16))); }
function buildStatic() {
  M.plaster = R.mesh(Geo.plane(6000, 4000, 1, 1));
  M.cork = R.mesh(Geo.plane(BOARD.w, BOARD.h, 1, 1));
  M.frameH = R.mesh(Geo.box(BOARD.w + FRAME * 2, FRAME, 3.2));
  M.frameV = R.mesh(Geo.box(FRAME, BOARD.h, 3.2));
  M.quad = R.mesh(Geo.plane(1, 1, 1, 1));
  M.pinHead = R.mesh(Geo.lathe([[0, .35], [.5, .35], [.57, .42], [.53, .53], [.31, .63], [.26, .9], [.25, 1.42], [.33, 1.56], [.66, 1.72], [.79, 1.92], [.77, 2.14], [.62, 2.27], [.36, 2.34], [0, 2.36]], 36));
  M.needle = R.mesh(Geo.lathe([[0, -1.3], [.025, -1.15], [.06, -.9], [.065, .4], [0, .4]], 14));
  M.mapHead = R.mesh(Geo.lathe(Geo.sphereProf(.95, 2.15, 24), 40));
  M.mapNeedle = R.mesh(Geo.lathe([[0, -1.3], [.025, -1.15], [.07, -.9], [.075, 1.4], [0, 1.4]], 14));
  const B = BOARD;
  M.statics = [
    { mesh: M.plaster, model: M4.T(0, 0, -2.2), mat: { mode: 3, color: [1, 1, 1] }, layer: 0 },
    { mesh: M.cork, model: M4.ident(), mat: { mode: 1 }, layer: 0 },
    { mesh: M.frameH, model: M4.T(0, B.h / 2 + FRAME / 2, -.4), mat: { mode: 2, grain: [1, 0] }, layer: 0, shadow: true },
    { mesh: M.frameH, model: M4.T(0, -B.h / 2 - FRAME / 2, -.4), mat: { mode: 2, grain: [1, 0] }, layer: 0, shadow: true },
    { mesh: M.frameV, model: M4.T(-B.w / 2 - FRAME / 2, 0, -.4), mat: { mode: 2, grain: [0, 1] }, layer: 0, shadow: true },
    { mesh: M.frameV, model: M4.T(B.w / 2 + FRAME / 2, 0, -.4), mat: { mode: 2, grain: [0, 1] }, layer: 0, shadow: true },
  ];
}
// iğnenin dünya matrisi
function pinModel(n, x = n.x, y = n.y) {
  const r = rt(n), hs = hashStr(n.id);
  const tx = (hs - .5) * .28, ty = (hashStr(n.id + 'y') - .5) * .28 - .05;
  const sc = n.root ? 1.45 : 1;
  const z = r.push + r.lift * 1.1;
  return M4.chain(M4.T(x, y, z), M4.RX(tx), M4.RY(ty), M4.RZ(hs * 6.28), M4.S(sc));
}
function cardZ(n) { const i = S.nodes.indexOf(n); return .2 + (i % 24) * .011; }
function cardModel(n, extraLift = 0) {
  const [w, h] = cardDims(n), r = rt(n);
  return M4.chain(M4.T(n.x, n.y, cardZ(n) + r.lift * 1.6 + r.push * .6 + extraLift), M4.RZ(r.th), M4.T(0, 1.6 - h / 2, 0));
}
function anchor(n, x, y) { const m = pinModel(n, x, y); const p = M4.xf(m, 0, 0, n.root ? 1.05 : 1.0); return [p[0], p[1], p[2]]; }
function stringPts(A, B, wob, t, sagK = 1) {
  const pts = [], N = 30, dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1;
  const sag = Math.min(L * .022, 2.6) * sagK, nx = -dy / L, ny = dx / L;
  for (let i = 0; i <= N; i++) {
    const s = i / N, b = 4 * s * (1 - s), w = wob ? Math.sin(Math.PI * s) * Math.sin(t * 30 + s * 2) * wob : 0;
    const z0 = lerp(A[2], B[2], s);
    pts.push([lerp(A[0], B[0], s) + nx * w, lerp(A[1], B[1], s) - sag * b + ny * w, z0 + (Math.min(z0, .72) - z0) * b + Math.abs(w) * .3]);
  }
  return pts;
}

// ------------------------------- Etkileşim durumu --------------------------
let TOOL = 'ip';
const PLACE = { nokta: 'kirmizi', not: 'sari', resim: 'mavi' };
const I = { ghost: false, gx: 0, gy: 0, mode: null, sx: 0, sy: 0, mx: -1, my: -1, node: null, moved: false, hoverNode: null, hoverLink: null, target: null, wx: 0, wy: 0, downT: 0 };
let W = 1, H = 1, DPR = 1, time = 0, last = performance.now(), awake = true, rafId = 0;

function projectPt(x, y, z) {
  if (!R.VP) return [0, 0, 1];
  const p = M4.xf(R.VP, x, y, z); return [(p[0] / p[3] * .5 + .5) * W, (1 - (p[1] / p[3] * .5 + .5)) * H, p[3]];
}
function rayAt(sx, sy, z = 0) {
  const nx = sx / W * 2 - 1, ny = 1 - sy / H * 2;
  const a = M4.xf(R.invVP, nx, ny, -1), b = M4.xf(R.invVP, nx, ny, 1);
  const A = [a[0] / a[3], a[1] / a[3], a[2] / a[3]], B = [b[0] / b[3], b[1] / b[3], b[2] / b[3]];
  const t = (z - A[2]) / (B[2] - A[2]); return [lerp(A[0], B[0], t), lerp(A[1], B[1], t)];
}
function pinAt(sx, sy, skip) {
  let best = null, bd = 1e9;
  for (const n of S.nodes) {
    if (n === skip) continue;
    const m = pinModel(n), h = M4.xf(m, 0, 0, n.root ? 2.1 : 1.9), p = projectPt(h[0], h[1], h[2]);
    const e = M4.xf(m, n.root ? 1.4 : 1.0, 0, n.root ? 2.1 : 1.9), q = projectPt(e[0], e[1], e[2]);
    const rad = Math.max(14, Math.hypot(q[0] - p[0], q[1] - p[1]) * 1.5);
    const d = Math.hypot(sx - p[0], sy - p[1]); if (d < rad && d < bd) { bd = d; best = n; }
  }
  return best;
}
function cardAt(sx, sy, skip) {
  for (let i = S.nodes.length - 1; i >= 0; i--) {
    const n = S.nodes[i]; if (n === skip || !cardDims(n)) continue;
    const [w, h] = cardDims(n), r = rt(n), [px, py] = rayAt(sx, sy, cardZ(n));
    const dx = px - n.x, dy = py - n.y, c = Math.cos(-r.th), s = Math.sin(-r.th);
    const lx = dx * c - dy * s, ly = dx * s + dy * c;
    if (Math.abs(lx) <= w / 2 && ly <= 1.6 && ly >= 1.6 - h) return n;
  }
  return null;
}
function linkAt(sx, sy) {
  let best = null, bd = 8;
  for (const l of S.links) {
    const a = byId(l.a), b = byId(l.b); if (!a || !b) continue;
    const pts = stringPts(anchor(a), anchor(b), 0, 0).map(p => projectPt(...p));
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1], vx = x2 - x1, vy = y2 - y1;
      const t = clamp(((sx - x1) * vx + (sy - y1) * vy) / (vx * vx + vy * vy || 1), 0, 1);
      const d = Math.hypot(sx - x1 - vx * t, sy - y1 - vy * t); if (d < bd) { bd = d; best = l; }
    }
  }
  return best;
}
function nodeAt(sx, sy, skip) { return pinAt(sx, sy, skip) || cardAt(sx, sy, skip); }

// ------------------------------- Kare çizimi -------------------------------
const texCache = new Map();
function cardTex(n) {
  const k = cardKey(n); let e = texCache.get(n.id);
  if (!e || e.k !== k || n._dirty) {
    n._dirty = false; const d = drawCard(n);
    e = { k, tex: R.texFromCanvas(d.canvas, e && e.tex), gloss: d.gloss }; texCache.set(n.id, e);
  }
  return e;
}
const strMeshes = new Map();
function strMesh(key, pts) {
  const g = Geo.tube(pts, .15, 8); let m = strMeshes.get(key);
  if (!m) { m = R.mesh(g, true); strMeshes.set(key, m); } else R.updateMesh(m, g);
  m.used = true; return m;
}

function step(dt) {
  let anim = false;
  const k = 1 - Math.exp(-dt * 10);
  for (const key of ['x', 'y', 'd']) { const t = Cam['t' + key]; if (Math.abs(Cam[key] - t) > 1e-3 * (key === 'd' ? 1 : Cam.d * .01)) { Cam[key] = lerp(Cam[key], t, k); anim = true; } else Cam[key] = t; }
  const kp = 1 - Math.exp(-dt * 4);
  Cam.px = lerp(Cam.px, Cam.tpx, kp); Cam.py = lerp(Cam.py, Cam.tpy, kp);
  if (Math.abs(Cam.px - Cam.tpx) + Math.abs(Cam.py - Cam.tpy) > 1e-3) anim = true;
  const kl = 1 - Math.exp(-dt * 2.2);
  Cam.lx = lerp(Cam.lx, Cam.x, kl); Cam.ly = lerp(Cam.ly, Cam.y, kl); Cam.ld = lerp(Cam.ld, Cam.d, kl);
  if (Math.abs(Cam.lx - Cam.x) + Math.abs(Cam.ly - Cam.y) + Math.abs(Cam.ld - Cam.d) > .02) anim = true;
  for (const n of S.nodes) {
    const r = rt(n);
    // itme animasyonu (iğne duvara saplanır)
    const pa = -260 * r.push - 16 * r.pushV; r.pushV += pa * dt; r.push += r.pushV * dt;
    if (Math.abs(r.push) > .002 || Math.abs(r.pushV) > .01) anim = true; else { r.push = 0; r.pushV = 0; }
    const liftT = (I.mode === 'move' && I.node === n && I.moved) ? 1 : (I.hoverNode === n && !I.mode ? .25 : 0);
    const nl = lerp(r.lift, liftT, 1 - Math.exp(-dt * 14)); if (Math.abs(nl - liftT) > .003) anim = true; r.lift = nl;
    // sallanma: kart iğne etrafında döner, hareket ivmesi tork verir
    const vx = (n.x - r.lx) / Math.max(dt, 1e-3); const ax = (vx - r.vx) / Math.max(dt, 1e-3);
    r.vx = lerp(r.vx, vx, .5); r.lx = n.x; r.ly = n.y;
    if (cardDims(n)) {
      const rest = n.rot || 0;
      const acc = -38 * (r.th - rest) - 3.2 * r.om - clamp(ax, -3000, 3000) * .0011;
      r.om += acc * dt; r.th += r.om * dt; r.th = clamp(r.th, rest - .9, rest + .9);
      if (Math.abs(r.om) > .002 || Math.abs(r.th - rest) > .001) anim = true;
    }
    if (Math.abs(vx) > .01) anim = true;
  }
  for (const [id, l] of LRT) { if (l.wob > .002) { l.wob *= Math.exp(-dt * 3.2); anim = true; } else l.wob = 0; }
  return anim;
}

function buildScene() {
  const items = [...M.statics], aos = [];
  const sorted = S.nodes;
  for (const m of strMeshes.values()) m.used = false;
  for (const n of sorted) {
    const r = rt(n), dims = cardDims(n), pm = pinModel(n);
    const pc = hex3(PIN_COLORS[n.pin] || PIN_COLORS.kirmizi);
    const hv = (I.hoverNode === n && !I.mode) || I.target === n;
    const del = TOOL === 'sil' && I.hoverNode === n && !n.root;
    if (dims) {
      const [w, h] = dims, e = cardTex(n);
      items.push({ mesh: cardMesh(w, h), model: cardModel(n), mat: { mode: 5, tex: e.tex, gloss: e.gloss || [2, 2, 2, 2] }, layer: 1, shadow: true, curl: n.kind === 'note' ? .55 : .3, half: [w / 2, h / 2] });
      const cm = M4.chain(M4.T(n.x, n.y, .03), M4.RZ(r.th), M4.T(0, 1.6 - h / 2 - .4, 0), M4.mul(M4.T(0, 0, 0), new Float32Array([w + 3 + r.lift * 6, 0, 0, 0, 0, h + 3 + r.lift * 6, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])));
      aos.push({ model: cm, inner: [w / (w + 3) * .8, h / (h + 3) * .8], str: .5 - r.lift * .25 });
    }
    items.push({ mesh: n.root ? M.mapHead : M.pinHead, model: pm, mat: { color: del ? [1, .1, .05] : pc, rough: n.pin === 'beyaz' ? .35 : .22, clear: .9, emit: del ? .9 : hv ? .35 : 0 }, layer: 1, shadow: true });
    items.push({ mesh: n.root ? M.mapNeedle : M.needle, model: pm, mat: { color: [.82, .82, .84], rough: .18, metal: 1 }, layer: 1, shadow: true });
    const s = n.root ? 4 : 3; const z = cardDims(n) ? cardZ(n) + .02 : .03;
    aos.push({ model: M4.chain(M4.T(n.x + .25, n.y - .35, z + r.lift * 1.2), new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])), inner: [0, 0], str: .45 });
  }
  for (const l of S.links) {
    const a = byId(l.a), b = byId(l.b);
    const lr = LRT.get(l.id) || { wob: 0 }; LRT.set(l.id, lr);
    if (!a || (!b && !lr.to)) continue;
    // film modu: ip uçtan uca "çekilerek" uzar (grow 0→1), hedef iğne henüz yoksa lr.to
    const A = anchor(a); let B = b ? anchor(b) : lr.to;
    if (lr.grow != null && lr.grow < 1) { if (lr.grow <= .01) continue; B = A.map((v, i) => lerp(v, B[i], lr.grow)); }
    const m = strMesh(l.id, stringPts(A, B, lr.wob, time));
    const hv = I.hoverLink === l && !I.mode, delL = hv && TOOL === 'sil';
    items.push({ mesh: m, model: M4.ident(), mat: { mode: 4, noRecv: true, color: delL ? [1, .35, .1] : hex3(STRING_COLORS[l.c] || STRING_COLORS.kirmizi), emit: delL ? 1.2 : hv ? .5 : (lr.glow || 0) }, layer: 1, shadow: true });
  }
  // sürüklenen ip + hayalet iğne
  if (I.mode === 'string' && I.moved) {
    const a = I.node, A = anchor(a);
    let B;
    if (I.target) B = anchor(I.target);
    else {
      const gx = I.wx, gy = I.wy, gm = M4.chain(M4.T(gx, gy, 1.3), M4.RX(.12), M4.RY(-.1));
      items.push({ mesh: M.pinHead, model: gm, mat: { color: hex3(PIN_COLORS[a.root ? 'kirmizi' : (a.pin || 'kirmizi')]), rough: .22, clear: .9, emit: .15 }, layer: 1, shadow: true });
      items.push({ mesh: M.needle, model: gm, mat: { color: [.82, .82, .84], rough: .18, metal: 1 }, layer: 1, shadow: true });
      const p = M4.xf(gm, 0, 0, 1); B = [p[0], p[1], p[2]];
    }
    items.push({ mesh: strMesh('_drag', stringPts(A, B, 0, 0, .35)), model: M4.ident(), mat: { mode: 4, noRecv: true, color: hex3(STRING_COLORS.kirmizi), emit: .1 }, layer: 1, shadow: true });
  }
  if (PLACE[TOOL] && I.ghost && (!I.mode || (I.mode === 'place' && !I.moved))) {
    const bob = Math.sin(time * 4) * .25, gm = M4.chain(M4.T(I.gx, I.gy, 1.6 + bob), M4.RX(.14), M4.RY(-.12));
    items.push({ mesh: M.pinHead, model: gm, mat: { color: hex3(PIN_COLORS[PLACE[TOOL]]), rough: .22, clear: .9, emit: .2 }, layer: 1, shadow: true });
    items.push({ mesh: M.needle, model: gm, mat: { color: [.82, .82, .84], rough: .18, metal: 1 }, layer: 1, shadow: true });
    aos.push({ model: M4.chain(M4.T(I.gx + .2, I.gy - .3, .03), new Float32Array([4, 0, 0, 0, 0, 4, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])), inner: [0, 0], str: .25 });
  }
  for (const [k, m] of strMeshes) if (!m.used) { R.freeMesh(m); strMeshes.delete(k); }
  // ışık: kamerayı gecikmeli izleyen sıcak bir masa lambası
  const D = Math.max(Cam.ld, 40) * .9 + 25;
  const LT = [Cam.lx - Cam.ld * .04, Cam.ly + Cam.ld * .05, 0];
  const lp = [LT[0] - .45 * D, LT[1] + .7 * D, 1.2 * D], ldist = Math.hypot(lp[0] - LT[0], lp[1] - LT[1], lp[2]);
  const cone = Math.atan(Cam.ld * .95 / ldist);
  const light = { pos: lp, target: LT, fov: Math.min(2.6, cone * 2.3), cone, color: [6.2, 5.1, 3.7], near: D * .5, far: D * 3.2 };
  return { cam: { eye: eye(), target: [Cam.x, Cam.y, 0], fov: FOV, near: Math.max(1, Cam.d * .05), far: Cam.d * 6 + 400 }, light, items, aos, aoMesh: M.quad, seed: (time * 60 | 0) % 997, exposure: .9 };
}

function frame(now) {
  rafId = 0;
  if (window.__FILM) return; // film.js kendi döngüsünü çalıştırır
  const rdt = (now - last) / 1000, dt = Math.min(.05, rdt); last = now; time += dt;
  if (awake && rdt < .2 && !window.__PANO_TEST) perfTrack(rdt);
  resize();
  const anim = step(dt);
  R.render(buildScene());
  if (I.chooser) placeChooser();
  updateZoom();
  if (anim || I.mode || (PLACE[TOOL] && I.ghost)) { rafId = RAF(frame); }
  else { awake = false; }
}
const RAF = window.__PANO_TEST ? (f => setTimeout(() => f(performance.now()), 16)) : requestAnimationFrame.bind(window);
function wake() { if (!rafId) { if (!awake) last = performance.now(); awake = true; rafId = RAF(frame); } }
// yavaş ekranlarda çözünürlüğü kendiliğinden düşür
let QS = 1, slowEma = 0;
function perfTrack(dt) {
  slowEma = lerp(slowEma, dt, .08);
  if (slowEma > .026 && QS > .6 && (window.devicePixelRatio || 1) * QS > 1) { QS -= .15; slowEma = .016; }
}
function resize() {
  const cv = R.cv; DPR = Math.min(window.devicePixelRatio || 1, 2) * QS;
  W = cv.clientWidth; H = cv.clientHeight;
  const pw = Math.round(W * DPR), ph = Math.round(H * DPR);
  if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
  R.resize(pw, ph);
}

// ------------------------------- Düğüm işlemleri ---------------------------
function addNode(x, y, extra = {}) {
  const n = { id: newId('n'), x: clamp(x, -BOARD.w / 2 + 3, BOARD.w / 2 - 3), y: clamp(y, -BOARD.h / 2 + 3, BOARD.h / 2 - 3), kind: 'pin', pin: 'kirmizi', rot: (Math.random() - .5) * .16, ...extra };
  S.nodes.push(n); const r = rt(n); r.push = 2.6; r.pushV = 0; r.th = n.rot + (Math.random() < .5 ? -.25 : .25);
  return n;
}
function addLink(a, b, c = 'kirmizi') {
  if (a === b || S.links.some(l => (l.a === a.id && l.b === b.id) || (l.a === b.id && l.b === a.id))) return null;
  const l = { id: newId('l'), a: a.id, b: b.id, c }; S.links.push(l); LRT.set(l.id, { wob: .7 }); return l;
}
function removeNode(n) {
  if (n.root) { toast('Kırmızı başlangıç noktası silinemez'); return; }
  commit(); S.nodes = S.nodes.filter(m => m !== n); S.links = S.links.filter(l => l.a !== n.id && l.b !== n.id);
  RT.delete(n.id); const e = texCache.get(n.id); if (e) R.gl.deleteTexture(e.tex); texCache.delete(n.id); changed();
}
function dropIfOrphan(n) { // araç çubuğundan açılıp vazgeçilen boş nokta
  if (n.root || cardDims(n) || S.links.some(l => l.a === n.id || l.b === n.id)) return;
  S.nodes = S.nodes.filter(m => m !== n); RT.delete(n.id); Hist.past.pop(); changed();
}
function bringToFront(n) { const i = S.nodes.indexOf(n); if (i >= 0 && i !== S.nodes.length - 1) { S.nodes.splice(i, 1); S.nodes.push(n); } }
function pluck(n) { for (const l of S.links) if (l.a === n.id || l.b === n.id) { const r = LRT.get(l.id); if (r) r.wob = Math.max(r.wob, .35); } }

// ------------------------------- Resim içe aktarma -------------------------
function fromDataURL(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => {
      const MX = 1400, k = Math.min(1, MX / Math.max(im.width, im.height));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); // şeffaf PNG'ler siyah olmasın
      x.drawImage(im, 0, 0, c.width, c.height);
      res({ data: c.toDataURL('image/jpeg', .88), asp: im.width / im.height });
    };
    im.onerror = () => rej(new Error('Resim açılamadı')); im.src = src;
  });
}
function readImage(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => fromDataURL(fr.result).then(res, rej);
    fr.onerror = () => rej(fr.error); fr.readAsDataURL(file);
  });
}
async function attachImage(n, file, isNew) {
  try {
    const { data, asp } = typeof file === 'string' ? await fromDataURL(file) : await readImage(file);
    const id = newId('i'); IMGS[id] = data; Store.saveImage(id, data);
    if (!isNew) commit();
    if (n.kind === 'note' && !n.cap) n.cap = [n.title, n.text].filter(Boolean).join(' — ').slice(0, 140);
    n.kind = 'photo'; n.img = id; n.asp = asp; delete n.title; delete n.text;
    rt(n).om += .8; changed();
    return true;
  } catch (e) { toast(e.message || 'Resim okunamadı'); return false; }
}
function pickImage() {
  return new Promise(res => {
    const inp = $('#file'); inp.value = '';
    const onF = () => setTimeout(() => { if (!inp.files || !inp.files.length) { window.removeEventListener('focus', onF); res(null); } }, 600);
    inp.onchange = () => { inp.onchange = null; window.removeEventListener('focus', onF); res(inp.files[0] || null); };
    inp.oncancel = () => { window.removeEventListener('focus', onF); res(null); };
    window.addEventListener('focus', onF);
    inp.click();
  });
}
function makePhoto(n, isNew) { return new Promise(res => openImagePicker(n, isNew, res)); }

// ------------------------------- İnternetten resim -------------------------
const looksUrl = q => /^https:\/\/\S+$/i.test(q.trim());
let lastQuery = '', lastEngine = 'google';
const ENGINES = [['google', 'Google'], ['bing', 'Bing'], ['pinterest', 'Pinterest'], ['yandex', 'Yandex'], ['ddg', 'DuckDuckGo'], ['wiki', 'Vikipedi']];
const ENGINE_URL = {
  google: q => q ? 'https://www.google.com/search?udm=2&q=' + encodeURIComponent(q) : 'https://www.google.com/imghp',
  bing: q => 'https://www.bing.com/images/search?q=' + encodeURIComponent(q), pinterest: q => 'https://www.pinterest.com/search/pins/?q=' + encodeURIComponent(q),
  yandex: q => 'https://yandex.com.tr/gorsel/search?text=' + encodeURIComponent(q), ddg: q => 'https://duckduckgo.com/?iax=images&ia=images&q=' + encodeURIComponent(q),
};
// yan tarayıcı: kullanıcı her yerde arar, seçtiği resim panoya gelir
function openBrowser(q = '', engine = lastEngine, target = null) {
  I.pickTarget = target; if (engine !== 'wiki') lastEngine = engine;
  if (Store.native) Store.post({ t: 'browse', q, engine });
  else window.open((ENGINE_URL[engine] || ENGINE_URL.google)(q), '_blank');
  toast(target ? 'Resmi bul → üstündeki 📌 Panoya as' : 'Tarayıcıda resmin üstündeki 📌 Panoya as düğmesine bas');
}
function webPickStart() { toast('Resim indiriliyor…'); }
async function webPicked(r) {
  if (!r || r.error) { toast('Bu resim indirilemedi — resmi açıp büyük halinde tekrar dene'); return; }
  let n = I.pickTarget && S.nodes.includes(I.pickTarget) ? I.pickTarget : null, isNew = false;
  I.pickTarget = null;
  if (!n) { commit(); const [x, y] = centerNew(); n = addNode(x, y); isNew = true; }
  if (!await attachImage(n, r.data, isNew)) { if (isNew) dropIfOrphan(n); return; }
  bringToFront(n); rt(n).push = 2.2; changed(); toast(isNew ? 'Panoya asıldı 📌' : 'Resim değiştirildi 📌');
  if (!$('#modal').classList.contains('on')) openPhotoEditor(n);
}
function openImagePicker(n, isNew, done = () => {}) {
  let finished = false;
  const fin = ok => { if (!finished) { finished = true; done(ok); } };
  const m = openModal(`<h2>${n.kind === 'photo' ? 'Resmi değiştir' : 'Resim ekle'}</h2>
    <form class="srch" id="isf"><span class="sic">${ICONS.search}</span><input id="iq" autocomplete="off" placeholder="Ne arıyorsun? (ör. Eyfel Kulesi, kedi, bir ünlü…) ya da resim adresi yapıştır" value="${esc(lastQuery)}"><button class="pri" type="submit">Ara</button></form>
    <div class="engines">${ENGINES.map(([k, l]) => `<button type="button" data-e="${k}" class="${k === lastEngine ? 'on' : ''}">${l}</button>`).join('')}<span class="sp"></span><button class="ghost" id="ifile" type="button">${ICONS.folder} Bilgisayardan seç</button></div>
    <p class="ehint" id="ehint"></p>
    <div class="igrid" id="igrid"><div class="iempty">${ICONS.search}<b>Ne arıyorsun?</b><small>Yukarıya yaz ve Enter'a bas. Beğendiğin resme tıkla, panoya asılsın.</small></div></div>
    <div class="row"><button data-cancel class="ghost" type="button">Vazgeç</button><button data-ok hidden></button></div>`,
  null, () => fin(false), { wide: true, enter: false });
  const grid = m.querySelector('#igrid'), inp = m.querySelector('#iq');
  let next = null, q = '', busy = false;
  const useData = async (data, cap) => {
    if (!await attachImage(n, data, isNew)) return false;
    if (cap && !n.cap) { n.cap = cap.slice(0, 140); changed(); }
    m._close(null); fin(true); openPhotoEditor(n); return true;
  };
  const tile = it => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'itile';
    b.innerHTML = `<img loading="lazy" src="${esc(it.thumb)}" alt=""><span class="isrcb">${esc(it.src)}</span><span class="ittl">${esc(it.title)}</span>`;
    b.querySelector('img').onerror = () => b.remove();
    b.onclick = async () => {
      if (b.classList.contains('busy')) return;
      b.classList.add('busy');
      const r = await Store.rpc('fetch', { urls: it.full });
      if (!r || r.error) { b.classList.remove('busy'); toast('Bu resim indirilemedi, başka birini dene'); return; }
      if (!await useData(r.data, it.src === 'Vikipedi' || it.src === 'Wikipedia' ? it.title : '')) b.classList.remove('busy');
    };
    return b;
  };
  const search = async more => {
    if (busy) return;
    if (!more) {
      q = inp.value.trim(); if (!q) return; lastQuery = q;
      if (looksUrl(q)) { // doğrudan resim adresi
        busy = true; grid.innerHTML = `<div class="iempty"><div class="spin"></div><b>Resim indiriliyor…</b></div>`;
        const r = await Store.rpc('fetch', { urls: [q] }); busy = false;
        if (!r || r.error) { grid.innerHTML = `<div class="iempty">${ICONS.photo}<b>Bu adresten resim alınamadı</b><small>${esc(r && r.error || '')}</small></div>`; return; }
        useData(r.data, ''); return;
      }
      grid.innerHTML = `<div class="iempty"><div class="spin"></div><b>Aranıyor…</b></div>`; next = null;
    }
    busy = true; grid.querySelector('.imore')?.remove();
    const r = await Store.rpc('search', { q, offset: more ? next : 0 }); busy = false;
    if (!more) grid.innerHTML = '';
    if (!r || r.error) { grid.innerHTML = `<div class="iempty">${ICONS.close}<b>Arama yapılamadı</b><small>İnternet bağlantını kontrol et. ${esc(r && r.error || '')}</small></div>`; return; }
    if (!r.items.length && !more) { grid.innerHTML = `<div class="iempty">${ICONS.search}<b>Sonuç yok</b><small>Başka kelimeler dene (İngilizce de olur).</small></div>`; return; }
    for (const it of r.items) grid.appendChild(tile(it));
    next = r.next;
    if (next != null) { const mb = document.createElement('button'); mb.type = 'button'; mb.className = 'imore'; mb.textContent = 'Daha fazla göster'; mb.onclick = () => search(true); grid.appendChild(mb); }
  };
  let eng = lastEngine;
  const hint = () => { grid.style.display = eng === 'wiki' ? '' : 'none'; m.querySelector('#ehint').innerHTML = eng === 'wiki'
    ? 'Vikipedi ve Wikimedia Commons sonuçları aşağıda gösterilir.'
    : `<b>${ENGINES.find(e => e[0] === eng)[1]}</b> sağda tarayıcı panelinde açılır. Resmin üstündeki <b>📌 Panoya as</b> düğmesine bas — her yerden resim alabilirsin.`; };
  hint();
  m.querySelectorAll('.engines [data-e]').forEach(b => b.onclick = () => {
    eng = b.dataset.e; m.querySelectorAll('.engines [data-e]').forEach(x => x.classList.toggle('on', x === b)); hint();
    if (inp.value.trim()) m.querySelector('#isf').requestSubmit(); else inp.focus();
  });
  m.querySelector('#isf').onsubmit = e => {
    e.preventDefault(); const q = inp.value.trim();
    if (eng === 'wiki' || looksUrl(q)) return search(false);
    lastQuery = q; lastEngine = eng; m._close(null); fin(true); openBrowser(q, eng, n);
  };
  m.querySelector('#ifile').onclick = async () => {
    const f = await pickImage(); if (!f) return;
    if (await attachImage(n, f, isNew)) { m._close(null); fin(true); openPhotoEditor(n); }
  };
  grid.onscroll = () => { if (next != null && grid.scrollTop + grid.clientHeight > grid.scrollHeight - 160) search(true); };
  if (lastQuery) setTimeout(() => inp.select(), 40);
  if (eng === 'wiki' && lastQuery) search(false);
}

// ------------------------------- Arayüz ------------------------------------
const ICONS = {
  note: '<svg viewBox="0 0 24 24"><path d="M5 3h10l4 4v14H5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8 11h8M8 15h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  photo: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="9" cy="10" r="2" fill="currentColor"/><path d="M4 18l5-5 4 4 3-3 4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="5" fill="currentColor"/><path d="M12 13v9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  fit: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 7L4 12l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 12h10a6 6 0 010 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" transform="translate(0 -4)"/></svg>',
  redo: '<svg viewBox="0 0 24 24" style="transform:scaleX(-1)"><path d="M9 7L4 12l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 12h10a6 6 0 010 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" transform="translate(0 -4)"/></svg>',
  help: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="17" r="1.1" fill="currentColor"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  cut: '<svg viewBox="0 0 24 24"><circle cx="6" cy="17" r="3" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="18" cy="17" r="3" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 15L18 3M16 15L6 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20l4-1L19 8l-3-3L5 16z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  string: '<svg viewBox="0 0 24 24"><circle cx="5" cy="7" r="2.6" fill="currentColor"/><circle cx="19" cy="17" r="2.6" fill="currentColor"/><path d="M6.5 8.5C10 12 14 12 17.5 15.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  move: '<svg viewBox="0 0 24 24"><path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 6.5A1.5 1.5 0 014.5 5H9l2 2h8.5A1.5 1.5 0 0121 8.5v9a1.5 1.5 0 01-1.5 1.5h-15A1.5 1.5 0 013 17.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M5 4h11l3 3v12a1 1 0 01-1 1H6a1 1 0 01-1-1z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8 4v5h7V4M8 20v-6h8v6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M15 15l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  globe: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 12h17M12 3.5c2.6 2.5 3.8 5.4 3.8 8.5s-1.2 6-3.8 8.5c-2.6-2.5-3.8-5.4-3.8-8.5s1.2-6 3.8-8.5z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  card: '<svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="16" rx="1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="3 2"/></svg>',
};
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1800);
}
const pad2 = n => String(n || 1).padStart(2, '0');
const fmtDate = t => t ? new Date(t).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
function updateHud() {
  const c = S.nodes.filter(n => !n.root).length;
  $('#hud .stamp').textContent = `DOSYA NO. ${pad2(S.no)}`;
  $('#hud h1').textContent = S.name || 'Araştırma';
  $('#count').innerHTML = `${c} ipucu · ${S.links.length} bağlantı · <span class="${S.saved ? 'ok' : 'draft'}">${S.saved ? 'kaydedildi' : 'taslak'}</span>`;
  $('#tip').classList.toggle('on', !!S.tip && S.links.length === 0 && S.nodes.length <= 1);
}
function closeMenus() { $('#menu').classList.remove('on'); closeChooser(); }

// seçici: yeni noktaya ne konacak?
function openChooser(n, isNew) {
  closeChooser();
  const el = $('#chooser');
  el.innerHTML = `<button data-k="note">${ICONS.note}<span>Not</span></button><button data-k="photo">${ICONS.globe}<span>Resim / İnternet</span></button><button data-k="pin">${ICONS.pin}<span>Nokta kalsın</span></button>`;
  I.chooser = { n, isNew };
  el.classList.add('on'); placeChooser();
  el.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const k = b.dataset.k; closeChooser();
    if (k === 'note') openNoteEditor(n, isNew);
    else if (k === 'photo') { await makePhoto(n, isNew); }
  };
}
function placeChooser() {
  const c = I.chooser; if (!c) return;
  const p = projectPt(c.n.x, c.n.y, 1); const el = $('#chooser');
  el.style.left = clamp(p[0], 110, W - 110) + 'px'; el.style.top = clamp(p[1] + 26, 10, H - 70) + 'px';
}
function closeChooser() { I.chooser = null; $('#chooser').classList.remove('on'); }

function openModal(html, onOk, onCancel, opt = {}) {
  const m = $('#modal'); m.innerHTML = `<div class="panel${opt.wide ? ' wide' : ''}">${html}</div>`; m.classList.add('on');
  let open = true;
  const close = ok => { if (!open) return; open = false; m.classList.remove('on'); document.removeEventListener('keydown', key, true); if (ok !== null) (ok ? onOk : onCancel)?.(m); };
  m._close = close;
  const key = e => {
    if (e.key === 'Escape') { e.preventDefault(); close(false); }
    if (opt.enter !== false && e.key === 'Enter' && (e.ctrlKey || e.metaKey || e.target.tagName === 'INPUT')) { e.preventDefault(); close(true); }
  };
  document.addEventListener('keydown', key, true);
  m.querySelector('[data-ok]').onclick = () => close(true);
  m.querySelector('[data-cancel]').onclick = () => close(false);
  m.onpointerdown = e => { if (e.target === m) close(false); };
  setTimeout(() => m.querySelector('input,textarea')?.focus(), 30);
  return m;
}
const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function openNoteEditor(n, isNew) {
  const col = n.kind === 'note' ? (n.color || 'sari') : 'sari';
  const sw = Object.entries(NOTE_COLORS).map(([k, v]) => `<button class="sw${k === col ? ' sel' : ''}" data-c="${k}" title="${NOTE_NAMES[k]}" style="--c:${v}"></button>`).join('');
  const m = openModal(`<h2>${n.kind === 'note' ? 'Notu düzenle' : 'Yeni not'}</h2>
    <label>Başlık</label><input id="ntitle" maxlength="60" placeholder="ör. ŞÜPHELİ #1" value="${esc(n.kind === 'note' ? n.title : '')}">
    <label>Not</label><textarea id="ntext" rows="6" placeholder="Ne biliyoruz?">${esc(n.kind === 'note' ? n.text : '')}</textarea>
    <label>Kâğıt</label><div class="sws">${sw}</div>
    <div class="row">${n.kind !== 'pin' || !isNew ? `<button class="ghost" id="nphoto" type="button">${ICONS.photo} Resme çevir</button><span class="sp"></span>` : ''}<button data-cancel class="ghost">Vazgeç</button><button data-ok class="pri">${n.kind === 'note' ? 'Kaydet' : 'Panoya as'}</button></div>`,
  mm => {
    const title = mm.querySelector('#ntitle').value.trim(), text = mm.querySelector('#ntext').value.trim();
    const color = mm.querySelector('.sw.sel')?.dataset.c || 'sari';
    if (!isNew) commit();
    n.kind = 'note'; n.title = title; n.text = text; n.color = color; delete n.img; delete n.cap; delete n.asp;
    bringToFront(n); rt(n).om += isNew ? 1.2 : .6; changed();
  }, () => { if (isNew) dropIfOrphan(n); changed(); });
  m.querySelectorAll('.sw').forEach(b => b.onclick = () => { m.querySelectorAll('.sw').forEach(x => x.classList.remove('sel')); b.classList.add('sel'); });
  const np = m.querySelector('#nphoto'); if (np) np.onclick = () => { m._close(null); openImagePicker(n, false); };
}
function openPhotoEditor(n) {
  const m = openModal(`<h2>Fotoğraf</h2><div class="prev"><img src="${IMGS[n.img] || ''}"></div>
    <label>Fotoğrafın altına yaz</label><textarea id="pcap" rows="3" maxlength="140" placeholder="ör. Olay yeri, 23:40 — şüpheli buradan geçti">${esc(n.cap)}</textarea>
    <div class="row"><button class="ghost" id="pchg">${ICONS.photo} Resmi değiştir</button><button class="ghost" id="pnote">${ICONS.note} Nota çevir</button><span class="sp"></span><button data-cancel class="ghost">Vazgeç</button><button data-ok class="pri">Kaydet</button></div>`,
  mm => { const cap = mm.querySelector('#pcap').value.trim().replace(/\s*\n\s*/g, ' '); if (cap !== (n.cap || '')) { commit(); n.cap = cap; rt(n).om += .5; changed(); } });
  m.querySelector('#pnote').onclick = () => { m._close(null); openNoteEditor(n, false); };
  setTimeout(() => { const t = m.querySelector('#pcap'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }, 40);
  m.querySelector('#pchg').onclick = () => { m._close(null); openImagePicker(n, false); };
}

function openMenu(sx, sy, items) {
  const el = $('#menu');
  el.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : it.sw
    ? `<div class="mrow"><span>${it.label}</span><div class="msw">${Object.entries(it.sw).map(([k, v]) => `<button data-i="${i}" data-c="${k}" class="${k === it.cur ? 'sel' : ''}" style="--c:${v}" title="${it.names?.[k] || k}"></button>`).join('')}</div></div>`
    : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}">${ICONS[it.icon] || ''}<span>${it.label}</span></button>`).join('');
  el.classList.add('on');
  const r = el.getBoundingClientRect();
  el.style.left = clamp(sx, 8, W - r.width - 8) + 'px'; el.style.top = clamp(sy, 8, H - r.height - 8) + 'px';
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const it = items[+b.dataset.i]; el.classList.remove('on');
    it.sw ? it.act(b.dataset.c) : it.act();
  };
}
function nodeMenu(n, sx, sy) {
  const items = [];
  if (n.kind === 'note') items.push({ icon: 'edit', label: 'Notu düzenle', act: () => openNoteEditor(n, false) });
  else items.push({ icon: 'note', label: n.kind === 'photo' ? 'Nota çevir' : 'Not yaz', act: () => openNoteEditor(n, false) });
  if (n.kind === 'photo') items.push({ icon: 'edit', label: 'Açıklama / resim', act: () => openPhotoEditor(n) });
  else items.push({ icon: 'photo', label: 'Resim ekle', act: () => makePhoto(n, false) });
  if (cardDims(n)) items.push({ icon: 'card', label: 'Kartı kaldır (nokta kalsın)', act: () => { commit(); n.kind = 'pin'; delete n.img; delete n.title; delete n.text; delete n.cap; changed(); } });
  items.push('-');
  items.push({ sw: PIN_COLORS, names: PIN_NAMES, cur: n.pin, label: 'İğne', act: c => { commit(); n.pin = c; rt(n).push = .8; changed(); } });
  const deg = S.links.filter(l => l.a === n.id || l.b === n.id).length;
  if (deg) items.push({ icon: 'cut', label: `Bağlantıları kes (${deg})`, act: () => { commit(); S.links = S.links.filter(l => l.a !== n.id && l.b !== n.id); changed(); } });
  if (!n.root) items.push({ icon: 'trash', label: 'Sil', danger: true, act: () => removeNode(n) });
  openMenu(sx, sy, items);
}
function linkMenu(l, sx, sy) {
  openMenu(sx, sy, [
    { sw: STRING_COLORS, names: PIN_NAMES, cur: l.c || 'kirmizi', label: 'İp', act: c => { commit(); l.c = c; LRT.set(l.id, { wob: .5 }); changed(); } },
    '-',
    { icon: 'cut', label: 'İpi kes', danger: true, act: () => { commit(); S.links = S.links.filter(x => x !== l); changed(); } },
  ]);
}
function wallMenu(sx, sy) {
  const [x, y] = rayAt(sx, sy, 0);
  openMenu(sx, sy, [
    { icon: 'pin', label: 'Buraya yeni nokta', act: () => { commit(); const n = addNode(x, y); changed(); openChooser(n, true); } },
    { icon: 'note', label: 'Buraya not', act: () => { commit(); const n = addNode(x, y); changed(); openNoteEditor(n, true); } },
    { icon: 'photo', label: 'Buraya resim', act: async () => { commit(); const n = addNode(x, y); changed(); if (!await makePhoto(n, true)) dropIfOrphan(n); } },
    '-',
    { icon: 'fit', label: 'Hepsini göster', act: fitAll },
  ]);
}
function fitAll() {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const n of S.nodes) { const d = cardDims(n) || [4, 4]; x0 = Math.min(x0, n.x - d[0] / 2); x1 = Math.max(x1, n.x + d[0] / 2); y0 = Math.min(y0, n.y + 1.6 - d[1]); y1 = Math.max(y1, n.y + 2); }
  const bw = x1 - x0 + 16, bh = y1 - y0 + 16, asp = W / H;
  Cam.tx = (x0 + x1) / 2; Cam.ty = (y0 + y1) / 2 + 2;
  Cam.td = Math.max(bh, bw / asp) / (2 * Math.tan(FOV / 2)) * 1.1; Cam.td = Math.max(Cam.td, 60); clampCam(); wake(); scheduleSave();
}
function centerNew() { // görünen alanda, diğer kartlarla çakışmayan bir yer
  const [cx, cy] = rayAt(W / 2, H / 2, 0), [xl, yt] = rayAt(W * .1, H * .16, 0), [xr, yb] = rayAt(W * .9, H * .82, 0);
  const boxes = S.nodes.map(n => { const d = cardDims(n) || [5, 5]; return [n.x - d[0] / 2, n.y + 1.6 - d[1], n.x + d[0] / 2, n.y + 2]; });
  let best = [cx + 14, cy], bs = -1e9;
  for (let i = 0; i < 60; i++) {
    const x = lerp(Math.min(xl + 9, cx), Math.max(xr - 9, cx), Math.random()), y = lerp(Math.min(yb + 18, cy), Math.max(yt - 2, cy), Math.random());
    const me = [x - 9, y - 18, x + 9, y + 2];
    let sc = 0;
    for (const b of boxes) { const ox = Math.min(me[2], b[2]) - Math.max(me[0], b[0]), oy = Math.min(me[3], b[3]) - Math.max(me[1], b[1]); if (ox > -3 && oy > -3) sc -= (ox + 3) * (oy + 3); }
    sc -= Math.hypot(x - cx, y - cy) * .4;
    if (sc > bs) { bs = sc; best = [x, y]; }
  }
  return best;
}

// ------------------------------- Yakınlaştırma -----------------------------
const ZOOM_BASE = 95, ZMIN = 22, ZMAX = 720;
function zoomBy(f, sx = W / 2, sy = H / 2) {
  const [wx, wy] = rayAt(sx, sy, 0), od = Cam.td;
  Cam.td = clamp(Cam.td / f, ZMIN, ZMAX); const k = Cam.td / od;
  Cam.tx = wx - (wx - Cam.tx) * k; Cam.ty = wy - (wy - Cam.ty) * k; clampCam(); wake(); scheduleSave();
}
function zoomReset() { zoomBy(Cam.td / ZOOM_BASE); }
let lastZ = '';
function updateZoom() {
  const z = Math.round(ZOOM_BASE / Cam.d * 100) + '%';
  if (z !== lastZ) { lastZ = z; const el = $('#zpct'); if (el) el.textContent = z; }
  const zi = $('#zin'), zo = $('#zout');
  if (zi) { zi.disabled = Cam.td <= ZMIN + .01; zo.disabled = Cam.td >= ZMAX - .01; }
}

// ------------------------------- Araçlar -----------------------------------
const TOOLS = [
  ['ip', 'string', 'İp', 'İp çek (V)', 'İğneden sürükle → ip çek · karta tıkla → düzenle'],
  ['tasi', 'move', 'Taşı', 'Taşı (M)', 'Noktayı ya da kartı sürükle → yerini değiştir · karta tıkla → düzenle'],
  ['nokta', 'pin', 'Nokta', 'Yeni nokta (N)', 'Bir yer seç ve tıkla → nokta oraya saplanır · sürükle = kaydır · Esc iptal'],
  ['not', 'note', 'Not', 'Yeni not (T)', 'Notu asacağın yeri seç ve tıkla · Esc iptal'],
  ['resim', 'photo', 'Resim', 'Yeni resim (R)', 'Resmi asacağın yeri seç ve tıkla · Esc iptal'],
  ['sil', 'trash', 'Sil', 'Sil (D)', 'Silmek istediğin noktaya ya da ipe tıkla'],
];
const TOOL_KEYS = { v: 'ip', m: 'tasi', n: 'nokta', t: 'not', r: 'resim', d: 'sil', 1: 'ip', 2: 'tasi', 3: 'nokta', 4: 'not', 5: 'resim', 6: 'sil' };
let hintT = 0;
function setTool(t) {
  if (!TOOLS.some(x => x[0] === t)) return;
  const changedTool = t !== TOOL; TOOL = t; I.ghost = false; closeChooser();
  document.querySelectorAll('#tools [data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  document.body.dataset.tool = t;
  const h = $('#toolhint'); h.textContent = TOOLS.find(x => x[0] === t)[4];
  clearTimeout(hintT);
  if (changedTool || PLACE[t]) { h.classList.add('on'); if (!PLACE[t]) hintT = setTimeout(() => h.classList.remove('on'), 2600); }
  if (t === 'ip' && !changedTool) h.classList.remove('on');
  if (I.mx >= 0) hover(I.mx, I.my); setCursor(); wake();
}
// seçilen yere yeni nokta sapla ve kamerayı oraya kaydır
function placeAt(sx, sy) {
  const t = TOOL, [x, y] = rayAt(sx, sy, 0);
  commit(); const n = addNode(x, y, { pin: PLACE[t] }); S.tip = false; changed();
  Cam.tx = n.x; Cam.ty = n.y - (t === 'nokta' ? 2 : 6); clampCam();
  setTool('ip');
  if (t === 'nokta') openChooser(n, true);
  else if (t === 'not') openNoteEditor(n, true);
  else makePhoto(n, true).then(ok => { if (!ok) dropIfOrphan(n); });
}

// ------------------------------- Araştırmalar ------------------------------
const nextNo = () => Math.max(S ? S.no || 0 : 0, ...CASES.map(c => c.no || 0)) + 1;
function loadBoard(b, images) {
  for (const e of texCache.values()) R.gl.deleteTexture(e.tex); texCache.clear();
  for (const m of strMeshes.values()) R.freeMesh(m); strMeshes.clear();
  RT.clear(); LRT.clear(); Hist.past.length = 0; Hist.fut.length = 0;
  Object.assign(IMGS, images || {});
  S = b;
  if (!S.nodes || !S.nodes.some(n => n.root)) S.nodes = [freshState().nodes[0], ...(S.nodes || [])];
  S.links = S.links || []; S.id = S.id || newId('c'); S.no = S.no || nextNo(); S.name = S.name || `Araştırma ${S.no}`;
  const c = S.cam || { x: 0, y: 0, d: 95 };
  Object.assign(Cam, { x: c.x, y: c.y, d: c.d * 1.7, tx: c.x, ty: c.y, td: c.d, lx: c.x, ly: c.y, ld: c.d * 1.7 });
  for (const n of S.nodes) { rt(n); n._dirty = true; }
  I.hoverNode = I.hoverLink = I.target = null; I.mode = null;
  setTool('ip'); updateHud(); wake();
}
async function switchTo(b, images, fresh) {
  closeMenus(); closeCases();
  document.body.classList.add('switching'); await new Promise(r => setTimeout(r, 280));
  loadBoard(b, images);
  if (fresh) saveNow(true);
  document.body.classList.remove('switching');
}
async function newCase() {
  const empty = S.nodes.length <= 1 && !S.saved;
  if (empty) { Store.rpc('delete', { id: S.id }); CASES = CASES.filter(c => c.id !== S.id); }
  else saveNow(true);
  const no = nextNo();
  await switchTo(freshState(no), {}, true);
  toast(empty ? 'Yeni boş pano' : 'Önceki araştırma kaydedildi · yeni boş pano');
}
async function openCase(id) {
  if (id === S.id) { closeCases(); return; }
  saveNow(true);
  const r = await Store.rpc('open', { id });
  if (!r || !r.board) { toast('Araştırma açılamadı'); return; }
  await switchTo(r.board, r.images);
  toast(`Açıldı: ${S.name}`);
}
function openSaveDialog() {
  closeMenus();
  const m = openModal(`<h2>Araştırmayı kaydet</h2>
    <label>Araştırmanın adı</label><input id="cname" maxlength="60" value="${esc(S.name)}">
    <p class="muted left">Kaydettiğin araştırmalar üstteki <b>Araştırmalar</b> listesinde durur, istediğin zaman açıp devam edebilirsin.</p>
    <div class="row"><button data-cancel class="ghost">Vazgeç</button><button data-ok class="pri">${ICONS.save} Kaydet</button></div>`,
  mm => {
    const nm = mm.querySelector('#cname').value.trim() || S.name;
    S.name = nm; S.saved = true; saveNow(true); updateHud();
    toast(`Kaydedildi: ${nm}`);
    const st = $('#hud'); st.classList.remove('flash'); void st.offsetWidth; st.classList.add('flash');
  });
  setTimeout(() => m.querySelector('#cname').select(), 40);
}
async function openCases() {
  closeMenus(); saveNow(true);
  const list = (await Store.rpc('list')) || CASES; CASES = list;
  const el = $('#cases');
  const cards = list.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)).map(c => `
    <div class="case${c.id === S.id ? ' cur' : ''}" data-id="${esc(c.id)}">
      <div class="th">${c.thumb ? `<img src="${c.thumb}">` : `<div class="noth">${ICONS.pin}</div>`}<span class="no">NO. ${pad2(c.no)}</span>${c.id === S.id ? '<span class="badge">AÇIK</span>' : ''}${c.saved ? '' : '<span class="badge draft">TASLAK</span>'}</div>
      <div class="info"><b>${esc(c.name || 'Adsız')}</b><small>${c.nodes} ipucu · ${c.links} bağlantı</small><small>${fmtDate(c.updated)}</small></div>
      <button class="del" title="Sil">${ICONS.trash}</button>
    </div>`).join('');
  el.innerHTML = `<div class="cpanel">
    <header><div><h2>Araştırmalar</h2><small>${list.length} dosya</small></div><button class="x" title="Kapat (Esc)">${ICONS.close}</button></header>
    <div class="grid"><button class="case new">${ICONS.plus}<b>Yeni araştırma</b><small>Boş bir panoyla başla</small></button>${cards}</div></div>`;
  el.classList.add('on');
  el.onclick = async e => {
    if (e.target === el || e.target.closest('.x')) return closeCases();
    if (e.target.closest('.new')) return newCase();
    const card = e.target.closest('.case[data-id]'); if (!card) return;
    const id = card.dataset.id;
    const del = e.target.closest('.del');
    if (del) {
      if (!del.classList.contains('sure')) { del.classList.add('sure'); del.innerHTML = 'Emin misin?'; setTimeout(() => { if (del.isConnected) { del.classList.remove('sure'); del.innerHTML = ICONS.trash; } }, 2500); return; }
      await Store.rpc('delete', { id }); CASES = CASES.filter(c => c.id !== id);
      if (id === S.id) {
        const nx = CASES.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
        if (nx) { const r = await Store.rpc('open', { id: nx.id }); if (r && r.board) loadBoard(r.board, r.images); }
        else { loadBoard(freshState(1), {}); saveNow(true); }
      }
      toast('Araştırma silindi'); return openCases();
    }
    openCase(id);
  };
}
function closeCases() { $('#cases').classList.remove('on'); }

// ------------------------------- İşaretçi ----------------------------------
function setCursor() {
  const cv = R.cv;
  if (PLACE[TOOL] && I.mode !== 'pan') cv.style.cursor = 'none';
  else if (TOOL === 'sil' && !I.mode) cv.style.cursor = (I.hoverNode && !I.hoverNode.root) || I.hoverLink ? 'pointer' : 'default';
  else if (TOOL === 'tasi' && !I.mode && I.hoverNode) cv.style.cursor = 'grab';
  else if (I.mode === 'pan') cv.style.cursor = 'grabbing';
  else if (I.mode === 'move') cv.style.cursor = 'grabbing';
  else if (I.mode === 'string') cv.style.cursor = 'crosshair';
  else if (I.hoverPin) cv.style.cursor = 'crosshair';
  else if (I.hoverNode) cv.style.cursor = 'grab';
  else if (I.hoverLink) cv.style.cursor = 'pointer';
  else cv.style.cursor = 'default';
}
function hover(sx, sy) {
  if (PLACE[TOOL]) { [I.gx, I.gy] = rayAt(sx, sy, 0); I.gx = clamp(I.gx, -BOARD.w / 2 + 3, BOARD.w / 2 - 3); I.gy = clamp(I.gy, -BOARD.h / 2 + 3, BOARD.h / 2 - 3); I.ghost = true; I.hoverNode = I.hoverLink = null; setCursor(); wake(); return; }
  const p = pinAt(sx, sy), n = p || cardAt(sx, sy), l = n ? null : linkAt(sx, sy);
  if (n !== I.hoverNode || l !== I.hoverLink || !!p !== I.hoverPin) { I.hoverNode = n; I.hoverLink = l; I.hoverPin = !!p; wake(); }
  setCursor();
}
const pointers = new Map();
let pinch = null, lastTap = { t: 0, x: 0, y: 0 }, longT = 0;
function onDown(e) {
  if (e.target !== R.cv) return;
  closeMenus();
  try { R.cv.setPointerCapture(e.pointerId); } catch (_) {}
  pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  if (pointers.size === 2) { // iki parmak: yakınlaştır/kaydır
    I.mode = null; const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, td: Cam.td, tx: Cam.tx, ty: Cam.ty }; return;
  }
  const sx = e.offsetX, sy = e.offsetY;
  I.sx = sx; I.sy = sy; I.mx = sx; I.my = sy; I.moved = false; I.downT = performance.now();
  if (e.button === 2) return;
  if (e.button === 1) { I.mode = 'pan'; I.pan = { tx: Cam.tx, ty: Cam.ty }; setCursor(); return; }
  const p = pinAt(sx, sy), c = p ? null : cardAt(sx, sy);
  if (PLACE[TOOL]) { I.mode = 'place'; I.pan = { tx: Cam.tx, ty: Cam.ty }; setCursor(); wake(); return; }
  if (TOOL === 'sil') { I.mode = 'pan'; I.pan = { tx: Cam.tx, ty: Cam.ty }; I.delTarget = p || c || linkAt(sx, sy); setCursor(); return; }
  if (p && !e.shiftKey && TOOL === 'ip') { I.mode = 'string'; I.node = p; }
  else if (p || c) { I.mode = 'move'; I.node = p || c; const [wx, wy] = rayAt(sx, sy, cardZ(I.node)); I.off = [I.node.x - wx, I.node.y - wy]; }
  else { I.mode = 'pan'; I.pan = { tx: Cam.tx, ty: Cam.ty }; }
  if (e.pointerType === 'touch') { clearTimeout(longT); longT = setTimeout(() => { if (!I.moved && I.mode) { const n = I.node; const m = I.mode; I.mode = null; wake(); n ? nodeMenu(n, sx, sy) : (m === 'pan' && (linkAt(sx, sy) ? linkMenu(linkAt(sx, sy), sx, sy) : wallMenu(sx, sy))); } }, 550); }
  setCursor(); wake();
}
function onMove(e) {
  const sx = e.offsetX, sy = e.offsetY;
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: sx, y: sy });
  Cam.tpx = clamp(sx / W * 2 - 1, -1, 1); Cam.tpy = clamp(-(sy / H * 2 - 1), -1, 1); wake();
  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    Cam.td = pinch.td * pinch.d / Math.max(d, 10);
    const vh = 2 * Cam.d * Math.tan(FOV / 2) / H;
    Cam.tx = pinch.tx - (cx - pinch.cx) * vh; Cam.ty = pinch.ty + (cy - pinch.cy) * vh; clampCam(); Cam.x = Cam.tx; Cam.y = Cam.ty; return;
  }
  if (!I.mode) { hover(sx, sy); return; }
  if (!I.moved && Math.hypot(sx - I.sx, sy - I.sy) > 4) {
    I.moved = true; clearTimeout(longT);
    if (I.mode === 'move') { commit(); bringToFront(I.node); }
    closeChooser();
  }
  if (!I.moved) return;
  if (I.mode === 'place') { I.mode = 'pan'; I.ghost = false; }
  if (I.mode === 'pan') {
    const vh = 2 * Cam.d * Math.tan(FOV / 2) / H;
    Cam.tx = I.pan.tx - (sx - I.sx) * vh; Cam.ty = I.pan.ty + (sy - I.sy) * vh; clampCam(); Cam.x = Cam.tx; Cam.y = Cam.ty;
  } else if (I.mode === 'move') {
    const [wx, wy] = rayAt(sx, sy, cardZ(I.node));
    I.node.x = clamp(wx + I.off[0], -BOARD.w / 2 + 2, BOARD.w / 2 - 2); I.node.y = clamp(wy + I.off[1], -BOARD.h / 2 + 2, BOARD.h / 2 - 2);
    pluck(I.node);
  } else if (I.mode === 'string') {
    [I.wx, I.wy] = rayAt(sx, sy, 1.3);
    I.wx = clamp(I.wx, -BOARD.w / 2 + 2, BOARD.w / 2 - 2); I.wy = clamp(I.wy, -BOARD.h / 2 + 2, BOARD.h / 2 - 2);
    const t = nodeAt(sx, sy, I.node);
    if (t !== I.target) I.target = t;
  }
  setCursor();
}
function onUp(e) {
  pointers.delete(e.pointerId); clearTimeout(longT);
  if (pinch) { if (pointers.size < 2) { pinch = null; scheduleSave(); } I.mode = null; return; }
  const sx = e.offsetX, sy = e.offsetY, mode = I.mode, n = I.node;
  I.mode = null; I.node = null;
  if (mode === 'place' && !I.moved) { placeAt(sx, sy); I.moved = false; hover(sx, sy); return; }
  if (TOOL === 'sil' && mode === 'pan' && !I.moved) {
    const t = I.delTarget; I.delTarget = null;
    if (t && t.a) { commit(); S.links = S.links.filter(x => x !== t); I.hoverLink = null; changed(); toast('İp kesildi'); }
    else if (t) { if (!t.root) I.hoverNode = null; removeNode(t); }
    I.moved = false; hover(sx, sy); return;
  }
  if (mode === 'string') {
    if (I.moved) {
      const t = I.target; I.target = null;
      if (t) { commit(); if (addLink(n, t)) { pluck(t); rt(t).push = .7; S.tip = false; changed(); } else { Hist.past.pop(); toast('Bu bağlantı zaten var'); } }
      else {
        commit();
        const nn = addNode(I.wx, I.wy - .0); addLink(n, nn); S.tip = false; changed();
        openChooser(nn, true);
      }
    } else if (!n.root && !cardDims(n)) openChooser(n, false);
    else if (n.root && !cardDims(n)) toast('Kırmızı noktaya basılı tut ve sürükle → yeni ipucu');
  } else if (mode === 'move') {
    if (I.moved) { rt(n).push = .5; changed(); }
    else if (cardDims(n) && e.button === 0) { lastTap.t = 0; editNode(n); I.moved = false; hover(sx, sy); return; }
  } else if (mode === 'pan') { if (I.moved) scheduleSave(); }
  // çift tıklama (dokunmatik dahil)
  const now = performance.now();
  if (!I.moved && e.button === 0 && TOOL === 'ip') {
    if (now - lastTap.t < 380 && Math.hypot(sx - lastTap.x, sy - lastTap.y) < 12) { lastTap.t = 0; dbl(sx, sy); }
    else lastTap = { t: now, x: sx, y: sy };
  }
  I.moved = false; hover(sx, sy); wake();
}
function editNode(n) {
  closeChooser();
  if (n.kind === 'note') openNoteEditor(n, false); else if (n.kind === 'photo') openPhotoEditor(n); else openChooser(n, false);
}
function dbl(sx, sy) {
  closeChooser();
  const n = nodeAt(sx, sy);
  if (n) { if (n.kind === 'note') openNoteEditor(n, false); else if (n.kind === 'photo') openPhotoEditor(n); else openChooser(n, false); return; }
  if (linkAt(sx, sy)) return;
  const [x, y] = rayAt(sx, sy, 0);
  commit(); const nn = addNode(x, y); changed(); openChooser(nn, true);
}
function onWheel(e) {
  e.preventDefault(); closeMenus();
  const mouse = e.deltaMode !== 0 || (e.deltaX === 0 && e.wheelDeltaY && Math.abs(e.wheelDeltaY) % 120 === 0);
  if (e.ctrlKey || mouse) {
    const sx = e.offsetX, sy = e.offsetY, [wx, wy] = rayAt(sx, sy, 0);
    const f = Math.exp(clamp(e.deltaY * (e.deltaMode ? 33 : 1), -200, 200) * (e.ctrlKey ? .01 : .0016));
    const od = Cam.td; Cam.td = clamp(Cam.td * f, 22, 720); const k = Cam.td / od;
    Cam.tx = wx - (wx - Cam.tx) * k; Cam.ty = wy - (wy - Cam.ty) * k; clampCam();
  } else {
    const vh = 2 * Cam.d * Math.tan(FOV / 2) / H; Cam.tx += e.deltaX * vh; Cam.ty -= e.deltaY * vh; clampCam();
  }
  wake(); scheduleSave();
}
function onContext(e) {
  e.preventDefault(); if (e.target !== R.cv) return;
  const sx = e.offsetX, sy = e.offsetY, n = nodeAt(sx, sy);
  if (n) return nodeMenu(n, sx, sy);
  const l = linkAt(sx, sy); if (l) return linkMenu(l, sx, sy);
  wallMenu(sx, sy);
}
function onKey(e) {
  if ($('#modal').classList.contains('on') || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if ($('#cases').classList.contains('on')) { if (k === 'escape') closeCases(); return; }
  if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
  else if (k === 'delete' || k === 'backspace') { if (I.hoverNode) removeNode(I.hoverNode); else if (I.hoverLink) { commit(); S.links = S.links.filter(x => x !== I.hoverLink); I.hoverLink = null; changed(); } }
  else if (k === 'escape') { closeMenus(); closeHelp(); closeCases(); if (I.mode) { I.mode = null; I.target = null; wake(); } else setTool('ip'); }
  else if (k === 'f' && !mod) fitAll();
  else if (k === 'f11') { e.preventDefault(); toggleFull(); }
  else if (k === '+' || k === '=') { e.preventDefault(); zoomBy(1.3); }
  else if (k === '-' || k === '_') { e.preventDefault(); zoomBy(1 / 1.3); }
  else if (k === '0' && mod) { e.preventDefault(); zoomReset(); }
  else if (mod && k === 's') { e.preventDefault(); openSaveDialog(); }
  else if (mod && k === 'o') { e.preventDefault(); openCases(); }
  else if (!mod && TOOL_KEYS[k]) setTool(TOOL_KEYS[k]);
}
function toggleFull() {
  if (Store.native) Store.post({ t: 'full' });
  else if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.();
}
function closeHelp() { $('#help').classList.remove('on'); }

// dosya sürükle-bırak / yapıştır
function onDrop(e) {
  e.preventDefault(); $('#drop').classList.remove('on');
  const f = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('image/'));
  if (!f.length) {
    const dt = e.dataTransfer; if (!dt) return;
    const html = dt.getData('text/html') || '', mm = html.match(/<img[^>]+src=["']([^"']+)["']/i);
    const url = (mm && mm[1]) || (dt.getData('text/uri-list') || dt.getData('text/plain') || '').split('\n')[0].trim();
    if (!looksUrl(url)) return;
    const sx = e.offsetX, sy = e.offsetY; toast('Resim indiriliyor…');
    Store.rpc('fetch', { urls: [url] }).then(async r => {
      if (!r || r.error) { toast('Bu resim indirilemedi'); return; }
      commit(); const [x, y] = rayAt(sx, sy, 0); const n = addNode(x, y); if (!await attachImage(n, r.data, true)) dropIfOrphan(n);
    });
    return;
  }
  const sx = e.offsetX, sy = e.offsetY; const hit = nodeAt(sx, sy);
  (async () => {
    let i = 0;
    for (const file of f) {
      let n;
      if (hit && !cardDims(hit) && !hit.root && i === 0) { n = hit; await attachImage(n, file, false); }
      else { commit(); const [x, y] = rayAt(sx, sy, 0); n = addNode(x + i * 20, y); await attachImage(n, file, true); }
      i++;
    }
  })();
}
function onPaste(e) {
  if ($('#modal').classList.contains('on')) return;
  const it = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'));
  if (!it) return; e.preventDefault();
  commit(); const n = addNode(...centerNew()); attachImage(n, it.getAsFile(), true);
}

// ------------------------------- Başlat ------------------------------------
function demo() { // ?demo — ekran görüntüsü için örnek pano
  S = freshState(); const r = S.nodes[0];
  const mk = (x, y, o) => { const n = addNode(x, y, o); RT.get(n.id).push = 0; RT.get(n.id).th = n.rot; return n; };
  const a = mk(-34, 14, { kind: 'note', title: 'Şüpheli #1', text: 'Gece 23:40\'ta istasyonda görüldü. Siyah palto, şapka.', color: 'sari', pin: 'sari', rot: -.06 });
  const b = mk(30, 20, { kind: 'note', title: 'Tanık', text: 'Kapıcı: "Bir şey duymadım ama ışıklar yanıyordu."', color: 'beyaz', pin: 'mavi', rot: .05 });
  const c = mk(-26, -24, { kind: 'note', title: 'Ses kaydı', text: 'Arka planda tren düdüğü → saat 23:52?', color: 'pembe', pin: 'yesil', rot: .08 });
  const d = mk(36, -22, { kind: 'note', title: '', text: 'Kim bu adam??', color: 'mavi', pin: 'kirmizi', rot: -.04 });
  const e = mk(4, -40, { pin: 'siyah' });
  for (const [p, q] of [[r, a], [r, b], [r, c], [r, d], [c, e], [a, b]]) { const l = addLink(p, q); LRT.get(l.id).wob = 0; }
  S.cam = { x: 0, y: -4, d: 115 }; S.tip = false;
}
function iconScene() {
  S = freshState(); S.tip = false; const r = S.nodes[0];
  const a = addNode(-12, 9.5, { kind: 'note', title: 'Kim?', text: '23:40', color: 'sari', pin: 'sari', rot: -.1 });
  RT.get(a.id).push = 0; RT.get(a.id).th = a.rot;
  const l = addLink(r, a); LRT.get(l.id).wob = 0;
  S.cam = { x: -5, y: 2.5, d: 50 };
  document.body.classList.add('icon');
}
function nextNoInit() { return Math.max(0, ...CASES.map(c => c.no || 0)) + 1; }
async function boot() {
  const cv = $('#gl');
  try { R = new Renderer(cv); }
  catch (e) { $('#err').textContent = 'Grafik başlatılamadı: ' + e.message; $('#err').classList.add('on'); console.error(e); return; }
  buildStatic();
  const init = Store.initial();
  if (/[?&]demo/.test(location.search)) { demo(); Store.off = true; }
  else if (/[?&]icon/.test(location.search)) { iconScene(); Store.off = true; }
  else S = init || freshState(nextNoInit());
  S.id = S.id || newId('c'); S.no = S.no || 1; S.name = S.name || `Araştırma ${S.no}`;
  if (!S.nodes.some(n => n.root)) S.nodes.unshift(freshState().nodes[0]);
  Object.assign(Cam, { x: S.cam.x, y: S.cam.y, d: S.cam.d, tx: S.cam.x, ty: S.cam.y, td: S.cam.d, lx: S.cam.x, ly: S.cam.y, ld: S.cam.d });
  for (const n of S.nodes) rt(n);
  // araç çubuğu
  const tb = $('#tools');
  tb.innerHTML = `<div class="seg">${TOOLS.map(([id, ic, lb, tt]) => `<button data-tool="${id}" title="${tt}">${ICONS[ic]}<span>${lb}</span></button>`).join('')}</div><i></i>
    <button id="bUndo" title="Geri al (Ctrl+Z)" class="ic">${ICONS.undo}</button>
    <button id="bRedo" title="Yinele (Ctrl+Y)" class="ic">${ICONS.redo}</button>
    <button id="bFit" title="Hepsini göster (F)" class="ic">${ICONS.fit}</button>
    <button id="bHelp" title="Yardım" class="ic">${ICONS.help}</button>`;
  tb.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool === TOOL && TOOL !== 'ip' ? 'ip' : b.dataset.tool));
  $('#top').innerHTML = `<button id="bWeb" title="İnternette resim ara (Google, Bing, Pinterest…)">${ICONS.globe}<span>İnternet</span></button>
    <button id="bCases" title="Kayıtlı araştırmalar (Ctrl+O)">${ICONS.folder}<span>Araştırmalar</span></button>
    <button id="bSave" title="Kaydet (Ctrl+S)">${ICONS.save}<span>Kaydet</span></button>
    <button id="bNewCase" class="pri" title="Boş panoyla yeni araştırma">${ICONS.plus}<span>Yeni araştırma</span></button>`;
  $('#bCases').onclick = openCases; $('#bWeb').onclick = () => openBrowser('', lastEngine, null); $('#bSave').onclick = openSaveDialog; $('#bNewCase').onclick = newCase;
  $('#zoom').innerHTML = `<button id="zin" title="Yakınlaştır (+)">${ICONS.plus}</button>
    <button id="zpct" title="%100'e dön (Ctrl+0)">100%</button>
    <button id="zout" title="Uzaklaştır (−)">${ICONS.minus}</button>`;
  let zRep = 0;
  const hold = (id, f) => { const b = $(id);
    b.onpointerdown = e => { e.preventDefault(); zoomBy(f); clearInterval(zRep); const t0 = setTimeout(() => { zRep = setInterval(() => zoomBy(Math.pow(f, .35)), 60); }, 350); b._t0 = t0; };
    const stop = () => { clearTimeout(b._t0); clearInterval(zRep); }; b.onpointerup = stop; b.onpointerleave = stop; b.onpointercancel = stop; };
  hold('#zin', 1.3); hold('#zout', 1 / 1.3); $('#zpct').onclick = zoomReset;
  setTool('ip'); $('#toolhint').classList.remove('on');
  $('#bUndo').onclick = undo; $('#bRedo').onclick = redo; $('#bFit').onclick = fitAll;
  $('#bHelp').onclick = () => $('#help').classList.toggle('on');
  $('#help').onclick = closeHelp;
  cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', onUp);
  cv.addEventListener('pointerleave', () => { if (!I.mode) { Cam.tpx = 0; Cam.tpy = 0; I.hoverNode = null; I.hoverLink = null; wake(); } });
  cv.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('contextmenu', onContext);
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', wake);
  window.addEventListener('paste', onPaste);
  window.addEventListener('dragover', e => { e.preventDefault(); $('#drop').classList.add('on'); });
  window.addEventListener('dragleave', e => { if (!e.relatedTarget) $('#drop').classList.remove('on'); });
  window.addEventListener('drop', onDrop);
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu,#chooser') && e.target !== cv) closeMenus(); });
  // yazı tipleri hazır olmadan kart çizme (en fazla 1.5 sn bekle)
  await Promise.race([Promise.allSettled(["40px PanoEl", "40px PanoDaktilo", "bold 40px PanoDaktilo"].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 1500))]);
  updateHud(); wake();
  setTimeout(() => { for (const n of S.nodes) n._dirty = true; wake(); }, 600);
  // yazı tipleri yüklenince kartları yeniden çiz
  const redraw = () => { for (const n of S.nodes) n._dirty = true; wake(); };
  Promise.allSettled(["40px PanoEl", "40px PanoDaktilo", "bold 40px PanoDaktilo"].map(f => document.fonts.load(f))).then(redraw);
  document.fonts.ready.then(redraw); document.fonts.addEventListener?.('loadingdone', redraw);
  document.body.classList.add('ready');
}
let gz = null;
function pinchStart(cx, cy) { const [wx, wy] = rayAt(cx, cy, 0); gz = { td: Cam.td, tx: Cam.tx, ty: Cam.ty, wx, wy }; closeMenus(); }
function pinchZoom(sc) {
  if (!gz) return; Cam.td = clamp(gz.td / Math.max(sc, .05), 22, 720); const k = Cam.td / gz.td;
  Cam.tx = gz.wx - (gz.wx - gz.tx) * k; Cam.ty = gz.wy - (gz.wy - gz.ty) * k; clampCam(); wake(); scheduleSave();
}
window.PANO = { openBrowser, webPickStart, webPicked, openImagePicker, zoomBy, zoomReset, _rpc: (cb, r) => Store.resolve(cb, r), setTool, newCase, openCases, openCase, openSaveDialog, pinchStart, pinchZoom, bench(n = 30) { const g = R.gl; g.finish(); const t = performance.now(); for (let i = 0; i < n; i++) { Cam.px = Math.sin(i); R.render(buildScene()); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)); } return (performance.now() - t) / n; }, get S() { return S; }, attachImage, addNode, addLink, wake, fitAll, Cam, I, onDown, onMove, onUp, nodeMenu, openNoteEditor, openChooser, projectPt };
boot();
