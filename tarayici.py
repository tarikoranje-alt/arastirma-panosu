"""Araştırma Panosu — yan tarayıcı paneli.

Kullanıcı Google Görseller / Bing / Pinterest / Yandex / DuckDuckGo'da kendisi arar;
resmin üstündeki "📌 Panoya as" düğmesi, sağ tık menüsü ya da sürükle-bırak ile resim panoya gelir.
"""
import os
import urllib.parse

import gi
gi.require_version('Gtk', '4.0')
gi.require_version('WebKit', '6.0')
from gi.repository import Gdk, Gio, GLib, Gtk, Pango, WebKit  # noqa: E402

ENGINES = [
    ('google', 'Google', 'https://www.google.com/search?udm=2&q={q}', 'https://www.google.com/imghp?hl=tr'),
    ('bing', 'Bing', 'https://www.bing.com/images/search?q={q}', 'https://www.bing.com/images'),
    ('pinterest', 'Pinterest', 'https://www.pinterest.com/search/pins/?q={q}', 'https://www.pinterest.com/'),
    ('yandex', 'Yandex', 'https://yandex.com.tr/gorsel/search?text={q}', 'https://yandex.com.tr/gorsel/'),
    ('ddg', 'DuckDuckGo', 'https://duckduckgo.com/?iax=images&ia=images&q={q}', 'https://duckduckgo.com/?ia=images'),
]

CSS = b"""
.pbrowser { background: #16130f; }
.pbrowser .phead { padding: 6px 8px; background: #1d1915; border-bottom: 1px solid rgba(255,236,205,.10); }
.pbrowser .phead button { min-height: 30px; min-width: 30px; padding: 2px 8px; border-radius: 8px; background: transparent;
  color: #efe6d6; border: none; box-shadow: none; }
.pbrowser .phead button:hover { background: rgba(255,240,220,.09); }
.pbrowser .phead button.eng { font-size: 12px; color: #b9ab95; }
.pbrowser .phead button.eng.on { background: #d2382c; color: #fff; }
.pbrowser .phead entry { min-height: 30px; border-radius: 9px; background: rgba(0,0,0,.35); color: #efe6d6;
  border: 1px solid rgba(255,236,205,.12); }
.pbrowser .phint { padding: 0 6px; font-size: 12px; color: #b9ab95; }
.pbrowser .phint b { color: #ffb4a8; }
.pbrowser .ptitle { font-weight: bold; color: #efe6d6; margin: 0 4px; }
paned > separator { background: #2a241e; min-width: 5px; }
"""


def engine_url(engine, q):
    e = next((x for x in ENGINES if x[0] == engine), ENGINES[0])
    q = (q or '').strip()
    if q.startswith(('https://', 'http://')):
        return q
    return e[2].format(q=urllib.parse.quote_plus(q)) if q else e[3]


class Browser(Gtk.Box):
    def __init__(self, data_dir, cache_dir, pin_js, on_pick, on_close, on_wide):
        super().__init__(orientation=Gtk.Orientation.VERTICAL)
        self.add_css_class('pbrowser')
        self.on_pick, self.engine = on_pick, 'google'
        prov = Gtk.CssProvider()
        prov.load_from_string(CSS.decode())
        Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), prov, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)

        head = Gtk.Box(spacing=4); head.add_css_class('phead')
        def ib(icon, tip, cb):
            b = Gtk.Button(icon_name=icon, tooltip_text=tip); b.connect('clicked', lambda *_: cb()); head.append(b); return b
        ib('go-previous-symbolic', 'Geri', lambda: self.wv.go_back())
        ib('go-next-symbolic', 'İleri', lambda: self.wv.go_forward())
        ib('view-refresh-symbolic', 'Yenile', lambda: self.wv.reload())
        self.entry = Gtk.Entry(hexpand=True, width_chars=6, placeholder_text='Ara ya da adres yaz…')
        self.entry.connect('activate', lambda e: self.search(e.get_text()))
        head.append(self.entry)
        ib('view-fullscreen-symbolic', 'Genişlet / daralt', on_wide)
        ib('window-close-symbolic', 'Tarayıcıyı kapat', on_close)
        self.append(head)
        row = Gtk.Box(spacing=3); row.add_css_class('phead')
        self.ebtn = {}
        for key, label, *_ in ENGINES:
            b = Gtk.Button(label=label); b.add_css_class('eng')
            b.connect('clicked', lambda _b, k=key: self.search(self.query(), k))
            row.append(b); self.ebtn[key] = b
        hint = Gtk.Label(xalign=1, hexpand=True, use_markup=True, ellipsize=Pango.EllipsizeMode.END,
                         label='Resmin üstüne gel → <b>📌 Panoya as</b>  ·  sağ tık → <b>Panoya as</b>  ·  ya da sürükle-bırak')
        hint.add_css_class('phint')
        row.append(hint)
        sc = Gtk.ScrolledWindow(vscrollbar_policy=Gtk.PolicyType.NEVER, hscrollbar_policy=Gtk.PolicyType.EXTERNAL,
                                propagate_natural_height=True, child=row)
        self.append(sc)

        os.makedirs(data_dir, exist_ok=True)
        sess = WebKit.NetworkSession.new(data_dir, cache_dir)
        sess.get_cookie_manager().set_persistent_storage(os.path.join(data_dir, 'cerezler.sqlite'),
                                                         WebKit.CookiePersistentStorage.SQLITE)
        ucm = WebKit.UserContentManager()
        ucm.register_script_message_handler('panobrowse', None)
        ucm.connect('script-message-received::panobrowse', self._on_msg)
        ucm.add_script(WebKit.UserScript.new(pin_js, WebKit.UserContentInjectedFrames.ALL_FRAMES,
                                             WebKit.UserScriptInjectionTime.END, None, None))
        self.wv = WebKit.WebView(network_session=sess, user_content_manager=ucm, vexpand=True, hexpand=True)
        self.wv.get_settings().set_enable_developer_extras(True)
        self.wv.connect('context-menu', self._on_ctx)
        self.wv.connect('create', self._on_create)
        self.wv.connect('notify::uri', lambda *_: None if self.entry.has_focus() else self.entry.set_text(self.wv.get_uri() or ''))
        self.append(self.wv)
        self.act = Gio.SimpleAction.new('pin-image', GLib.VariantType.new('s'))
        self.act.connect('activate', lambda a, v: self.on_pick([v.get_string()], '', self.wv.get_uri() or ''))

    def user_agent(self):
        return self.wv.get_settings().get_user_agent()

    def query(self):
        t = self.entry.get_text().strip()
        if t.startswith(('http://', 'https://')):
            try:  # arama sayfasındaysak sorguyu geri çıkar
                qs = urllib.parse.parse_qs(urllib.parse.urlparse(t).query)
                return (qs.get('q') or qs.get('text') or [''])[0]
            except ValueError:
                return ''
        return t

    def search(self, q, engine=None):
        if engine:
            self.engine = engine
        for k, b in self.ebtn.items():
            (b.add_css_class if k == self.engine else b.remove_css_class)('on')
        self.wv.load_uri(engine_url(self.engine, q))
        self.entry.set_text(q or '')

    def _on_msg(self, ucm, value):
        import json
        try:
            m = json.loads(value.to_string())
        except ValueError:
            return
        self.on_pick(m.get('urls') or [], m.get('alt', ''), m.get('page', ''))

    def _on_ctx(self, wv, menu, hit):
        if hit.context_is_image() and hit.get_image_uri():
            item = WebKit.ContextMenuItem.new_from_gaction(self.act, '📌 Panoya as', GLib.Variant('s', hit.get_image_uri()))
            menu.insert(item, 0)
            menu.insert(WebKit.ContextMenuItem.new_separator(), 1)
        return False

    def _on_create(self, wv, nav):
        uri = nav.get_request().get_uri()
        if uri:
            wv.load_uri(uri)  # yeni sekme yerine aynı panelde aç
        return None

