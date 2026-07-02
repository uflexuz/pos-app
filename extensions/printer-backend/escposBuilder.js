// RAW ESC/POS buffer quruvchi — 80mm termal printer (Xprinter 80C / XP-80TC va
// boshqa ESC/POS mos printerlar) uchun. Bu modul printerga yuboriladigan baytlarni
// (Buffer) quradi. Baytlar USB (escpos-usb) yoki Windows spooler orqali yuboriladi.
//
// 80mm font A = 48 belgi/qator. Matn ASCII/latin1 sifatida kodlanadi
// (o'zbek lotin harflari va "so'm" mos keladi).

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

// 80mm font A da bir qatordagi belgilar soni
const LINE_WIDTH = 48;

// Maxsus/typografik belgilarni ASCII ekvivalentiga almashtirish
function toAscii(str) {
  return String(str == null ? "" : str)
    .replace(/[‘’ʻʼ]/g, "'") // egri apostroflar -> '
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[•]/g, "*");
}

class Receipt {
  constructor(width = LINE_WIDTH) {
    this.width = width;
    this.parts = [];
    this.cmd([ESC, 0x40]); // initialize (ESC @)
    this.cmd([ESC, 0x74, 0x00]); // codepage PC437 (so'm/lotin uchun yetarli)
  }

  cmd(bytes) {
    this.parts.push(Buffer.from(bytes));
    return this;
  }

  // Matn (LF qo'shilmaydi)
  write(str) {
    this.parts.push(Buffer.from(toAscii(str), "latin1"));
    return this;
  }

  // Matn + yangi qator
  line(str = "") {
    this.write(str);
    this.parts.push(Buffer.from([LF]));
    return this;
  }

  // Bo'sh qatorlar
  feed(n = 1) {
    this.cmd([ESC, 0x64, n]); // ESC d n
    return this;
  }

  align(a) {
    // 0 = chap, 1 = markaz, 2 = o'ng
    const n = a === "ct" || a === "center" ? 1 : a === "rt" || a === "right" ? 2 : 0;
    return this.cmd([ESC, 0x61, n]);
  }

  bold(on) {
    return this.cmd([ESC, 0x45, on ? 0x01 : 0x00]); // ESC E n
  }

  // Matn o'lchami: GS ! n. 0x00 = normal, 0x11 = ikki barobar (en+bo'y)
  size(big) {
    return this.cmd([GS, 0x21, big ? 0x11 : 0x00]);
  }

  // Ajratuvchi chiziq
  hr(ch = "-") {
    return this.line(ch.repeat(this.width));
  }

  // Chap va o'ng matnni bir qatorga joylash (space-between)
  row(left, right) {
    left = toAscii(left);
    right = toAscii(right);
    if (right.length > this.width - 1) right = right.slice(0, this.width - 1);
    let maxLeft = this.width - right.length - 1;
    if (left.length > maxLeft) {
      left = maxLeft > 3 ? left.slice(0, maxLeft - 3) + "..." : left.slice(0, maxLeft);
    }
    const gap = this.width - left.length - right.length;
    return this.line(left + (gap > 0 ? " ".repeat(gap) : " ") + right);
  }

  // Buzzer (Xprinter): ESC B n t — n marta, har biri t*100ms
  beep(n = 2, t = 2) {
    return this.cmd([ESC, 0x42, n, t]);
  }

  // Pul yashigini ochish: ESC p m t1 t2
  drawer(pin = 0) {
    const m = pin === 5 || pin === 1 ? 0x01 : 0x00;
    this.cmd([ESC, 0x70, m, 0x32, 0xff]);
    // Ba'zi Xprinter modellari uchun zaxira (DLE DC4)
    this.cmd([0x10, 0x14, 0x01, 0x00, 0x05]);
    return this;
  }

  // Native ESC/POS QR (GS ( k, model 2). text latin1 sifatida kodlanadi.
  // moduleSize: nuqta o'lchami (1..16), odatda 6. Xprinter 80C qo'llab-quvvatlaydi.
  qr(text, moduleSize = 6) {
    const data = Buffer.from(toAscii(text), "latin1");
    const store = data.length + 3;
    const pL = store & 0xff;
    const pH = (store >> 8) & 0xff;
    // Model tanlash (model 2)
    this.cmd([GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]);
    // Modul o'lchami
    this.cmd([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize]);
    // Xato tuzatish darajasi M (49)
    this.cmd([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]);
    // Ma'lumotni saqlash
    this.cmd([GS, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30]);
    this.parts.push(data);
    // Chop etish
    this.cmd([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]);
    return this;
  }

  // Qog'ozni kesish (feed + cut): GS V 66 n  (Xprinter 80C qo'llab-quvvatlaydi)
  cut() {
    this.feed(4);
    return this.cmd([GS, 0x56, 0x42, 0x00]);
  }

  build() {
    return Buffer.concat(this.parts);
  }
}

// Raqamni 1 234 567 ko'rinishida formatlash
function formatNumber(num) {
  const n = Number(num || 0);
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

// ============ TEST SAHIFA ============
function buildTestPage({ branchName = "UFLEX POS" } = {}) {
  const r = new Receipt();
  r.align("ct").bold(true).size(true);
  r.line("TEST CHEK");
  r.size(false);
  r.line(branchName);
  r.bold(false);
  r.hr();
  r.align("lt");
  r.line("Printer: Xprinter 80mm (80C)");
  r.line("Holat: ULANISH MUVAFFAQIYATLI");
  r.line("Sana: " + formatDateNow());
  r.hr();
  r.line("Belgilar testi:");
  r.line("0123456789 ABCDEFG abcdefg");
  r.line("Narx: " + formatNumber(1234567) + " so'm");
  r.row("Chap matn", "O'ng matn");
  r.hr();
  r.align("ct");
  r.bold(true).line("Agar buni o'qiy olsangiz -");
  r.line("printer to'g'ri ishlayapti!").bold(false);
  r.beep(2, 2);
  r.feed(1);
  r.cut();
  return r.build();
}

// ============ SOTUV CHEKI ============
// opts: { openDrawer: boolean, drawerPin: 0|5 }
function buildSaleReceipt(data = {}, opts = {}) {
  const r = new Receipt();

  const saleNumber = String(data.saleNumber || "N/A");
  const branchName = data.branch?.name || "UFLEX POS";
  const items = (data.items || []).map((it) => ({
    name: it.productName || it.product?.name || "Mahsulot",
    quantity: Number(it.quantity || 1),
    unitPrice: Number(it.unitPrice || 0),
    totalPrice: Number(it.totalPrice || 0),
  }));

  const subtotal = Number(data.subtotal || 0);
  const discount = Number(data.discount || 0);
  const discountType = data.discountType || "amount";
  const tax = data.tax || false;
  const taxAmount = Number(data.taxAmount || 0);
  const taxPercent = Number(data.taxPercent || 0);
  const total = Number(data.total || 0);
  const paymentType = data.paymentType || "cash";
  const paymentDetails = data.paymentDetails || {};

  // Sarlavha
  r.align("ct").bold(true);
  r.line(`${branchName} #${saleNumber.slice(-4)}`);
  r.bold(false);
  r.line(
    data.createdAt ? formatDate(data.createdAt) : formatDateNow(),
  );
  r.hr();

  // Mahsulotlar
  r.align("lt").line("MAHSULOTLAR:").feed(1);
  items.forEach((it, i) => {
    r.row(`${i + 1}. ${it.name}`, `${it.quantity}x`);
    r.row(`${formatNumber(it.unitPrice)} so'm`, `${formatNumber(it.totalPrice)} so'm`);
  });
  r.feed(1).hr();

  // Summalar
  r.row("Jami:", `${formatNumber(subtotal)} so'm`);
  if (discount > 0) {
    const dval = discountType === "percent" ? `${discount}%` : `${formatNumber(discount)} so'm`;
    const dabs = discountType === "percent" ? (subtotal * discount) / 100 : discount;
    r.row(`Chegirma (${dval}):`, `-${formatNumber(dabs)} so'm`);
  }
  if (tax && taxAmount > 0) {
    r.row(`Xizmat haqi (${taxPercent}%):`, `+${formatNumber(taxAmount)} so'm`);
  }
  r.hr();

  // Jami to'lov (oddiy qator, bold — katta emas)
  r.align("lt").bold(true);
  r.row("JAMI TO'LOV:", `${formatNumber(total)} so'm`);
  r.bold(false);
  r.hr();

  // To'lov turi
  r.align("lt");
  const ptText =
    paymentType === "card" ? "Plastik karta" : paymentType === "mixed" ? "Aralash to'lov" : "Naqd pul";
  r.line(`To'lov turi: ${ptText}`);
  if (paymentType === "mixed") {
    if (paymentDetails.cash > 0) r.row("Naqd:", `${formatNumber(paymentDetails.cash)} so'm`);
    if (paymentDetails.card > 0) r.row("Karta:", `${formatNumber(paymentDetails.card)} so'm`);
  }

  r.hr();
  r.align("ct").line("Xaridingiz uchun rahmat!");

  // QR code (chek pastida) — faqat printQr yoqilgan va manzil bo'lsa
  if (opts.printQr && opts.receiptUrl) {
    r.feed(1);
    r.align("ct").qr(opts.receiptUrl, 6);
  }

  r.beep(2, 2);

  // Pul yashigini ochish (kesishdan oldin) — naqd/aralash to'lovda yoki "always"
  if (opts.openDrawer) r.drawer(opts.drawerPin);

  r.cut();

  return { buffer: r.build(), paymentType };
}

// ---- Sana formatlash (moment'siz, mahalliy vaqt) ----
function pad(n) {
  return String(n).padStart(2, "0");
}
function formatDate(d) {
  const dt = new Date(d);
  return `${pad(dt.getDate())}-${pad(dt.getMonth() + 1)}-${dt.getFullYear()} ${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}`;
}
function formatDateNow() {
  return formatDate(new Date());
}

module.exports = {
  Receipt,
  buildTestPage,
  buildSaleReceipt,
  formatNumber,
  LINE_WIDTH,
};
