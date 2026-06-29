// Windows spooler orqali RAW (ESC/POS) chop etish.
//
// NEGA KERAK: Xprinter o'z drayveri bilan o'rnatilganda (Windows'da "POS-80" /
// "XP-80C" printer navbati paydo bo'ladi), USB qurilmani libusb/escpos KO'RA
// OLMAYDI — drayver qurilmani egallab oladi. Shu sababli chek chiqmaydi.
// Bu modul baytlarni to'g'ridan-to'g'ri Windows printer navbatiga (RAW) yuboradi —
// Zadig/WinUSB shart emas, o'rnatilgan Xprinter drayveri bilan ishlaydi.
//
// Faqat Windows'da ishlaydi (PowerShell + winspool.drv WritePrinter API).

const os = require("os");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const isWindows = process.platform === "win32";

// Win32 RAW printer yuborgich (PowerShell + Add-Type). $env:UFLEX_PRINTER va
// $env:UFLEX_DATAFILE orqali parametr oladi (maxsus belgilar muammosiz).
const RAW_PS = `
$ErrorActionPreference = 'Stop'
$printer = $env:UFLEX_PRINTER
$dataFile = $env:UFLEX_DATAFILE
$bytes = [System.IO.File]::ReadAllBytes($dataFile)
$src = @"
using System;
using System.Runtime.InteropServices;
public class UflexRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Ansi)]
  public struct DOCINFOA { [MarshalAs(UnmanagedType.LPStr)] public string pDocName; [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile; [MarshalAs(UnmanagedType.LPStr)] public string pDataType; }
  [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi)] public static extern bool OpenPrinter(string src, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.Drv", EntryPoint="ClosePrinter", SetLastError=true)] public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi)] public static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In] ref DOCINFOA di);
  [DllImport("winspool.Drv", EntryPoint="EndDocPrinter", SetLastError=true)] public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="StartPagePrinter", SetLastError=true)] public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="EndPagePrinter", SetLastError=true)] public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint="WritePrinter", SetLastError=true)] public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);
  public static string Send(string printerName, byte[] bytes) {
    IntPtr h;
    if (!OpenPrinter(printerName, out h, IntPtr.Zero)) return "OpenPrinter xato: printer topilmadi yoki nom noto'g'ri";
    DOCINFOA di = new DOCINFOA(); di.pDocName = "UFLEX Receipt"; di.pDataType = "RAW";
    string err = null; int written = 0;
    try {
      if (!StartDocPrinter(h, 1, ref di)) { err = "StartDocPrinter xato"; }
      else {
        if (!StartPagePrinter(h)) { err = "StartPagePrinter xato"; }
        else {
          IntPtr p = Marshal.AllocCoTaskMem(bytes.Length);
          Marshal.Copy(bytes, 0, p, bytes.Length);
          if (!WritePrinter(h, p, bytes.Length, out written)) err = "WritePrinter xato";
          Marshal.FreeCoTaskMem(p);
          EndPagePrinter(h);
        }
        EndDocPrinter(h);
      }
    } finally { ClosePrinter(h); }
    return err;
  }
}
"@
Add-Type -TypeDefinition $src -Language CSharp
$result = [UflexRawPrinter]::Send($printer, $bytes)
if ($result) { Write-Error $result; exit 1 } else { Write-Output "OK"; exit 0 }
`;

// PowerShell skriptni vaqtinchalik faylga yozib, ishga tushiramiz.
function runPowerShell(script, env, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const ps = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
      { env: { ...process.env, ...env }, windowsHide: true },
    );
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      try { ps.kill(); } catch (_) {}
      reject(new Error("PowerShell javob bermadi (timeout)"));
    }, timeoutMs);

    ps.stdout.on("data", (d) => (out += d.toString()));
    ps.stderr.on("data", (d) => (err += d.toString()));
    ps.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    ps.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out.trim());
      else reject(new Error((err || out || `PowerShell xato (kod ${code})`).trim()));
    });
  });
}

// Baytlarni nomi berilgan Windows printerga RAW yuboradi.
async function printRaw(printerName, buffer) {
  if (!isWindows) throw new Error("Windows spooler faqat Windows'da ishlaydi");
  if (!printerName) throw new Error("Printer nomi berilmagan");

  const tmp = path.join(os.tmpdir(), `uflex_receipt_${process.pid}_${Date.now()}.bin`);
  fs.writeFileSync(tmp, buffer);
  try {
    await runPowerShell(RAW_PS, { UFLEX_PRINTER: printerName, UFLEX_DATAFILE: tmp });
    return true;
  } finally {
    try { fs.unlinkSync(tmp); } catch (_) {}
  }
}

// O'rnatilgan Windows printerlar ro'yxati (nomlari).
async function listPrinters() {
  if (!isWindows) return [];
  try {
    const out = await runPowerShell(
      "Get-CimInstance Win32_Printer | Select-Object -ExpandProperty Name",
      {},
      8000,
    );
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch (_) {
    return [];
  }
}

// Printer nomidan termal/POS printerni avtomatik tanlash (POS, XP, 80, thermal...)
async function autoDetectPrinter() {
  const printers = await listPrinters();
  if (!printers.length) return null;
  const re = /(pos[\s-]?80|xp[\s-]?80|xprinter|80\s?mm|thermal|receipt|pos\b)/i;
  return printers.find((p) => re.test(p)) || null;
}

module.exports = { isWindows, printRaw, listPrinters, autoDetectPrinter };
