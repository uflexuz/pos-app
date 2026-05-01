/**
 * UFLEX POS Printer - Linux Installer Creator Script
 * Neutralino app va Node.js backend'ni bitta Linux paketga o'raydi (.sh launcher bilan)
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const DIST_DIR = path.join(__dirname, '..', 'dist');
const BUILD_DIR = path.join(DIST_DIR, 'uflex-pos-printer');
const INSTALLER_DIR = path.join(DIST_DIR, 'installer-linux');

console.log('=== UFLEX POS Printer Linux Installer Creator ===\n');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function copyDir(src, dest) {
  ensureDir(dest);
  const entries = fs.readdirSync(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function getNeuBuildCommand() {
  const candidates = process.platform === 'win32'
    ? [
        path.join(__dirname, '..', 'node_modules', '.bin', 'neu.cmd'),
        path.join(process.env.APPDATA || '', 'npm', 'neu.cmd'),
      ]
    : [path.join(__dirname, '..', 'node_modules', '.bin', 'neu')];

  const resolved = candidates.find((candidate) => candidate && fs.existsSync(candidate));
  return resolved ? `"${resolved}" build` : 'neu build';
}

function sanitizeBackendSettings(backendDir) {
  const settingsPath = path.join(backendDir, 'settings.json');

  if (!fs.existsSync(settingsPath)) {
    return;
  }

  try {
    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    const sanitizedSettings = {
      ...settings,
      user: null,
      branch: null,
      token: null,
    };

    fs.writeFileSync(settingsPath, JSON.stringify(sanitizedSettings, null, 2));
    console.log("   [OK] Backend session ma'lumotlari tozalandi\n");
  } catch (error) {
    console.warn(`   [WARN] settings.json tozalab bo'lmadi: ${error.message}\n`);
  }
}

function pickLinuxBinary(appDir) {
  const candidates = [
    'uflex-pos-printer-linux_x64',
    'uflex-pos-printer-linux_arm64',
    'uflex-pos-printer-linux_armhf',
  ];
  return candidates.find((c) => fs.existsSync(path.join(appDir, c)));
}

async function main() {
  try {
    console.log('1. Build tekshirilmoqda...');
    if (!fs.existsSync(BUILD_DIR)) {
      console.log('   Build topilmadi. Neutralino build ishga tushirilmoqda...');
      execSync(getNeuBuildCommand(), { cwd: path.join(__dirname, '..'), stdio: 'inherit' });
    }
    console.log('   [OK] Build tayyor\n');

    console.log('2. Installer papkasi yaratilmoqda...');
    if (fs.existsSync(INSTALLER_DIR)) {
      fs.rmSync(INSTALLER_DIR, { recursive: true });
    }
    ensureDir(INSTALLER_DIR);

    const appDestDir = path.join(INSTALLER_DIR, 'app');
    ensureDir(appDestDir);

    const files = fs.readdirSync(BUILD_DIR);
    for (const file of files) {
      // Faqat Linux fayllarini olamiz, Windows/mac ni o'tkazib yuboramiz
      if (file.includes('win') || file.includes('mac')) continue;
      if (file === 'extensions') continue;

      const srcPath = path.join(BUILD_DIR, file);
      const destPath = path.join(appDestDir, file);

      if (fs.statSync(srcPath).isDirectory()) {
        copyDir(srcPath, destPath);
      } else {
        fs.copyFileSync(srcPath, destPath);
      }
    }

    // Linux binarini topish va executable qilib qo'yish
    const linuxBinary = pickLinuxBinary(appDestDir);
    if (!linuxBinary) {
      throw new Error("Linux binar topilmadi. 'neu build' Linux uchun build qilishi kerak.");
    }
    try {
      fs.chmodSync(path.join(appDestDir, linuxBinary), 0o755);
    } catch {}
    console.log(`   [OK] Neutralino fayllar ko'chirildi (binary: ${linuxBinary})\n`);

    console.log("3. Node.js backend ko'chirilmoqda...");
    const backendSrc = path.join(__dirname, '..', 'extensions', 'printer-backend');
    const backendDest = path.join(INSTALLER_DIR, 'backend');
    copyDir(backendSrc, backendDest);
    sanitizeBackendSettings(backendDest);
    console.log("   [OK] Backend ko'chirildi\n");

    console.log('4. Launcher yaratilmoqda...');
    const launcherSh = `#!/usr/bin/env bash
set -u

# Skript joylashgan papkaga o'tish (symlink ga ham mos)
SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "\${BASH_SOURCE[0]}")")" && pwd)"
cd "$SCRIPT_DIR"

echo "============================================"
echo "  UFLEX POS - Printer App"
echo "============================================"
echo

# Node.js mavjudligini tekshirish
if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js topilmadi!"
  echo
  echo "Node.js o'rnatish uchun:"
  echo "  Debian/Ubuntu: sudo apt install nodejs npm"
  echo "  Fedora:        sudo dnf install nodejs"
  echo "  Arch:          sudo pacman -S nodejs npm"
  echo "  Yoki:          https://nodejs.org dan yuklab oling"
  exit 1
fi

echo "[INFO] Node.js versiya: $(node --version)"
echo

# Backend fayllarini tekshirish
if [ ! -f "backend/main.js" ]; then
  echo "[ERROR] Backend fayllari topilmadi!"
  exit 1
fi

# Eski backend instansiyalarini to'xtatish (45123 portni bo'shatish)
if command -v fuser >/dev/null 2>&1; then
  fuser -k 45123/tcp >/dev/null 2>&1 || true
elif command -v lsof >/dev/null 2>&1; then
  PIDS=$(lsof -ti tcp:45123 2>/dev/null || true)
  if [ -n "$PIDS" ]; then kill -9 $PIDS 2>/dev/null || true; fi
fi

# Backend ishga tushirish
echo "[INFO] Backend ishga tushirilmoqda..."
( cd backend && nohup node main.js >"$SCRIPT_DIR/backend.log" 2>&1 & echo $! >"$SCRIPT_DIR/backend.pid" )

# Backend tayyor bo'lguncha kutish
echo "[INFO] Backend kutilmoqda..."
for i in $(seq 1 15); do
  if grep -q "running on" "$SCRIPT_DIR/backend.log" 2>/dev/null; then
    echo "[OK] Backend muvaffaqiyatli ishga tushdi!"
    break
  fi
  sleep 1
done

# Neutralino binarini topish
APP_BIN=""
for cand in app/uflex-pos-printer-linux_x64 app/uflex-pos-printer-linux_arm64 app/uflex-pos-printer-linux_armhf; do
  if [ -x "$cand" ] || [ -f "$cand" ]; then
    chmod +x "$cand" 2>/dev/null || true
    APP_BIN="$cand"
    break
  fi
done

if [ -z "$APP_BIN" ]; then
  echo "[ERROR] Ilova binari topilmadi!"
  cat backend.log 2>/dev/null || true
  exit 1
fi

echo "[INFO] Ilova ishga tushirilmoqda: $APP_BIN"
"./$APP_BIN" "$@"

# Ilova yopilganda backend ham to'xtaydi
if [ -f "$SCRIPT_DIR/backend.pid" ]; then
  kill "$(cat "$SCRIPT_DIR/backend.pid")" 2>/dev/null || true
  rm -f "$SCRIPT_DIR/backend.pid"
fi
`;

    const launcherPath = path.join(INSTALLER_DIR, 'uflex-pos-printer.sh');
    fs.writeFileSync(launcherPath, launcherSh, { mode: 0o755 });
    try { fs.chmodSync(launcherPath, 0o755); } catch {}

    const debugSh = `#!/usr/bin/env bash
# Debug versiya - backend logini terminalda ko'rsatadi
set -u
SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "\${BASH_SOURCE[0]}")")" && pwd)"
cd "$SCRIPT_DIR"

echo "============================================"
echo "  UFLEX POS - Printer App (DEBUG)"
echo "============================================"
echo

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js topilmadi!"
  exit 1
fi

echo "Node.js versiya: $(node --version)"
echo
echo "Backend ishga tushmoqda (log shu yerda ko'rinadi)..."
echo "============================================"
echo
cd backend
exec node main.js
`;
    const debugPath = path.join(INSTALLER_DIR, 'debug-backend.sh');
    fs.writeFileSync(debugPath, debugSh, { mode: 0o755 });
    try { fs.chmodSync(debugPath, 0o755); } catch {}

    // .desktop fayl namunasi
    const desktopFile = `[Desktop Entry]
Type=Application
Name=UFLEX POS Printer
Comment=UFLEX POS - Printer boshqaruvi
Exec=/bin/bash -c "$(dirname %k)/uflex-pos-printer.sh"
Icon=__INSTALL_DIR__/app/resources/icons/logo.png
Terminal=false
Categories=Office;Utility;
StartupNotify=true
`;
    fs.writeFileSync(path.join(INSTALLER_DIR, 'uflex-pos-printer.desktop'), desktopFile);

    // install.sh — foydalanuvchi tizimiga o'rnatish skripti
    const installSh = `#!/usr/bin/env bash
# UFLEX POS Printer - tizimga o'rnatish (foydalanuvchi uchun)
set -e

SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "\${BASH_SOURCE[0]}")")" && pwd)"
INSTALL_DIR="\${INSTALL_DIR:-$HOME/.local/share/uflex-pos-printer}"
BIN_DIR="$HOME/.local/bin"
APPS_DIR="$HOME/.local/share/applications"

echo "[INFO] O'rnatish papkasi: $INSTALL_DIR"

mkdir -p "$INSTALL_DIR" "$BIN_DIR" "$APPS_DIR"

# Fayllarni ko'chirish
cp -r "$SCRIPT_DIR/app" "$INSTALL_DIR/"
cp -r "$SCRIPT_DIR/backend" "$INSTALL_DIR/"
cp "$SCRIPT_DIR/uflex-pos-printer.sh" "$INSTALL_DIR/"
cp "$SCRIPT_DIR/debug-backend.sh" "$INSTALL_DIR/" 2>/dev/null || true
chmod +x "$INSTALL_DIR/uflex-pos-printer.sh" "$INSTALL_DIR/debug-backend.sh" 2>/dev/null || true
find "$INSTALL_DIR/app" -maxdepth 1 -name 'uflex-pos-printer-linux_*' -exec chmod +x {} \\;

# CLI symlink
ln -sf "$INSTALL_DIR/uflex-pos-printer.sh" "$BIN_DIR/uflex-pos-printer"

# .desktop yozuv
ICON_PATH="$INSTALL_DIR/app/resources/icons/logo.png"
cat > "$APPS_DIR/uflex-pos-printer.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=UFLEX POS Printer
Comment=UFLEX POS - Printer boshqaruvi
Exec=$INSTALL_DIR/uflex-pos-printer.sh
Icon=$ICON_PATH
Terminal=false
Categories=Office;Utility;
StartupNotify=true
EOF

# Update desktop database (ixtiyoriy)
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true
fi

echo "[OK] O'rnatildi!"
echo "  - CLI:      $BIN_DIR/uflex-pos-printer"
echo "  - Menu:     $APPS_DIR/uflex-pos-printer.desktop"
echo "  - Fayllar:  $INSTALL_DIR"
echo
echo "Avto-start uchun: ./autostart-install.sh"
`;
    const installPath = path.join(INSTALLER_DIR, 'install.sh');
    fs.writeFileSync(installPath, installSh, { mode: 0o755 });
    try { fs.chmodSync(installPath, 0o755); } catch {}

    // uninstall.sh
    const uninstallSh = `#!/usr/bin/env bash
set -u
INSTALL_DIR="\${INSTALL_DIR:-$HOME/.local/share/uflex-pos-printer}"
BIN_DIR="$HOME/.local/bin"
APPS_DIR="$HOME/.local/share/applications"
AUTOSTART_DIR="$HOME/.config/autostart"

rm -f "$BIN_DIR/uflex-pos-printer"
rm -f "$APPS_DIR/uflex-pos-printer.desktop"
rm -f "$AUTOSTART_DIR/uflex-pos-printer.desktop"
rm -rf "$INSTALL_DIR"

echo "[OK] O'chirildi"
`;
    const uninstallPath = path.join(INSTALLER_DIR, 'uninstall.sh');
    fs.writeFileSync(uninstallPath, uninstallSh, { mode: 0o755 });
    try { fs.chmodSync(uninstallPath, 0o755); } catch {}

    // autostart-install.sh
    const autostartInstallSh = `#!/usr/bin/env bash
# Tizimga kirilganda UFLEX POS Printer avtomatik ishga tushadi (XDG autostart)
set -e
INSTALL_DIR="\${INSTALL_DIR:-$HOME/.local/share/uflex-pos-printer}"
AUTOSTART_DIR="$HOME/.config/autostart"
mkdir -p "$AUTOSTART_DIR"

if [ ! -x "$INSTALL_DIR/uflex-pos-printer.sh" ]; then
  echo "[ERROR] Avval ./install.sh ni ishga tushiring"
  exit 1
fi

cat > "$AUTOSTART_DIR/uflex-pos-printer.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=UFLEX POS Printer
Comment=UFLEX POS - Printer boshqaruvi (autostart)
Exec=$INSTALL_DIR/uflex-pos-printer.sh
Icon=$INSTALL_DIR/app/resources/icons/logo.png
Terminal=false
X-GNOME-Autostart-enabled=true
StartupNotify=false
EOF

echo "[OK] Avto-start o'rnatildi: $AUTOSTART_DIR/uflex-pos-printer.desktop"
`;
    const autostartInstallPath = path.join(INSTALLER_DIR, 'autostart-install.sh');
    fs.writeFileSync(autostartInstallPath, autostartInstallSh, { mode: 0o755 });
    try { fs.chmodSync(autostartInstallPath, 0o755); } catch {}

    const autostartRemoveSh = `#!/usr/bin/env bash
AUTOSTART_DIR="$HOME/.config/autostart"
rm -f "$AUTOSTART_DIR/uflex-pos-printer.desktop"
echo "[OK] Avto-start o'chirildi"
`;
    const autostartRemovePath = path.join(INSTALLER_DIR, 'autostart-remove.sh');
    fs.writeFileSync(autostartRemovePath, autostartRemoveSh, { mode: 0o755 });
    try { fs.chmodSync(autostartRemovePath, 0o755); } catch {}

    console.log('   [OK] Launcher va o\'rnatish skriptlari yaratildi\n');

    const infoFile = `UFLEX POS - Printer boshqaruvi (Linux)
==========================================

O'rnatish:
1. Bu papkani istalgan joyga ko'chiring
2. Terminal oching va shu papkaga o'ting
3. Bevosita ishga tushirish uchun:
     ./uflex-pos-printer.sh
   Yoki tizimga to'liq o'rnatish uchun:
     ./install.sh

Talablar:
  - Node.js 18+ o'rnatilgan bo'lishi kerak
    Debian/Ubuntu: sudo apt install nodejs npm
    Fedora:        sudo dnf install nodejs
    Arch:          sudo pacman -S nodejs npm
  - X11 yoki Wayland workstation (GUI uchun)

Avto-start (tizim yoqilganda avtomatik ishga tushish):
  ./autostart-install.sh   - yoqish
  ./autostart-remove.sh    - o'chirish

O'chirish:
  ./uninstall.sh

Muammo bo'lsa:
  ./debug-backend.sh   - backend loglarini terminalda ko'rsatadi
  cat backend.log      - oxirgi backend chiqishi
`;

    fs.writeFileSync(path.join(INSTALLER_DIR, 'README.txt'), infoFile, 'utf8');
    console.log('   [OK] README yaratildi\n');

    function getDirSize(dir) {
      let size = 0;
      const files = fs.readdirSync(dir, { withFileTypes: true });
      for (const file of files) {
        const filePath = path.join(dir, file.name);
        if (file.isDirectory()) {
          size += getDirSize(filePath);
        } else {
          size += fs.statSync(filePath).size;
        }
      }
      return size;
    }

    const totalSize = getDirSize(INSTALLER_DIR);
    const sizeMB = (totalSize / (1024 * 1024)).toFixed(2);

    console.log('=== TAYYOR ===');
    console.log(`Installer joylashuv: ${INSTALLER_DIR}`);
    console.log(`Hajmi: ${sizeMB} MB`);
    console.log('\nFoydalanuvchiga bu papkani tar.gz qilib yuboring:');
    console.log(`  tar -czf uflex-pos-printer-linux.tar.gz -C "${DIST_DIR}" installer-linux`);
  } catch (error) {
    console.error('Xato:', error.message);
    process.exit(1);
  }
}

main();
