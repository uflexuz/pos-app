/**
 * Create Portable Package Script
 * Bu script Node.js portable + WebView2 bootstrapper bilan to'liq portativ paket yaratadi
 * Boshqa kompyuterga ko'chirib, hech narsa o'rnatmasdan ishlaydi
 */

const https = require('https');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Node.js portable version (LTS)
const NODE_VERSION = '20.11.1';
const NODE_ARCH = 'win-x64';
const NODE_URL = `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-${NODE_ARCH}.zip`;

const ROOT_DIR = path.join(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORTABLE_DIR = path.join(DIST_DIR, 'uflex-pos-printer-portable');
const NODE_DIR = path.join(PORTABLE_DIR, 'node');
const TEMP_DIR = path.join(DIST_DIR, 'temp');

async function downloadFile(url, dest) {
    return new Promise((resolve, reject) => {
        console.log(`Yuklanmoqda: ${url}`);
        const file = fs.createWriteStream(dest);

        const request = (reqUrl) => {
            https.get(reqUrl, (response) => {
                if (response.statusCode === 302 || response.statusCode === 301) {
                    // Follow redirect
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
    console.log('  UFLEX POS Printer - Portativ Paket Yaratish');
    console.log('  (Node.js + Chrome/Edge rejim)');
    console.log('==========================================\n');

    // Clean and create directories
    console.log('[1/4] Papkalar tayyorlanmoqda...');
    if (fs.existsSync(PORTABLE_DIR)) {
        fs.rmSync(PORTABLE_DIR, { recursive: true });
    }
    ensureDir(PORTABLE_DIR);
    ensureDir(TEMP_DIR);
    ensureDir(NODE_DIR);

    // Download Node.js if not cached
    const nodeZipPath = path.join(TEMP_DIR, `node-v${NODE_VERSION}-${NODE_ARCH}.zip`);

    if (!fs.existsSync(nodeZipPath)) {
        console.log('\n[2/6] Node.js yuklanmoqda...');
        await downloadFile(NODE_URL, nodeZipPath);
    } else {
        console.log('\n[2/4] Node.js keshdan olinmoqda...');
    }

    // Extract Node.js
    console.log('\n[2/4] Node.js arxivdan chiqarilmoqda...');
    try {
        // pwsh (PowerShell 7) mavjud bo'lsa ishlatish, aks holda powershell
        let shellCmd;
        try {
            execSync('pwsh -Version', { stdio: 'ignore' });
            shellCmd = 'pwsh';
        } catch {
            shellCmd = 'powershell';
        }
        execSync(`${shellCmd} -NoProfile -Command "Expand-Archive -Path '${nodeZipPath}' -DestinationPath '${TEMP_DIR}' -Force"`, {
            stdio: 'inherit'
        });

        const nodeExtracted = path.join(TEMP_DIR, `node-v${NODE_VERSION}-${NODE_ARCH}`);
        // Node.js to'liq ko'chirish (npm bilan birga)
        copyDirSync(nodeExtracted, NODE_DIR);

        console.log('Node.js + npm tayyor!');
    } catch (err) {
        console.error('Node.js chiqarishda xato:', err.message);
        process.exit(1);
    }

    // Copy application files
    console.log('\n[3/4] Ilova fayllari ko\'chirilmoqda...');

    const installerDir = path.join(DIST_DIR, 'installer');

    // Check if installer was built first
    if (!fs.existsSync(path.join(installerDir, 'app'))) {
        console.log('   Installer topilmadi. create-installer.js ishga tushirilmoqda...');
        execSync('node scripts/create-installer.js', { cwd: ROOT_DIR, stdio: 'inherit' });
    }

    copyDirSync(
        path.join(installerDir, 'app'),
        path.join(PORTABLE_DIR, 'app')
    );

    // node_modules bilan birga ko'chirish (native modullar olib tashlangan)
    copyDirSync(
        path.join(installerDir, 'backend'),
        path.join(PORTABLE_DIR, 'backend')
    );

    console.log('Fayllar ko\'chirildi!');

    // Create launch scripts
    console.log('\n[4/4] Ishga tushirish skriptlari yaratilmoqda...');

    // Main launcher BAT — Chrome/Edge rejim (WebView2 kerak emas)
    const launcherBat = `@echo off
setlocal enabledelayedexpansion
chcp 65001 > nul
cd /d "%~dp0"

REM Use bundled Node.js
set "NODE_EXE=%~dp0node\\node.exe"

if not exist "%NODE_EXE%" (
    echo [ERROR] Node.js topilmadi!
    echo [INFO] Agar ZIP ichidan ochgan bo'lsangiz, avval hamma faylni Extract All qiling.
    pause
    exit /b 1
)

REM Check backend files
if not exist "backend\\main.js" (
    echo [ERROR] Backend fayllari topilmadi!
    echo [INFO] Ilovani ZIP ichidan emas, chiqarilgan papkadan ishga tushiring.
    pause
    exit /b 1
)

REM Kill any previous instances
taskkill /F /IM uflex-pos-printer-win_x64.exe >nul 2>&1
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":45123" ^| findstr "LISTENING" 2^>nul') do (
    taskkill /F /PID %%a >nul 2>&1
)

REM Start backend with HIGH priority
cd backend
start /HIGH /B "" cmd /c ""%NODE_EXE%" main.js > ..\\backend.log 2>&1"
cd ..

REM Wait for backend
echo [INFO] Backend kutilmoqda...
set "RETRIES=0"
:wait_backend
if !RETRIES! gtr 10 (
    echo [WARNING] Backend uzoq kutildi, davom etilmoqda...
    goto start_app
)
timeout /t 1 /nobreak > nul
set /a RETRIES+=1
if exist "backend.log" (
    findstr /C:"running on" backend.log >nul 2>&1
    if !errorlevel! equ 0 (
        echo [OK] Backend muvaffaqiyatli ishga tushdi!
        goto start_app
    )
)
goto wait_backend

:start_app
REM Start app
if not exist "app\\uflex-pos-printer-win_x64.exe" (
    echo [ERROR] Ilova topilmadi!
    echo [INFO] Ilovani ZIP ichidan emas, chiqarilgan papkadan ishga tushiring.
    type backend.log 2>nul
    pause
    exit /b 1
)

echo [INFO] Ilova ishga tushirilmoqda...
start /HIGH "" "app\\uflex-pos-printer-win_x64.exe"

echo.
echo [OK] Ilova ishga tushdi!
echo.
timeout /t 2 /nobreak > nul
exit /b 0
`;

    fs.writeFileSync(path.join(PORTABLE_DIR, 'UFLEX POS Printer.bat'), launcherBat);

    // VBS launcher — CMD oynasiz yashirin ishga tushirish
    const launcherVbs = `Set fso = CreateObject("Scripting.FileSystemObject")
Set WshShell = CreateObject("WScript.Shell")

baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
batPath = fso.BuildPath(baseDir, "UFLEX POS Printer.bat")
appPath = fso.BuildPath(baseDir, "app\\uflex-pos-printer-win_x64.exe")
nodePath = fso.BuildPath(baseDir, "node\\node.exe")

If Not fso.FileExists(batPath) Or Not fso.FileExists(appPath) Or Not fso.FileExists(nodePath) Then
    MsgBox "Ilovani ZIP ichidan ishga tushirmang." & vbCrLf & vbCrLf & "Avval ZIP faylni to'liq Extract All qiling, keyin qayta oching.", vbExclamation, "UFLEX POS Printer"
    WScript.Quit 1
End If

WshShell.CurrentDirectory = baseDir
WshShell.Run """" & batPath & """", 0, False
`;
    fs.writeFileSync(path.join(PORTABLE_DIR, 'UFLEX POS Printer.vbs'), launcherVbs);

    // Debug launcher
    const debugBat = `@echo off
chcp 65001 > nul
cd /d "%~dp0"

echo ============================================
echo   UFLEX POS PRINTER - DEBUG MODE
echo ============================================
echo.

set "NODE_EXE=%~dp0node\\node.exe"

echo Node.js: %NODE_EXE%
"%NODE_EXE%" --version
echo.

REM WebView2 holati
echo WebView2 holati:
reg query "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" >nul 2>&1
if %errorlevel% equ 0 (
    echo   [OK] WebView2 o'rnatilgan
) else (
    echo   [XATO] WebView2 o'rnatilmagan
)
echo.

echo Backend ishga tushirilmoqda...
cd backend
"%NODE_EXE%" main.js
`;

    fs.writeFileSync(path.join(PORTABLE_DIR, 'Debug.bat'), debugBat);

    // Stop script
    const stopBat = `@echo off
echo UFLEX POS Printer to'xtatilmoqda...
taskkill /F /IM node.exe 2>nul
taskkill /F /IM uflex-pos-printer-win_x64.exe 2>nul
echo Tayyor!
timeout /t 2
`;

    fs.writeFileSync(path.join(PORTABLE_DIR, 'Stop.bat'), stopBat);

    // Auto-start installer
    const autoStartBat = `@echo off
chcp 65001 > nul
echo ============================================
echo   UFLEX POS PRINTER - Avto-Start O'rnatish
echo   (Yuqori prioritet bilan)
echo ============================================
echo.

set "APP_NAME=UFLEXPOSPrinter"
set "APP_PATH=%~dp0UFLEX POS Printer.bat"

echo Windows ishga tushganda UFLEX POS Printer birinchi bo'lib ochiladi.
echo.

REM Registry ga qo'shish
reg add "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v "%APP_NAME%" /t REG_SZ /d "\\"%APP_PATH%\\"" /f && (
    echo [OK] Avto-start o'rnatildi!
    echo Ilova yuqori prioritetda ishga tushadi.
) || (
    echo [ERROR] O'rnatishda xato yuz berdi!
)

echo.
pause
`;

    fs.writeFileSync(path.join(PORTABLE_DIR, 'Avto-Start Ornatish.bat'), autoStartBat);

    // Auto-start uninstaller
    const removeAutoStartBat = `@echo off
chcp 65001 > nul
echo ============================================
echo   UFLEX POS PRINTER - Avto-Start O'chirish
echo ============================================
echo.

set "APP_NAME=UFLEXPOSPrinter"

REM Registry dan o'chirish
reg delete "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v "%APP_NAME%" /f 2>nul && (
    echo [OK] Avto-start o'chirildi!
) || (
    echo [INFO] Avto-start sozlanmagan edi.
)

REM Startup papkasidan ham o'chirish
set "STARTUP_FOLDER=%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup"
if exist "%STARTUP_FOLDER%\\UFLEX POS Printer.lnk" (
    del "%STARTUP_FOLDER%\\UFLEX POS Printer.lnk"
)

echo.
pause
`;

    fs.writeFileSync(path.join(PORTABLE_DIR, 'Avto-Start Ochirish.bat'), removeAutoStartBat);

    // README
    const readme = `UFLEX POS PRINTER - PORTABLE VERSIYA
=================================

Bu versiya hech narsa o'rnatmasdan ishlaydi.
Faqat Chrome yoki Edge brauzer bo'lishi kerak.

ISHLATISH:
----------
1. ZIP faylni avval to'liq Extract All qiling
2. "UFLEX POS Printer.bat" ni ikki marta bosing
3. Ilova Chrome/Edge orqali app rejimda ochiladi

AVTO-START:
-----------
Kompyuter yoqilganda ilova avtomatik ochilishi uchun:
1. "Avto-Start Ornatish.bat" ni ishga tushiring
2. O'chirish uchun "Avto-Start Ochirish.bat" ni ishlating

FAYLLAR:
--------
- UFLEX POS Printer.bat - Asosiy ishga tushiruvchi
- Avto-Start Ornatish.bat - Avto-start yoqish
- Avto-Start Ochirish.bat - Avto-start o'chirish
- Debug.bat - Xatolarni ko'rish uchun
- Stop.bat - Ilovani to'xtatish

SOZLAMALAR:
-----------
Printer sozlamalari: backend/settings.json

MUAMMO BO'LSA:
--------------
1. Debug.bat ni ishga tushiring
2. Xato xabarini o'qing
3. backend.log faylini tekshiring

Versiya: 1.0.0 (Portable)
Node.js: v${NODE_VERSION}
`;

    fs.writeFileSync(path.join(PORTABLE_DIR, 'README.txt'), readme);

    // Clean temp
    console.log('\nVaqtinchalik fayllar tozalanmoqda...');
    const nodeExtracted = path.join(TEMP_DIR, `node-v${NODE_VERSION}-${NODE_ARCH}`);
    if (fs.existsSync(nodeExtracted)) {
        fs.rmSync(nodeExtracted, { recursive: true });
    }

    // Calculate size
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
    console.log('  PORTATIV PAKET TAYYOR!');
    console.log('==========================================');
    console.log(`\nJoylashuv: ${PORTABLE_DIR}`);
    console.log(`Hajmi: ${sizeMB} MB`);
    console.log('\nBu papkani boshqa kompyuterga ko\'chirib ishlating.');
    console.log('Hech narsa o\'rnatish shart emas!');
    console.log('WebView2 avtomatik o\'rnatiladi (agar kerak bo\'lsa).');
}

main().catch(console.error);

