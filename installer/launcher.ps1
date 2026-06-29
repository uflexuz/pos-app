# UFLEX POS - Launcher
# Backend (Node.js) ni yashirin ishga tushiradi, keyin Neutralino ilovasini ochadi.
# Ilova yopilganda backend jarayonini ham to'xtatadi.

$ErrorActionPreference = 'SilentlyContinue'

# Skript joylashgan papka (= o'rnatilgan ilova papkasi)
$dir     = Split-Path -Parent $MyInvocation.MyCommand.Path
$node    = Join-Path $dir 'node\node.exe'
$backend = Join-Path $dir 'backend\main.js'
$appExe  = Join-Path $dir 'app\uflex-pos-printer-win_x64.exe'

# 1) Backendni yashirin (oynasiz) ishga tushiramiz
$nodeProc = $null
if ((Test-Path $node) -and (Test-Path $backend)) {
    $nodeProc = Start-Process -FilePath $node `
        -ArgumentList ('"{0}"' -f $backend) `
        -WorkingDirectory (Join-Path $dir 'backend') `
        -WindowStyle Hidden -PassThru
}

# 2) Backend ko'tarilishini biroz kutamiz
Start-Sleep -Milliseconds 1200

# 3) Ilovani ishga tushiramiz va yopilishini kutamiz
if (Test-Path $appExe) {
    $appProc = Start-Process -FilePath $appExe `
        -WorkingDirectory (Join-Path $dir 'app') -PassThru
    $appProc.WaitForExit()
}

# 4) Ilova yopildi -> backendni to'xtatamiz (faqat shu jarayonni)
if ($nodeProc -and -not $nodeProc.HasExited) {
    try { $nodeProc.Kill() } catch {}
}
