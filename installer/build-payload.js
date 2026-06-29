/**
 * U-FLEX POS — Installer payload tayyorlovchi
 * --------------------------------------------
 * Neutralino build natijasi + Node backendni `installer/payload/` ichiga joylaydi.
 * Inno Setup (iscc) shu papkadan .exe o'rnatuvchi yasaydi.
 *
 * Bosqichlar:
 *   1) dist/uflex-pos-printer dan Windows fayllarini -> payload/app
 *   2) extensions/printer-backend ni -> payload/backend (settings.json tozalanadi)
 *   3) node.exe (NODE_EXE env yoki payload/node/node.exe) tekshiriladi
 *
 * Eslatma: node.exe ni alohida (workflow yoki qo'lda) payload/node/ ga qo'yiladi.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BUILD_DIR = path.join(ROOT, 'dist', 'uflex-pos-printer');
const PAYLOAD = path.join(__dirname, 'payload');
const APP_DIR = path.join(PAYLOAD, 'app');
const BACKEND_DIR = path.join(PAYLOAD, 'backend');
const NODE_DIR = path.join(PAYLOAD, 'node');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function rmrf(dir) {
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
}

function copyDir(src, dest) {
  ensureDir(dest);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function dirSizeMB(dir) {
  let size = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    size += e.isDirectory() ? Number(dirSizeMB.raw(p)) : fs.statSync(p).size;
  }
  return (size / (1024 * 1024)).toFixed(1);
}
dirSizeMB.raw = function raw(dir) {
  let size = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    size += e.isDirectory() ? raw(p) : fs.statSync(p).size;
  }
  return size;
};

function main() {
  console.log('=== U-FLEX POS installer payload ===\n');

  if (!fs.existsSync(BUILD_DIR)) {
    console.error(`[XATO] Build topilmadi: ${BUILD_DIR}`);
    console.error('Avval "npm run build" (neu build) ishga tushiring.');
    process.exit(1);
  }

  // Toza boshlash
  rmrf(PAYLOAD);
  ensureDir(APP_DIR);
  ensureDir(BACKEND_DIR);
  ensureDir(NODE_DIR);

  // 1) Windows fayllari -> payload/app
  console.log('1) Neutralino (Windows) fayllari ko\'chirilmoqda...');
  let appCount = 0;
  for (const file of fs.readdirSync(BUILD_DIR)) {
    // Faqat Windowsга tegishli yoki umumiy fayllar
    if (file.includes('mac') || file.includes('linux')) continue;
    const src = path.join(BUILD_DIR, file);
    if (fs.statSync(src).isDirectory()) continue; // extensions h.k. kerak emas
    fs.copyFileSync(src, path.join(APP_DIR, file));
    appCount++;
    console.log(`   + ${file}`);
  }
  if (!fs.existsSync(path.join(APP_DIR, 'uflex-pos-printer-win_x64.exe'))) {
    console.error('[XATO] uflex-pos-printer-win_x64.exe topilmadi! neu build to\'liq bo\'lmagan.');
    process.exit(1);
  }
  console.log(`   [OK] ${appCount} ta fayl\n`);

  // 2) Backend -> payload/backend
  console.log('2) Node backend ko\'chirilmoqda...');
  copyDir(path.join(ROOT, 'extensions', 'printer-backend'), BACKEND_DIR);

  // Toza standart settings.json yozamiz (sessiya ma'lumotlarisiz).
  // settings.json gitignore qilingan — repoda yo'q, shuning uchun uni HAR DOIM
  // yaratamiz (installer uni onlyifdoesntexist bilan o'rnatadi, yangilashda
  // mavjud sessiya saqlanadi). socketUrl backend DEFAULT_SETTINGS bilan bir xil.
  const settingsPath = path.join(BACKEND_DIR, 'settings.json');
  let base = {};
  if (fs.existsSync(settingsPath)) {
    try { base = JSON.parse(fs.readFileSync(settingsPath, 'utf8')); } catch { base = {}; }
  }
  const cleanSettings = {
    printerIp: base.printerIp || '192.168.123.100',
    socketUrl: base.socketUrl || 'https://pos-system-backend-production-f743.up.railway.app',
    language: base.language || 'uz',
    autoPrint: base.autoPrint !== false,
    openDrawer: base.openDrawer !== undefined ? base.openDrawer : true,
    drawerPin: base.drawerPin || 0,
    user: null,
    branch: null,
    token: null,
  };
  fs.writeFileSync(settingsPath, JSON.stringify(cleanSettings, null, 2));
  console.log('   [OK] standart settings.json yozildi (sessiyasiz)');
  console.log('   [OK] backend tayyor\n');

  // 3) node.exe tekshirish / ko'chirish
  console.log('3) Portativ Node.js (node.exe) tekshirilmoqda...');
  const nodeExeDest = path.join(NODE_DIR, 'node.exe');
  const nodeExeSrc = process.env.NODE_EXE;
  if (nodeExeSrc && fs.existsSync(nodeExeSrc)) {
    fs.copyFileSync(nodeExeSrc, nodeExeDest);
    console.log(`   [OK] node.exe ko'chirildi (${nodeExeSrc})`);
  } else if (fs.existsSync(nodeExeDest)) {
    console.log('   [OK] node.exe allaqachon mavjud');
  } else {
    console.warn('   [WARN] node.exe topilmadi!');
    console.warn('   payload/node/node.exe ga Windows node.exe ni qo\'ying');
    console.warn('   yoki NODE_EXE muhit o\'zgaruvchisida yo\'lini bering.');
  }
  console.log('');

  console.log('=== TAYYOR ===');
  console.log(`Payload: ${PAYLOAD}`);
  try { console.log(`Hajmi:   ${dirSizeMB(PAYLOAD)} MB`); } catch {}
  console.log('\nKeyingi qadam: installer/ ichida "iscc uflex-pos.iss" (Windows).');
}

main();
