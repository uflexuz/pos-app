/**
 * UFLEX POS Printer - Installer Creator Script
 * Bu script Neutralino app va Node.js backend'ni bitta installerga o'raydi
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const DIST_DIR = path.join(__dirname, '..', 'dist');
const BUILD_DIR = path.join(DIST_DIR, 'uflex-pos-printer');
const INSTALLER_DIR = path.join(DIST_DIR, 'installer');

console.log('=== UFLEX POS Printer Installer Creator ===\n');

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

async function main() {
  try {
    console.log('1. Build tekshirilmoqda...');
    if (!fs.existsSync(BUILD_DIR)) {
      console.log('   Build topilmadi. Neutralino build ishga tushirilmoqda...');
      execSync(getNeuBuildCommand(), { cwd: path.join(__dirname, '..'), stdio: 'inherit' });
    }
    console.log('   [OK] Build tayyor\n');

    console.log('2. Installer papkasi yaratilmoqda...');
    ensureDir(INSTALLER_DIR);

    const files = fs.readdirSync(BUILD_DIR);
    for (const file of files) {
      if (file.includes('linux') || file.includes('mac')) continue;
      if (file === 'extensions') continue;

      const srcPath = path.join(BUILD_DIR, file);
      const destPath = path.join(INSTALLER_DIR, 'app', file);

      if (fs.statSync(srcPath).isDirectory()) {
        copyDir(srcPath, destPath);
      } else {
        ensureDir(path.join(INSTALLER_DIR, 'app'));
        fs.copyFileSync(srcPath, destPath);
      }
    }
    console.log("   [OK] Neutralino fayllar ko'chirildi\n");

    console.log("3. Node.js backend ko'chirilmoqda...");
    const backendSrc = path.join(__dirname, '..', 'extensions', 'printer-backend');
    const backendDest = path.join(INSTALLER_DIR, 'backend');
    copyDir(backendSrc, backendDest);
    sanitizeBackendSettings(backendDest);
    console.log("   [OK] Backend ko'chirildi\n");

    console.log('4. Launcher yaratilmoqda...');
    const launcherBat = `@echo off
setlocal enabledelayedexpansion

REM Change to script directory
cd /d "%~dp0"

echo ============================================
echo   UFLEX POS - Printer App
echo ============================================
echo.

REM Check if Node.js is installed
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js topilmadi!
    echo.
    echo Node.js o'rnatish uchun:
    echo 1. https://nodejs.org dan yuklab oling
    echo 2. O'rnatib, kompyuterni qayta yurgizing
    echo.
    pause
    exit /b 1
)

REM Show Node.js version
echo [INFO] Node.js versiya:
node --version
echo.

REM Check if backend folder exists
if not exist "backend\\main.js" (
    echo [ERROR] Backend fayllari topilmadi!
    echo Iltimos, to'liq papkani qayta yuklang.
    pause
    exit /b 1
)

REM Start backend with logging
echo [INFO] Backend ishga tushirilmoqda...
cd backend
start /B "" cmd /c "node main.js > ..\\backend.log 2>&1"
cd ..

REM Wait for backend to start
echo [INFO] Backend kutilmoqda (3 soniya)...
timeout /t 3 /nobreak > nul

REM Check if backend is running by checking the log
if exist "backend.log" (
    findstr /C:"running on" backend.log >nul 2>&1
    if !errorlevel! equ 0 (
        echo [OK] Backend muvaffaqiyatli ishga tushdi!
    ) else (
        echo [WARNING] Backend hali kutilmoqda...
        timeout /t 2 /nobreak > nul
    )
)

REM Check if Neutralino app exists
if not exist "app\\uflex-pos-printer-win_x64.exe" (
    echo [ERROR] Ilova topilmadi!
    echo.
    type backend.log 2>nul
    pause
    exit /b 1
)

REM Start Neutralino app
echo [INFO] Ilova ishga tushirilmoqda...
echo.
start "" "app\\uflex-pos-printer-win_x64.exe"

echo [OK] Ilova ishga tushdi!
echo.
echo Muammo bo'lsa backend.log faylini tekshiring.
echo.

REM Keep window open briefly to show status
timeout /t 3 /nobreak > nul
exit /b 0
`;

    fs.writeFileSync(path.join(INSTALLER_DIR, 'UFLEX POS Printer.bat'), launcherBat);

    const debugBat = `@echo off
REM Debug versiya - xatolarni ko'rish uchun

cd /d "%~dp0"

echo ============================================
echo   UFLEX POS - Printer App (DEBUG)
echo ============================================
echo.

REM Check Node.js
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Node.js topilmadi!
    pause
    exit /b 1
)

echo Node.js versiya:
node --version
echo.

REM Start backend in foreground for debugging
echo Backend ishga tushmoqda (log bu oynada ko'rinadi)...
echo ============================================
echo.

cd backend
node main.js
`;
    fs.writeFileSync(path.join(INSTALLER_DIR, 'Debug Backend.bat'), debugBat);
    console.log('   [OK] Launcher yaratildi\n');

    const infoFile = `
UFLEX POS - Printer boshqaruvi
================================

O'rnatish:
1. Bu papkani istalgan joyga ko'chiring
2. "UFLEX POS Printer.bat" ni ishga tushiring

Talablar:
- Node.js o'rnatilgan bo'lishi kerak (nodejs.org dan yuklab oling)
- Windows 10 yoki undan yuqori

Agar Node.js o'rnatilmagan bo'lsa:
1. https://nodejs.org ga kiring
2. "LTS" versiyasini yuklab oling
3. O'rnating va kompyuterni qayta yurgizing

Muammolar bo'lsa:
Support: UFLEX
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
    console.log('\nFoydalanuvchiga bu papkani ZIP qilib yuboring.');
    console.log('Yoki NSIS bilan .exe installer yarating.');
  } catch (error) {
    console.error('Xato:', error.message);
    process.exit(1);
  }
}

main();

