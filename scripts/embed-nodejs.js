/**
 * Node.js Portable Downloader
 * Bu script Node.js'ni yuklab oladi va loyihaga qo'shadi
 */

const https = require('https');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const NODE_VERSION = '20.11.0'; // LTS version
const DOWNLOAD_URL = `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-win-x64.zip`;
const DOWNLOAD_DIR = path.join(__dirname, '..', 'dist', 'installer');
const NODE_DIR = path.join(DOWNLOAD_DIR, 'node');

console.log('=== Node.js Portable Downloader ===\n');
console.log(`Node.js versiya: v${NODE_VERSION}`);
console.log(`Yuklab olish: ${DOWNLOAD_URL}\n`);

function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    
    https.get(url, (response) => {
      if (response.statusCode === 302 || response.statusCode === 301) {
        // Follow redirect
        https.get(response.headers.location, (res) => {
          const total = parseInt(res.headers['content-length'], 10);
          let downloaded = 0;
          
          res.on('data', (chunk) => {
            downloaded += chunk.length;
            const percent = ((downloaded / total) * 100).toFixed(1);
            process.stdout.write(`\rYuklanmoqda: ${percent}%`);
          });
          
          res.pipe(file);
          file.on('finish', () => {
            file.close();
            console.log('\n✓ Yuklandi');
            resolve();
          });
        }).on('error', reject);
      } else {
        const total = parseInt(response.headers['content-length'], 10);
        let downloaded = 0;
        
        response.on('data', (chunk) => {
          downloaded += chunk.length;
          const percent = ((downloaded / total) * 100).toFixed(1);
          process.stdout.write(`\rYuklanmoqda: ${percent}%`);
        });
        
        response.pipe(file);
        file.on('finish', () => {
          file.close();
          console.log('\n✓ Yuklandi');
          resolve();
        });
      }
    }).on('error', (err) => {
      fs.unlink(dest, () => {});
      reject(err);
    });
  });
}

async function main() {
  try {
    // Ensure directories exist
    if (!fs.existsSync(DOWNLOAD_DIR)) {
      fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
    }
    
    const zipPath = path.join(DOWNLOAD_DIR, 'node.zip');
    
    // Download Node.js
    console.log('1. Node.js yuklanmoqda...');
    await downloadFile(DOWNLOAD_URL, zipPath);
    
    // Extract
    console.log('\n2. Arxiv ochilmoqda...');
    
    // Use PowerShell to extract on Windows
    const extractCmd = `powershell -command "Expand-Archive -Path '${zipPath}' -DestinationPath '${DOWNLOAD_DIR}' -Force"`;
    execSync(extractCmd, { stdio: 'inherit' });
    
    // Rename extracted folder
    const extractedFolder = path.join(DOWNLOAD_DIR, `node-v${NODE_VERSION}-win-x64`);
    if (fs.existsSync(NODE_DIR)) {
      fs.rmSync(NODE_DIR, { recursive: true });
    }
    fs.renameSync(extractedFolder, NODE_DIR);
    
    // Clean up
    fs.unlinkSync(zipPath);
    
    console.log('✓ Node.js tayyor\n');
    
    // Update launcher
    console.log('3. Launcher yangilanmoqda...');
    const launcherPath = path.join(DOWNLOAD_DIR, 'UFLEX POS Printer.bat');
    const newLauncher = `@echo off
cd /d "%~dp0"

REM Use embedded Node.js
set PATH=%~dp0node;%PATH%

REM Start Node.js backend in background
start /B "" "%~dp0node\\node.exe" backend/main.js

REM Wait for backend to start
timeout /t 2 /nobreak > nul

REM Start Neutralino app
start "" app\\uflex-pos-printer-win_x64.exe

exit
`;
    fs.writeFileSync(launcherPath, newLauncher);
    console.log('✓ Launcher yangilandi\n');
    
    // Calculate final size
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
    
    const totalSize = getDirSize(DOWNLOAD_DIR);
    const sizeMB = (totalSize / (1024 * 1024)).toFixed(2);
    
    console.log('=== TAYYOR ===');
    console.log(`Joylashuv: ${DOWNLOAD_DIR}`);
    console.log(`Hajmi: ${sizeMB} MB (Node.js bilan)`);
    console.log('\nEndi bu papkani ZIP qilib foydalanuvchiga yuboring.');
    console.log('Node.js alohida o\'rnatish shart emas!');
    
  } catch (error) {
    console.error('Xato:', error.message);
    process.exit(1);
  }
}

main();

