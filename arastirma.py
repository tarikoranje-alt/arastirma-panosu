#!/usr/bin/env python3
"""Araştırma Panosu — GTK4 + WebKit penceresi.

Araştırmalar: ~/.local/share/arastirma-panosu/arastirmalar/<id>.json  (aktif olan: aktif)
Resimler:     ~/.local/share/arastirma-panosu/resimler/<id>.jpg

Test için (ekran görüntüsü):
  PANO_SHOT=/yol/x.png [PANO_Q='?demo'] [PANO_JS='js kodu'] [PANO_WAIT=3] [PANO_DATA=/başka/klasör] arastirma.py
"""
import base64, json, os, re, sys, tempfile, threading, urllib.error, urllib.parse, urllib.request

import gi
gi.require_version('Gtk', '4.0')
gi.require_version('WebKit', '6.0')
from gi.repository import Gio, GLib, Gtk, WebKit  # noqa: E402

APP_DIR = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, APP_DIR)
WEB = os.path.join(APP_DIR, 'web')
DATA = os.environ.get('PANO_DATA') or os.path.join(GLib.get_user_data_dir(), 'arastirma-panosu')
IMG = os.path.join(DATA, 'resimler')
BOARD = os.path.join(DATA, 'pano.json')          # eski tek pano (taşınır)
CASES = os.path.join(DATA, 'arastirmalar')
ACTIVE = os.path.join(DATA, 'aktif')
SAFE_ID = re.compile(r'^[a-z0-9]{4,40}$')


def atomic_write(path, data: bytes):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix='.tmp')
    with os.fdopen(fd, 'wb') as f:
        f.write(data)
    os.replace(tmp, path)


# ------------------------------------------------------------- internet resimleri
UA = 'ArastirmaPanosu/1.0 (kisisel masaustu arastirma panosu; WebKitGTK)'
MAX_IMG = 25 << 20


def http_get(url, accept=None, limit=4 << 20, timeout=15, ua=None, referer=None):
    h = {'User-Agent': ua or UA, 'Accept': accept or '*/*'}
    if referer:
        h['Referer'] = referer
    with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=timeout) as r:
        data = r.read(limit + 1)
        if len(data) > limit:
            raise ValueError('çok büyük')
        return data, r.headers.get('Content-Type', '')


def api(host, params):
    q = urllib.parse.urlencode({**params, 'format': 'json', 'formatversion': 2})
    data, _ = http_get(f'https://{host}/w/api.php?{q}', 'application/json')
    return json.loads(data)


def sizes(thumb, width, _have=None):
    """Wikimedia küçük resim adresinden büyük boy adresleri üret (orijinaller sınırlı)."""
    m = re.search(r'/(\d+)px-', thumb)
    out = []
    if m:
        for w in (1280, 960):
            if (width or 0) > w and w > int(m.group(1)):
                out.append(thumb[:m.start()] + f'/{w}px-' + thumb[m.end():])
    return out + [thumb]


def web_search(q, offset=0):
    items, nxt = [], None
    if offset == 0:  # Vikipedi makale görselleri — en alakalı sonuçlar önce
        for host in ('tr.wikipedia.org', 'en.wikipedia.org'):
            try:
                d = api(host, {'action': 'query', 'generator': 'search', 'gsrsearch': q, 'gsrlimit': 8,
                               'prop': 'pageimages', 'piprop': 'thumbnail|original', 'pithumbsize': 400})
            except Exception:  # noqa: BLE001
                continue
            for pg in sorted(d.get('query', {}).get('pages', []), key=lambda p: p.get('index', 99)):
                o, t = pg.get('original'), pg.get('thumbnail')
                if o and t and not o['source'].lower().endswith('.svg'):
                    items.append({'thumb': t['source'], 'full': sizes(t['source'], o.get('width'), 400), 'w': o.get('width'), 'h': o.get('height'),
                                  'title': pg.get('title', ''), 'src': 'Vikipedi' if host.startswith('tr') else 'Wikipedia'})
    try:
        d = api('commons.wikimedia.org', {'action': 'query', 'generator': 'search', 'gsrsearch': q + ' filetype:bitmap',
                                          'gsrnamespace': 6, 'gsrlimit': 40, 'gsroffset': offset,
                                          'prop': 'imageinfo', 'iiprop': 'url|size', 'iiurlwidth': 400})
        nxt = d.get('continue', {}).get('gsroffset')
        for pg in sorted(d.get('query', {}).get('pages', []), key=lambda p: p.get('index', 99)):
            ii = (pg.get('imageinfo') or [{}])[0]
            th = ii.get('thumburl')
            if not th:
                continue
            title = re.sub(r'\.(jpe?g|png|gif|webp|tiff?)$', '', pg.get('title', '').removeprefix('File:'), flags=re.I)
            items.append({'thumb': th, 'full': sizes(th, ii.get('width'), 400), 'w': ii.get('width'), 'h': ii.get('height'),
                          'title': title, 'src': 'Commons'})
    except Exception as e:  # noqa: BLE001
        if not items:
            return {'error': str(e)}
    seen, out = set(), []
    for it in items:  # aynı resmi iki kez gösterme
        k = it['thumb'].split('/')[-1].split('px-', 1)[-1]
        if k not in seen:
            seen.add(k)
            out.append(it)
    return {'items': out, 'next': nxt}


def fetch_image(urls, ua=None, referer=None):
    last = 'indirilemedi'
    for u in urls or []:
        if not isinstance(u, str):
            continue
        if u.startswith('data:image/'):  # Google küçük resimleri gömülü gelir
            if len(u) < MAX_IMG * 4 // 3 and not u.startswith('data:image/svg'):
                return {'data': u}
            continue
        if not u.startswith(('https://', 'http://')):
            continue
        for ref in (None, referer, urllib.parse.urlsplit(u)._replace(path='/', query='', fragment='').geturl()):
            try:
                data, ct = http_get(u, 'image/avif,image/webp,image/*,*/*;q=0.8', limit=MAX_IMG, timeout=25, ua=ua, referer=ref)
                ct = ct.split(';')[0].strip().lower()
                if not ct.startswith('image/') or 'svg' in ct:
                    last = 'bu adres bir resim değil'
                    break
                return {'data': f'data:{ct};base64,' + base64.b64encode(data).decode()}
            except urllib.error.HTTPError as e:
                last = f'HTTP {e.code}'
                if e.code not in (401, 403):
                    break
            except Exception as e:  # noqa: BLE001
                last = str(e)
                break
    return {'error': last}


def read_json(p):
    try:
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def case_path(cid):
    return os.path.join(CASES, cid + '.json')


def migrate():
    """Eski tek pano.json → ilk araştırma."""
    old = read_json(BOARD)
    if not old:
        return
    os.makedirs(CASES, exist_ok=True)
    cid = old.get('id') or 'c' + format(int(GLib.get_real_time() / 1000), 'x')
    old.update(id=cid, name=old.get('name') or 'Araştırma 1', no=old.get('no') or 1, saved=True)
    old.setdefault('created', int(os.path.getmtime(BOARD) * 1000))
    old.setdefault('updated', old['created'])
    atomic_write(case_path(cid), json.dumps(old, ensure_ascii=False).encode())
    atomic_write(ACTIVE, cid.encode())
    os.replace(BOARD, BOARD + '.eski')


def all_cases():
    out = []
    try:
        names = os.listdir(CASES)
    except OSError:
        return out
    for fn in names:
        if fn.endswith('.json') and SAFE_ID.match(fn[:-5]):
            b = read_json(os.path.join(CASES, fn))
            if b:
                out.append(b)
    return out


def meta(b):
    return {k: b.get(k) for k in ('id', 'name', 'no', 'created', 'updated', 'saved', 'thumb')} | {
        'nodes': max(0, len(b.get('nodes', [])) - 1), 'links': len(b.get('links', []))}


def images_for(board):
    images = {}
    for n in board.get('nodes', []):
        i = n.get('img')
        if i and SAFE_ID.match(i):
            try:
                with open(os.path.join(IMG, i + '.jpg'), 'rb') as f:
                    images[i] = 'data:image/jpeg;base64,' + base64.b64encode(f.read()).decode()
            except OSError:
                pass
    return images


def gc_images(cases):
    """Hiçbir araştırmanın kullanmadığı, 7 günden eski resimleri sil."""
    used = {n.get('img') for b in cases for n in b.get('nodes', []) if n.get('img')}
    try:
        for fn in os.listdir(IMG):
            p = os.path.join(IMG, fn)
            if fn.endswith('.jpg') and fn[:-4] not in used and os.path.getmtime(p) < GLib.get_real_time() / 1e6 - 7 * 86400:
                os.remove(p)
    except OSError:
        pass


def load():
    migrate()
    cases = all_cases()
    gc_images(cases)
    try:
        with open(ACTIVE, encoding='utf-8') as f:
            aid = f.read().strip()
    except OSError:
        aid = ''
    board = next((b for b in cases if b.get('id') == aid), None)
    if board is None and cases:
        board = max(cases, key=lambda b: b.get('updated') or 0)
    return {'board': board, 'images': images_for(board) if board else {}, 'list': [meta(b) for b in cases]}


class App(Gtk.Application):
    def __init__(self):
        super().__init__(application_id='dev.tarik.ArastirmaPanosu', flags=Gio.ApplicationFlags.NON_UNIQUE if os.environ.get('PANO_SHOT') or os.environ.get('PANO_FILM') else Gio.ApplicationFlags.DEFAULT_FLAGS)
        self.win = None

    def do_activate(self):
        if self.win:
            self.win.present()
            return
        win = self.win = Gtk.ApplicationWindow(application=self, title='Araştırma Panosu')
        win.set_default_size(int(os.environ.get('PANO_W', 1440)), int(os.environ.get('PANO_H', 900)))
        win.set_icon_name('dev.tarik.ArastirmaPanosu')

        ucm = WebKit.UserContentManager()
        ucm.register_script_message_handler('pano', None)
        ucm.connect('script-message-received::pano', self.on_msg)
        data = load()
        if os.environ.get('PANO_SHOT'):
            ucm.add_script(WebKit.UserScript.new('window.__PANO_TEST=1;', WebKit.UserContentInjectedFrames.TOP_FRAME,
                                                 WebKit.UserScriptInjectionTime.START, None, None))
        src = 'window.__PANO__=' + json.dumps(data, ensure_ascii=False).replace('</', '<\\/') + ';'
        ucm.add_script(WebKit.UserScript.new(src, WebKit.UserContentInjectedFrames.TOP_FRAME,
                                             WebKit.UserScriptInjectionTime.START, None, None))
        wv = self.wv = WebKit.WebView(user_content_manager=ucm)
        s = wv.get_settings()
        s.set_enable_webgl(True)
        s.set_hardware_acceleration_policy(WebKit.HardwareAccelerationPolicy.ALWAYS)
        s.set_allow_file_access_from_file_urls(True)
        s.set_enable_developer_extras(True)
        s.set_enable_write_console_messages_to_stdout(True)
        s.set_javascript_can_access_clipboard(True)
        wv.set_background_color(_rgba('#0b0a09'))
        wv.connect('decide-policy', self.on_policy)
        # touchpad çimdik → pano yakınlaştırma (WebKit'in sayfa yakınlaştırması yerine)
        gz = Gtk.GestureZoom()
        gz.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
        gz.connect('begin', self.on_zoom_begin)
        gz.connect('scale-changed', lambda g, sc: self.js(f'PANO.pinchZoom({sc:.4f})'))
        wv.add_controller(gz)
        self.paned = Gtk.Paned(orientation=Gtk.Orientation.HORIZONTAL, wide_handle=True)
        wv.set_size_request(380, -1)
        self.paned.set_start_child(wv)
        self.paned.set_shrink_start_child(False)
        self.paned.set_shrink_end_child(False)
        self.browser = None
        win.set_child(self.paned)
        Gtk.Settings.get_default().set_property('gtk-application-prefer-dark-theme', True)
        uri = GLib.filename_to_uri(os.path.join(WEB, 'index.html'), None) + os.environ.get('PANO_Q', '')
        wv.load_uri(uri)
        win.present()
        if os.environ.get('PANO_SHOT'):
            wv.connect('load-changed', self.on_load_test)

    def js(self, code):
        self.wv.evaluate_javascript(code, -1, None, None, None, None, None)

    def on_zoom_begin(self, g, seq):
        g.set_state(Gtk.EventSequenceState.CLAIMED)
        ok, x, y = g.get_bounding_box_center()
        self.js(f'PANO.pinchStart({x if ok else 0:.1f},{y if ok else 0:.1f})')

    def on_policy(self, wv, decision, kind):
        # panonun dışına gezinmeyi engelle (sürüklenen bağlantılar vs.)
        if kind == WebKit.PolicyDecisionType.NAVIGATION_ACTION:
            uri = decision.get_navigation_action().get_request().get_uri()
            if not uri.startswith('file://'):
                decision.ignore()
                return True
        return False

    def on_msg(self, ucm, value):
        try:
            m = json.loads(value.to_string())
        except ValueError:
            return
        t = m.get('t')
        if t == 'board':
            b = m['data']
            cid = str(b.get('id', ''))
            if SAFE_ID.match(cid):
                atomic_write(case_path(cid), json.dumps(b, ensure_ascii=False).encode())
                atomic_write(ACTIVE, cid.encode())
        elif t == 'rpc':
            self.rpc(m.get('cb'), m.get('op'), m.get('args') or {})
        elif t == 'img':
            i, d = m.get('id', ''), m.get('data', '')
            if SAFE_ID.match(i) and ',' in d:
                atomic_write(os.path.join(IMG, i + '.jpg'), base64.b64decode(d.split(',', 1)[1]))
        elif t == 'browse':
            self.open_browser(str(m.get('q', ''))[:300], m.get('engine') or None)
        elif t == 'full':
            self.win.unfullscreen() if self.win.is_fullscreen() else self.win.fullscreen()
        elif t == 'frame' and os.environ.get('PANO_FILM'):  # film modu: kareyi diske yaz, sıradakini iste
            d = m.get('d', '')
            if ',' in d:
                with open(os.path.join(os.environ['PANO_FILM'], 'f%05d.jpg' % int(m.get('i', 0))), 'wb') as f:
                    f.write(base64.b64decode(d.split(',', 1)[1]))
            self.js('FILM.ack()')
        elif t == 'filmlog' and os.environ.get('PANO_FILM'):
            print('FILM', m.get('msg'), flush=True)
        elif t == 'filmdone' and os.environ.get('PANO_FILM'):
            with open(os.path.join(os.environ['PANO_FILM'], 'cues.json'), 'w') as f:
                json.dump(m.get('cues', {}), f, ensure_ascii=False, indent=1)
            print('FILM DONE', flush=True)
            self.quit()

    # ------------------------------------------------ yan tarayıcı
    def open_browser(self, q='', engine=None):
        if self.browser is None:
            from tarayici import Browser
            with open(os.path.join(WEB, 'tarayici-pin.js'), encoding='utf-8') as f:
                pin = f.read()
            self.browser = Browser(os.path.join(DATA, 'tarayici'),
                                   os.path.join(GLib.get_user_cache_dir(), 'arastirma-panosu', 'tarayici'),
                                   pin, self.on_pick, self.close_browser, self.toggle_wide)
            self.paned.set_end_child(self.browser)
        if not self.browser.get_visible() or self.paned.get_end_child() is None:
            self.browser.set_visible(True)
        w = self.win.get_width() or 1400
        if not self.browser.get_mapped():
            GLib.idle_add(lambda: self.paned.set_position(int((self.win.get_width() or w) * .5)) and False)
        self.browser.search(q, engine)
        self.browser.wv.grab_focus()

    def close_browser(self):
        if self.browser:
            self.browser.set_visible(False)
        self.wv.grab_focus()

    def toggle_wide(self):
        w = self.win.get_width() or 1400
        self.paned.set_position(int(w * (.5 if self.paned.get_position() < w * .3 else .18)))

    def on_pick(self, urls, alt, page):
        self.js('PANO.webPickStart()')
        ua = self.browser.user_agent() if self.browser else None

        def work():
            r = fetch_image(urls, ua=ua, referer=page)
            r['alt'] = alt
            GLib.idle_add(lambda: self.js(f'PANO.webPicked({json.dumps(r, ensure_ascii=False)})') and False)
        threading.Thread(target=work, daemon=True).start()

    def rpc(self, cb, op, a):
        if op in ('search', 'fetch'):  # ağ işleri arka planda; bitince JS'e dön
            def work():
                try:
                    r = web_search(str(a.get('q', ''))[:200], int(a.get('offset') or 0)) if op == 'search' else fetch_image(a.get('urls'))
                except Exception as e:  # noqa: BLE001
                    r = {'error': str(e)}
                GLib.idle_add(lambda: self.js(f'PANO._rpc({int(cb or 0)}, {json.dumps(r, ensure_ascii=False)})') and False)
            threading.Thread(target=work, daemon=True).start()
            return
        res = None
        cid = str(a.get('id', ''))
        if op == 'list':
            res = [meta(b) for b in all_cases()]
        elif op == 'open' and SAFE_ID.match(cid):
            b = read_json(case_path(cid))
            if b:
                atomic_write(ACTIVE, cid.encode())
                res = {'board': b, 'images': images_for(b)}
        elif op == 'delete' and SAFE_ID.match(cid):
            try:
                os.remove(case_path(cid))
                res = True
            except OSError:
                res = False
        self.js(f'PANO._rpc({int(cb or 0)}, {json.dumps(res, ensure_ascii=False)})')

    # --- test: yüklen, isteğe bağlı JS çalıştır, ekran görüntüsü al, çık
    def on_load_test(self, wv, ev):
        if ev != WebKit.LoadEvent.FINISHED:
            return
        js = os.environ.get('PANO_JS')
        wait = float(os.environ.get('PANO_WAIT', 3))

        def run_js():
            if js:
                wv.evaluate_javascript(js, -1, None, None, None, None, None)
            if os.environ.get('PANO_BROWSE'):  # test: yan tarayıcıyı aç, içinde JS çalıştır
                self.open_browser(os.environ['PANO_BROWSE'])
                bjs = os.environ.get('PANO_BJS')
                if bjs:
                    GLib.timeout_add(int(wait * 500), lambda: self.browser.wv.evaluate_javascript(bjs, -1, None, None, None, None, None) and False)
            GLib.timeout_add(int(wait * 1000), shot)
            return False

        def shot():
            wv.get_snapshot(WebKit.SnapshotRegion.VISIBLE, WebKit.SnapshotOptions.NONE, None, done)
            return False

        def done(wv, res):
            try:
                tex = wv.get_snapshot_finish(res)
                tex.save_to_png(os.environ['PANO_SHOT'])
                print('SHOT OK', os.environ['PANO_SHOT'], flush=True)
            except Exception as e:  # noqa: BLE001
                print('SHOT FAIL', e, flush=True)
            self.quit()

        GLib.timeout_add(1200, run_js)


def _rgba(h):
    from gi.repository import Gdk
    c = Gdk.RGBA()
    c.parse(h)
    return c


if __name__ == '__main__':
    sys.exit(App().run([sys.argv[0]]))
