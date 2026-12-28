// Tarayıcı paneline enjekte edilir: resmin üstüne gelince "📌 Panoya as" düğmesi.
(() => {
  if (window.__panoPin) return; window.__panoPin = true;
  const post = o => { try { window.webkit.messageHandlers.panobrowse.postMessage(JSON.stringify(o)); } catch (e) {} };
  const CSS = `#__panopin{position:fixed;z-index:2147483647;display:none;align-items:center;gap:6px;padding:8px 14px 8px 11px;
    border-radius:999px;background:#d2382c;color:#fff;font:600 13px/1 system-ui,'Adwaita Sans',sans-serif;letter-spacing:.01em;
    box-shadow:0 6px 22px rgba(0,0,0,.5),0 0 0 2px rgba(255,255,255,.9);cursor:pointer;user-select:none;transition:transform .12s,background .12s}
    #__panopin:hover{transform:scale(1.07);background:#e9473a}#__panopin.ok{background:#1f8a40}#__panopin.busy{opacity:.85}`;
  let btn = null, cur = null, hideT = 0;
  function ensure() {
    if (btn && btn.isConnected) return;
    const st = document.createElement('style'); st.textContent = CSS; (document.head || document.documentElement).appendChild(st);
    btn = document.createElement('div'); btn.id = '__panopin'; btn.textContent = '📌 Panoya as';
    document.documentElement.appendChild(btn);
    btn.addEventListener('click', onClick, true);
    for (const ev of ['mousedown', 'mouseup', 'pointerdown', 'pointerup']) btn.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); }, true);
  }
  const abs = u => { try { return new URL(u, location.href).href; } catch (e) { return null; } };
  function bestSrc(im) {
    const out = [];
    // Bing: üst bağlantıda orijinal resmin adresi (murl) saklı
    const a = im.closest && im.closest('a.iusc,[m]');
    if (a) { try { const m = JSON.parse(a.getAttribute('m')); if (m && m.murl) out.push(m.murl); } catch (e) {} }
    // Google/diğerleri: resim bağlantısının imgurl parametresi
    const l = im.closest && im.closest('a[href*="imgurl="]');
    if (l) { try { const u = new URL(l.href).searchParams.get('imgurl'); if (u) out.push(u); } catch (e) {} }
    if (im.srcset) {
      const c = im.srcset.split(',').map(s => s.trim().split(/\s+/)).map(([u, w]) => [u, parseFloat(w) || 1]).sort((x, y) => y[1] - x[1]);
      if (c[0]) out.push(abs(c[0][0]));
    }
    const s = im.currentSrc || im.src; if (s) out.push(abs(s));
    return [...new Set(out.filter(Boolean))];
  }
  function imgAt(x, y) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el === btn) return cur;
      if (el.tagName === 'IMG') {
        const r = el.getBoundingClientRect();
        if (r.width >= 56 && r.height >= 56 && (el.currentSrc || el.src)) return el;
      }
    }
    return null;
  }
  document.addEventListener('mousemove', e => {
    ensure();
    const im = imgAt(e.clientX, e.clientY);
    clearTimeout(hideT);
    if (im) {
      if (im !== cur) { cur = im; btn.className = ''; btn.textContent = '📌 Panoya as'; }
      const r = im.getBoundingClientRect();
      btn.style.left = Math.max(4, r.left + 8) + 'px'; btn.style.top = Math.max(4, r.top + 8) + 'px'; btn.style.display = 'flex';
    } else hideT = setTimeout(() => { if (btn) btn.style.display = 'none'; cur = null; }, 260);
  }, true);
  window.addEventListener('scroll', () => { if (btn) btn.style.display = 'none'; cur = null; }, true);
  function onClick(e) {
    e.preventDefault(); e.stopPropagation();
    if (!cur) return;
    post({ urls: bestSrc(cur), alt: (cur.alt || cur.title || '').trim().slice(0, 120), page: location.href });
    btn.className = 'ok'; btn.textContent = '✓ Panoya gönderildi';
  }
})();
