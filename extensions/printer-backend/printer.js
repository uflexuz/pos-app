const escpos = require("escpos");
escpos.USB = require("escpos-usb");
const settings = require("./settings");
const moment = require("moment");
const path = require("path");
const fs = require("fs");
const escposBuilder = require("./escposBuilder");
const winPrint = require("./winPrint");

// XP-80TC (Xprinter) — USB orqali ulanish
// Agar bir nechta printer bo'lsa, bu yerda VID/PID ko'rsating.
// XP80TC topilgan qurilma: VID=0x0483, PID=0x5743
const XP80TC_VID = 0x0483;
const XP80TC_PID = 0x5743;

// Ko'p uchraydigan Xprinter / ESC-POS termo printer VID:PID juftliklari.
// Aniq juftlik topilmasa, shu ro'yxatdagilarni ham sinab ko'ramiz.
const KNOWN_PRINTER_IDS = [
  [0x0483, 0x5743], // XP-80 (STMicroelectronics)
  [0x0483, 0x5740], // STM variant
  [0x0416, 0x5011], // Winbond (ba'zi Xprinter)
  [0x0fe6, 0x811e], // ICS Advent / generic POS
  [0x28e9, 0x0289], // GigaDevice (Xprinter)
  [0x6868, 0x0500], // generic
  [0x0471, 0x0055], // Philips/generic
  [0x1fc9, 0x2016], // NXP
];

// Diagnostika: ulangan barcha USB qurilmalarni (VID:PID) ro'yxatlaydi.
// Windows'da libusb FAQAT WinUSB/libusbK drayveri o'rnatilgan qurilmalarni
// ko'radi — agar ro'yxat bo'sh bo'lsa, demak drayver muammosi (Zadig kerak).
function listUsbDevices() {
  try {
    const usb = require("usb");
    const devices = (usb.getDeviceList && usb.getDeviceList()) || [];
    return devices.map((d) => {
      const desc = d.deviceDescriptor || {};
      const hex = (n) => "0x" + Number(n || 0).toString(16).padStart(4, "0");
      return {
        vid: hex(desc.idVendor),
        pid: hex(desc.idProduct),
        class: desc.bDeviceClass,
      };
    });
  } catch (e) {
    return [];
  }
}

function findUsbDevice() {
  // 1) Aniq XP80TC juftligi
  try {
    return new escpos.USB(XP80TC_VID, XP80TC_PID);
  } catch (_) {
    /* keyingi usulga o'tamiz */
  }

  // 2) escpos-usb avtomatik printer qidiruvi (interface class 7)
  try {
    const list = escpos.USB.findPrinter();
    if (list && list.length > 0) {
      const d = list[0].deviceDescriptor || {};
      console.log(
        `Printer topildi (auto): VID=0x${Number(d.idVendor || 0).toString(16)} ` +
        `PID=0x${Number(d.idProduct || 0).toString(16)}`
      );
      return new escpos.USB();
    }
  } catch (_) {
    /* keyingi usulga o'tamiz */
  }

  // 3) Ma'lum VID:PID juftliklarini birma-bir sinash
  for (const [vid, pid] of KNOWN_PRINTER_IDS) {
    try {
      const dev = new escpos.USB(vid, pid);
      console.log(`Printer topildi (known list): VID=0x${vid.toString(16)} PID=0x${pid.toString(16)}`);
      return dev;
    } catch (_) {
      /* keyingisini sinaymiz */
    }
  }

  // 4) Topilmadi — diagnostika bilan aniq xato beramiz
  const all = listUsbDevices();
  const listStr = all.length
    ? all.map((d) => `${d.vid}:${d.pid}`).join(", ")
    : "(libusb hech qanday qurilma ko'rmadi)";
  console.error("USB printer topilmadi. Ko'ringan USB qurilmalar:", listStr);
  throw new Error(
    "USB printer topilmadi. " +
    (all.length === 0
      ? "Windows libusb qurilmani ko'rmayapti — printerga WinUSB drayver kerak (Zadig). "
      : `Ko'ringan qurilmalar: ${listStr}. `) +
    "Kabel va drayverni tekshiring."
  );
}

// Функция форматирования чисел
function formatNumber(num) {
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

// Pul yashigini (cash drawer) ochish — ESC/POS "drawer kick" komandasi.
// Yashik printerning RJ11/RJ12 (DK) portiga ulangan bo'lishi kerak.
// Komanda: ESC p m t1 t2  =>  0x1B 0x70 m t1 t2
//   m  — qaysi pin: 0 = Pin 2 (ko'pchilik Xprinter), 1 = Pin 5
//   t1 — impuls vaqti (on),  t2 — pauza (off); birlik = 2ms
function openCashDrawer(printer, pin) {
  // pin 5 yoki 1 berilsa -> 0x01, aks holda standart 0x00 (Pin 2)
  const m = pin === 5 || pin === 1 ? 0x01 : 0x00;
  try {
    // Asosiy komanda (ESC p)
    printer.raw(Buffer.from([0x1b, 0x70, m, 0x32, 0xff]));
    // Ba'zi Xprinter modellari uchun zaxira komanda (DLE DC4)
    printer.raw(Buffer.from([0x10, 0x14, 0x01, 0x00, 0x05]));
  } catch (e) {
    console.error("Cash drawer komandasi yuborilmadi:", e.message);
  }
}

// Faqat pul yashigini ochish (mahsulotsiz) — sinab ko'rish/qo'lda ochish uchun
function openDrawerOnly(pin) {
  return new Promise(async (resolve, reject) => {
    try {
      const device = await connectToPrinter();
      const printer = new escpos.Printer(device);
      openCashDrawer(printer, pin);
      // raw komandalar yuborilishi uchun close() bilan flush qilamiz
      printer.close(() => {
        console.log("Cash drawer ochildi (qo'lda)");
        resolve(true);
      });
    } catch (error) {
      console.error("Cash drawer ochish xatosi:", error.message);
      reject(error);
    }
  });
}

// Функция для выравнивания текста (space-between)
function formatLineSpaceBetween(leftText, rightText, totalWidth = 46) {
  function truncateText(text, maxLength) {
    if (text.length <= maxLength) {
      return text;
    }
    return text.substring(0, maxLength - 3) + "...";
  }

  let finalRightText =
    rightText.length > 40 ? rightText.substring(0, 40) : rightText;

  let availableLeft = totalWidth - finalRightText.length - 1;
  let finalLeftText = leftText;
  if (finalLeftText.length > availableLeft) {
    finalLeftText = truncateText(leftText, availableLeft);
  }

  const spacesNeeded =
    totalWidth - finalLeftText.length - finalRightText.length;
  if (spacesNeeded <= 0) {
    return finalLeftText + " " + finalRightText;
  }
  return finalLeftText + " ".repeat(spacesNeeded) + finalRightText;
}

// Функция для печати логотипа (agar sharp/getPixels mavjud bo'lsa). Aks holda hech narsa chop etmaydi.
async function printLogo(printer) {
  let sharp, getPixels;
  try {
    sharp = require("sharp");
    getPixels = require("get-pixels");
  } catch {
    return; // sharp yo'q — logo ham, fallback matn ham chiqarmaymiz
  }

  try {
    let logoPath = path.join(__dirname, "assets", "hadya_circle.png");
    if (!fs.existsSync(logoPath)) {
      logoPath = path.join(__dirname, "..", "..", "resources", "icons", "hadya_circle.png");
    }
    if (!fs.existsSync(logoPath)) return;

    const imageBuffer = await sharp(logoPath)
      .resize(200, null, { withoutEnlargement: true, kernel: sharp.kernel.mitchell, fastShrinkOnLoad: false })
      .greyscale()
      .gamma(1)
      .normalise()
      .sharpen({ sigma: 2 })
      .threshold(180)
      .png({ quality: 100, compressionLevel: 0, progressive: false, force: true })
      .toBuffer();

    const pixels = await new Promise((resolve, reject) => {
      getPixels(imageBuffer, "image/png", (err, p) => (err ? reject(err) : resolve(p)));
    });

    const Image = require("escpos/image");
    const image = new Image(pixels);
    printer.align("ct");
    try {
      printer.raster(image, "dhdw");
    } catch {
      printer.image(image, "d24");
    }
    printer.text("");
  } catch (error) {
    console.error("Logo print skipped:", error.message);
  }
}

// USB orqali printerga ulanish
function connectToPrinter() {
  return new Promise((resolve, reject) => {
    try {
      const device = findUsbDevice();
      console.log("Connecting to USB printer (XP-80TC)...");

      const timeout = setTimeout(() => {
        reject(new Error("USB printer ulanish vaqti tugadi"));
      }, 10000);

      device.open(function (err) {
        clearTimeout(timeout);
        if (err) {
          reject(new Error(`USB printer ulanish xatosi: ${err.message}`));
        } else {
          resolve(device);
        }
      });
    } catch (error) {
      reject(new Error(`USB printer xatosi: ${error.message}`));
    }
  });
}

// USB ulanishini tekshirish (escpos-usb / libusb)
function testConnectionUSB() {
  return new Promise((resolve, reject) => {
    try {
      const device = findUsbDevice();
      const timeout = setTimeout(() => {
        try { device.close && device.close(); } catch (_) {}
        reject(new Error("USB printer javob bermadi"));
      }, 5000);

      device.open((err) => {
        clearTimeout(timeout);
        try { device.close && device.close(() => {}); } catch (_) {}
        if (err) reject(new Error(err.message || "USB ulanish xatosi"));
        else resolve(true);
      });
    } catch (error) {
      reject(error);
    }
  });
}

// Tanlangan rejimga qarab printer mavjudligini tekshiradi.
// Windows'da (auto/windows) — printer navbati nomini qidiradi (drayver bilan).
// Aks holda — escpos-usb (libusb) orqali USB ulanishni tekshiradi.
async function testConnection() {
  const s = settings.getSettings();
  const mode = s.printerMode || "auto";

  if (winPrint.isWindows && mode !== "usb") {
    const name = s.printerName || (await winPrint.autoDetectPrinter());
    if (name) return true; // Windows printer navbati topildi
    if (mode === "windows") {
      throw new Error(
        "Windows printer topilmadi. Sozlamalarda printer nomini tanlang yoki Xprinter drayverini o'rnating.",
      );
    }
    // auto: spooler topilmadi — USB'ni sinaymiz
  }
  return testConnectionUSB();
}

// Baytlarni (Buffer) USB orqali printerga yuboradi (escpos-usb raw write).
function sendBufferUSB(buffer) {
  return new Promise((resolve, reject) => {
    let device;
    try {
      device = findUsbDevice();
    } catch (e) {
      return reject(e);
    }
    const timeout = setTimeout(() => {
      reject(new Error("USB printer ulanish vaqti tugadi"));
    }, 10000);

    device.open((err) => {
      if (err) {
        clearTimeout(timeout);
        return reject(new Error(`USB ochish xatosi: ${err.message}`));
      }
      device.write(buffer, (werr) => {
        clearTimeout(timeout);
        // Flush uchun qisqa kutib yopamiz
        setTimeout(() => {
          try { device.close && device.close(() => {}); } catch (_) {}
        }, 300);
        if (werr) reject(new Error(`USB yozish xatosi: ${werr.message}`));
        else resolve(true);
      });
    });
  });
}

// Baytlarni tanlangan rejim bo'yicha yuboradi:
//   windows → faqat Windows spooler (printerName/auto)
//   usb     → faqat escpos-usb
//   auto    → Windows'da avval spooler, bo'lmasa USB; boshqa OS'da USB
async function sendBuffer(buffer) {
  const s = settings.getSettings();
  const mode = s.printerMode || "auto";

  if (mode === "usb" || !winPrint.isWindows) {
    return sendBufferUSB(buffer);
  }

  if (mode === "windows") {
    const name = s.printerName || (await winPrint.autoDetectPrinter());
    if (!name) {
      throw new Error("Windows printer topilmadi. Sozlamalarda printer nomini tanlang.");
    }
    return winPrint.printRaw(name, buffer);
  }

  // auto (Windows): avval spooler (printer nomi bor/aniqlansa), bo'lmasa USB
  let name = s.printerName;
  if (!name) {
    try { name = await winPrint.autoDetectPrinter(); } catch (_) {}
  }
  if (name) {
    try {
      return await winPrint.printRaw(name, buffer);
    } catch (e) {
      console.warn("Spooler chop etish xato, USB sinaladi:", e.message);
    }
  }
  return sendBufferUSB(buffer);
}

// Test sahifasini chop etadi — printer fizik ishlayotganini tekshirish uchun.
async function printTestPage() {
  const s = settings.getSettings();
  const buffer = escposBuilder.buildTestPage({
    branchName: s.branch?.name || "UFLEX POS",
  });
  await sendBuffer(buffer);
  console.log("Test sahifa chop etildi");
  return true;
}

// Sotuv chekini chop etadi (RAW ESC/POS buffer -> USB yoki Windows spooler).
async function printSaleCheck(data) {
  const s = settings.getSettings();
  const paymentType = data.paymentType || "cash";
  const drawerEnabled = s.openDrawer !== false;
  const cashPayment = paymentType === "cash" || paymentType === "mixed";
  const openDrawer = drawerEnabled && (cashPayment || s.openDrawer === "always");

  const { buffer } = escposBuilder.buildSaleReceipt(data, {
    openDrawer,
    drawerPin: s.drawerPin,
    printQr: data.printQr !== false,
    receiptUrl: data.receiptUrl,
  });

  await sendBuffer(buffer);
  console.log("Sotuv cheki chop etildi:", data.saleNumber);
  return true;
}

module.exports = {
  connectToPrinter,
  printSaleCheck,
  printTestPage,
  testConnection,
  sendBuffer,
  formatNumber,
  formatLineSpaceBetween,
  printLogo,
  openCashDrawer,
  openDrawerOnly,
  listUsbDevices,
  listWindowsPrinters: winPrint.listPrinters,
  autoDetectWindowsPrinter: winPrint.autoDetectPrinter,
};
