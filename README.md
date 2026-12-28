# Araştırma Panosu

Üç boyutlu dedektif panosu: mantar tahtaya not ve fotoğraf iğnele, aralarına kırmızı ip çek. Linux masaüstü için GTK 4 ve WebKit ile yazıldı.

- Notlar, altına yazı yazılabilen fotoğraflar ve iğneler arasında sarkan ipler
- Gerçek zamanlı ışık ve gölge, WebGL 2 ile yazılmış kendi çizim motoru
- Yan tarayıcıdan ya da Vikipedi'den bulunan resmi doğrudan panoya asma
- Birden fazla araştırma, geri alma ve otomatik kayıt

## Kurulum

Gerekenler: Python 3, PyGObject, GTK 4, WebKitGTK 6.0.

```
./install.sh
```

Araştırmalar yalnızca bilgisayarında, `~/.local/share/arastirma-panosu` klasöründe durur.

## Dosyalar

- `arastirma.py`: pencere, kayıt ve resim arama
- `tarayici.py`, `web/tarayici-pin.js`: yan tarayıcı
- `web/engine.js`: çizim motoru
- `web/app.js`: pano, kartlar, ipler ve araçlar

Yazı tipleri (Z003 ve Nimbus Mono PS) URW++ tarafından yapıldı, AGPL ve yazı tipi istisnasıyla dağıtılır.
