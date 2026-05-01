/**
 * Create Portable Package Script (Linux)
 * Node.js portable bilan to'liq portativ Linux paketi yaratadi.
 * Boshqa Linux mashinaga ko'chirib, hech narsa o'rnatmasdan ishlaydi
 * (Chrome/Chromium yoki sistema Webkit kerak — Neutralino default rejimiga qarab).
 */

const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

// Node.js portable version (LTS)
const NODE_VERSION = '20.11.1';
// Linux arxitekturasini aniqlash
function detectLinuxArch() {
  const a = os.arch();
  if (a === 'x64') return 'linux-x64';
  if (a === 'arm64') return 'linux-arm64';
  if (a === 'arm') return 'linux-armv7l';
  return 'linux-x64';
}
const NODE_ARCH = process.env.NODE_ARCH || detectLinuxArch();
const NODE_TARBALL = `node-v${NODE_VERSION}-${NODE_ARCH}.tar.xz`;
const NODE_URL = `https://nodejs.org/dist/v${NODE_VERSION}/${NODE_TARBALL}`;

const ROOT_DIR = path.join(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORTABLE_DIR = path.join(DIST_DIR, 'uflex-pos-printer-portable-linux');
const NODE_DIR = path.join(PORTABLE_DIR, 'node');
const TEMP_DIR = path.join(DIST_DIR, 'temp-linux');

async function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    console.log(`Yuklanmoqda: ${url}`);
    const file = fs.createWriteStream(dest);

    const request = (reqUrl) => {
      https.get(reqUrl, (response) => {
        if (response.statusCode === 302 || response.statusCode === 301) {
          request(response.headers.location);
          return;
        }

        const total = parseInt(response.headers['content-length'], 10);
        let downloaded = 0;

        response.on('data', (chunk) => {
          downloaded += chunk.length;
          if (total) {
            const percent = ((downloaded / total) * 100).toFixed(1);
            process.stdout.write(`\rYuklanmoqda: ${percent}%`);
          }
        });

        response.pipe(file);
        file.on('finish', () => {
          file.close();
          console.log('\nYuklash tugadi!');
          resolve();
        });
      }).on('error', reject);
    };

    request(url);
  });
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function copyDirSync(src, dest, skipDirs = []) {
  ensureDir(dest);
  const entries = fs.readdirSync(src, { withFileTypes: true });

  for (const entry of entries) {
    if (skipDirs.includes(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath, skipDirs);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

async function main() {
  console.log('==========================================');
  console.log('  UFLEX POS Printer - Portativ Paket (Linux)');
  console.log(`  Node.js: v${NODE_VERSION} (${NODE_ARCH})`);
  console.log('==========================================\n');

  console.log('[1/4] Papkalar tayyorlanmoqda...');
  if (fs.existsSync(PORTABLE_DIR)) {
    fs.rmSync(PORTABLE_DIR, { recursive: true });
  }
  ensureDir(PORTABLE_DIR);
  ensureDir(TEMP_DIR);

  const nodeTarPath = path.join(TEMP_DIR, NODE_TARBALL);

  if (!fs.existsSync(nodeTarPath)) {
    console.log('\n[2/4] Node.js yuklanmoqda...');
    await downloadFile(NODE_URL, nodeTarPath);
  } else {
    console.log('\n[2/4] Node.js keshdan olinmoqda...');
  }

  // Node.js arxivdan chiqarish (tar mavjudligi shart)
  console.log('\n[2/4] Node.js arxivdan chiqarilmoqda...');
  try {
    // tar (xz qo'llab-quvvatlash bilan) Linux'da default. Windows'da shu skript ishlatilmasligi kerak.
    execSync(`tar -xJf "${nodeTarPath}" -C "${TEMP_DIR}"`, { stdio: 'inherit' });
    const nodeExtracted = path.join(TEMP_DIR, `node-v${NODE_VERSION}-${NODE_ARCH}`);
    if (fs.existsSync(NODE_DIR)) fs.rmSync(NODE_DIR, { recursive: true });
    copyDirSync(nodeExtracted, NODE_DIR);
    // node binarini executable qilish
    try { fs.chmodSync(path.join(NODE_DIR, 'bin', 'node'), 0o755); } catch {}
    console.log('Node.js + npm tayyor!');
  } catch (err) {
    console.error('Node.js chiqarishda xato:', err.message);
    console.error("Sizda 'tar' (xz qo'llab-quvvatlovchi) borligini tekshiring.");
    process.exit(1);
  }

  // Ilova fayllari
  console.log('\n[3/4] Ilova fayllari ko\'chirilmoqda...');

  const installerDir = path.join(DIST_DIR, 'installer-linux');
  if (!fs.existsSync(path.join(installerDir, 'app'))) {
    console.log('   Linux installer topilmadi. create-installer-linux.js ishga tushirilmoqda...');
    execSync('node scripts/create-installer-linux.js', { cwd: ROOT_DIR, stdio: 'inherit' });
  }

  copyDirSync(path.join(installerDir, 'app'), path.join(PORTABLE_DIR, 'app'));
  copyDirSync(path.join(installerDir, 'backend'), path.join(PORTABLE_DIR, 'backend'));

  // Linux app binariga executable bayrog'ini berish
  const appDir = path.join(PORTABLE_DIR, 'app');
  for (const f of fs.readdirSync(appDir)) {
    if (/^uflex-pos-printer-linux_/.test(f)) {
      try { fs.chmodSync(path.join(appDir, f), 0o755); } catch {}
    }
  }
  console.log('Fayllar ko\'chirildi!');

  // Launcher skriptlari
  console.log('\n[4/4] Ishga tushirish skriptlari yaratilmoqda...');

  const launcherSh = `#!/usr/bin/env bash
set -u
SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "\${BASH_SOURCE[0]}")")" && pwd)"
cd "$SCRIPT_DIR"

NODE_BIN="$SCRIPT_DIR/node/bin/node"
if [ ! -x "$NODE_BIN" ]; then
  echo "[ERROR] Bundlangan Node.js topilmadi!"
  echo "[INFO] Arxivni to'liq chiqarganingizga ishonch hosil qiling."
  exit 1
fi

if [ ! -f "backend/main.js" ]; then
  echo "[ERROR] Backend fayllari topilmadi!"
  exit 1
fi

# Eski instansiyalarni to'xtatish
if command -v fuser >/dev/null 2>&1; then
  fuser -k 45123/tcp >/dev/null 2>&1 || true
elif command -v lsof >/dev/null 2>&1; then
  PIDS=$(lsof -ti tcp:45123 2>/dev/null || true)
  if [ -n "$PIDS" ]; then kill -9 $PIDS 2>/dev/null || true; fi
fi
if [ -f "$SCRIPT_DIR/backend.pid" ]; then
  kill "$(cat "$SCRIPT_DIR/backend.pid")" 2>/dev/null || true
  rm -f "$SCRIPT_DIR/backend.pid"
fi

# Backend ishga tushirish
echo "[INFO] Backend ishga tushirilmoqda..."
( cd backend && nohup "$NODE_BIN" main.js >"$SCRIPT_DIR/backend.log" 2>&1 & echo $! >"$SCRIPT_DIR/backend.pid" )

echo "[INFO] Backend kutilmoqda..."
for i in $(seq 1 15); do
  if grep -q "running on" "$SCRIPT_DIR/backend.log" 2>/dev/null; then
    echo "[OK] Backend ishga tushdi!"
    break
  fi
  sleep 1
done

APP_BIN=""
for cand in app/uflex-pos-printer-linux_x64 app/uflex-pos-printer-linux_arm64 app/uflex-pos-printer-linux_armhf; do
  if [ -f "$cand" ]; then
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

echo "[INFO] Ilova ishga tushmoqda: $APP_BIN"
"./$APP_BIN" "$@"

# Yopilgach backend ham to'xtaydi
if [ -f "$SCRIPT_DIR/backend.pid" ]; then
  kill "$(cat "$SCRIPT_DIR/backend.pid")" 2>/dev/null || true
  rm -f "$SCRIPT_DIR/backend.pid"
fi
`;
  const launcherPath = path.join(PORTABLE_DIR, 'uflex-pos-printer.sh');
  fs.writeFileSync(launcherPath, launcherSh, { mode: 0o755 });
  try { fs.chmodSync(launcherPath, 0o755); } catch {}

  const debugSh = `#!/usr/bin/env bash
set -u
SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "\${BASH_SOURCE[0]}")")" && pwd)"
cd "$SCRIPT_DIR"

echo "============================================"
echo "  UFLEX POS PRINTER - DEBUG MODE"
echo "============================================"
echo

NODE_BIN="$SCRIPT_DIR/node/bin/node"
echo "Node.js: $NODE_BIN"
"$NODE_BIN" --version
echo

echo "Backend ishga tushirilmoqda..."
cd backend
exec "$NODE_BIN" main.js
`;
  const debugPath = path.join(PORTABLE_DIR, 'debug.sh');
  fs.writeFileSync(debugPath, debugSh, { mode: 0o755 });
  try { fs.chmodSync(debugPath, 0o755); } catch {}

  const stopSh = `#!/usr/bin/env bash
SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "\${BASH_SOURCE[0]}")")" && pwd)"
echo "UFLEX POS Printer to'xtatilmoqda..."

if [ -f "$SCRIPT_DIR/backend.pid" ]; then
  kill "$(cat "$SCRIPT_DIR/backend.pid")" 2>/dev/null || true
  rm -f "$SCRIPT_DIR/backend.pid"
fi

# 45123 portni bo'shatish
if command -v fuser >/dev/null 2>&1; then
  fuser -k 45123/tcp >/dev/null 2>&1 || true
fi

# Ilova binarini to'xtatish (faqat shu papkadagilarini)
pkill -f "$SCRIPT_DIR/app/uflex-pos-printer-linux_" 2>/dev/null || true

echo "Tayyor!"
`;
  const stopPath = path.join(PORTABLE_DIR, 'stop.sh');
  fs.writeFileSync(stopPath, stopSh, { mode: 0o755 });
  try { fs.chmodSync(stopPath, 0o755); } catch {}

  // Avto-start o'rnatish
  const autostartInstallSh = `#!/usr/bin/env bash
# XDG autostart yozuvini yaratadi
set -e
SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "\${BASH_SOURCE[0]}")")" && pwd)"
AUTOSTART_DIR="$HOME/.config/autostart"
mkdir -p "$AUTOSTART_DIR"

cat > "$AUTOSTART_DIR/uflex-pos-printer.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=UFLEX POS Printer
Comment=UFLEX POS - Printer boshqaruvi (autostart)
Exec=$SCRIPT_DIR/uflex-pos-printer.sh
Icon=$SCRIPT_DIR/app/resources/icons/logo.png
Terminal=false
X-GNOME-Autostart-enabled=true
StartupNotify=false
EOF

echo "[OK] Avto-start o'rnatildi: $AUTOSTART_DIR/uflex-pos-printer.desktop"
`;
  const autostartInstallPath = path.join(PORTABLE_DIR, 'autostart-install.sh');
  fs.writeFileSync(autostartInstallPath, autostartInstallSh, { mode: 0o755 });
  try { fs.chmodSync(autostartInstallPath, 0o755); } catch {}

  const autostartRemoveSh = `#!/usr/bin/env bash
AUTOSTART_DIR="$HOME/.config/autostart"
rm -f "$AUTOSTART_DIR/uflex-pos-printer.desktop"
echo "[OK] Avto-start o'chirildi"
`;
  const autostartRemovePath = path.join(PORTABLE_DIR, 'autostart-remove.sh');
  fs.writeFileSync(autostartRemovePath, autostartRemoveSh, { mode: 0o755 });
  try { fs.chmodSync(autostartRemovePath, 0o755); } catch {}

  // README
  const readme = `UFLEX POS PRINTER - PORTABLE (Linux)
=====================================

Bu versiya hech narsa o'rnatmasdan ishlaydi — Node.js portable shaklda paket ichida.
Tizimingizda WebKitGTK (libwebkit2gtk) yoki Chrome/Chromium bo'lsa kifoya.

Talab qilinadigan paketlar (agar Neutralino ishlamasa):
  Debian/Ubuntu: sudo apt install libwebkit2gtk-4.0-37 libgtk-3-0
  Fedora:        sudo dnf install webkit2gtk3 gtk3
  Arch:          sudo pacman -S webkit2gtk gtk3

ISHLATISH:
----------
1. Arxivni to'liq chiqaring (tar -xzf ... yoki GUI orqali)
2. Terminalda papkaga o'ting:
     cd uflex-pos-printer-portable-linux
3. Ishga tushiring:
     ./uflex-pos-printer.sh

AVTO-START:
-----------
  ./autostart-install.sh   - tizim yoqilganda ishga tushirish
  ./autostart-remove.sh    - avto-start o'chirish

FAYLLAR:
--------
  uflex-pos-printer.sh     - Asosiy ishga tushiruvchi
  debug.sh                 - Backend logini terminalda ko'rsatadi
  stop.sh                  - Ilovani to'xtatish
  autostart-install.sh     - Avto-start yoqish
  autostart-remove.sh      - Avto-start o'chirish

SOZLAMALAR:
-----------
  backend/settings.json    - Printer IP va socket URL

MUAMMO BO'LSA:
--------------
  ./debug.sh   - terminal log
  cat backend.log   - oxirgi backend chiqishi

Versiya: 1.0.0 (Portable Linux)
Node.js: v${NODE_VERSION} (${NODE_ARCH})
`;
  fs.writeFileSync(path.join(PORTABLE_DIR, 'README.txt'), readme);

  // Vaqtinchalik fayllarni tozalash
  console.log('\nVaqtinchalik fayllar tozalanmoqda...');
  const nodeExtracted = path.join(TEMP_DIR, `node-v${NODE_VERSION}-${NODE_ARCH}`);
  if (fs.existsSync(nodeExtracted)) {
    fs.rmSync(nodeExtracted, { recursive: true });
  }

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

  const totalSize = getDirSize(PORTABLE_DIR);
  const sizeMB = (totalSize / (1024 * 1024)).toFixed(2);

  console.log('\n==========================================');
  console.log('  PORTATIV PAKET TAYYOR! (Linux)');
  console.log('==========================================');
  console.log(`\nJoylashuv: ${PORTABLE_DIR}`);
  console.log(`Hajmi: ${sizeMB} MB`);
  console.log('\nTar.gz arxiv yaratish:');
  console.log(`  tar -czf uflex-pos-printer-portable-linux.tar.gz -C "${DIST_DIR}" uflex-pos-printer-portable-linux`);
}

main().catch((err) => {
  console.error('Xato:', err);
  process.exit(1);
});
