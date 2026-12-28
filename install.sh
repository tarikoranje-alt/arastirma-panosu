#!/bin/bash
# Araştırma Panosu'nu uygulama menüsüne kurar
set -e
D=$(cd "$(dirname "$0")" && pwd)
ID=dev.tarik.ArastirmaPanosu
chmod +x "$D/arastirma.py"
mkdir -p ~/.local/bin ~/.local/share/applications
ln -sf "$D/arastirma.py" ~/.local/bin/arastirma-panosu
for s in 48 64 128 256; do mkdir -p ~/.local/share/icons/hicolor/${s}x${s}/apps; cp "$D/icons/$s.png" ~/.local/share/icons/hicolor/${s}x${s}/apps/$ID.png; done
mkdir -p ~/.local/share/icons/hicolor/512x512/apps; cp "$D/icons/$ID.png" ~/.local/share/icons/hicolor/512x512/apps/$ID.png
cat > ~/.local/share/applications/$ID.desktop <<X
[Desktop Entry]
Type=Application
Name=Araştırma Panosu
Comment=3D araştırma panosu: ipuçları, notlar, resimler ve kırmızı ipler
Exec=$D/arastirma.py
Icon=$ID
Terminal=false
Categories=Office;Utility;
Keywords=araştırma;pano;dedektif;investigation;board;
StartupWMClass=$ID
X
update-desktop-database ~/.local/share/applications 2>/dev/null || true
# simge önbelleği tutma: eskiyince yeni simgeleri gizliyor
rm -f ~/.local/share/icons/hicolor/icon-theme.cache; touch ~/.local/share/icons/hicolor
echo "Kuruldu: uygulama menüsünde 'Araştırma Panosu'"
