# Xprinter 80mm (XP-80TC) — to'liq sozlash qo'llanmasi

Bu hujjat UFLEX POS ilovasida termal chek printerini (Xprinter 80mm, masalan
XP-80TC / XP-80IIH) ishga tushirish bo'yicha to'liq yo'riqnoma.

---

## 1. Qanday ishlaydi (arxitektura)

```
[Kassir ilovasi (Neutralino UI)]
        │  WebSocket  ws://127.0.0.1:45123/ws
        ▼
[Printer-backend  (extensions/printer-backend/main.js, port 45123)]
        │  escpos-usb (USB)            │  socket.io-client
        ▼                               ▼
   [Xprinter 80mm USB]          [Railway backend  → 'new_sale' event]
```

- **Printer-backend** — ilova bilan birga ishga tushadigan lokal Node servis.
  USB orqali printerga ulanadi va serverga (Railway) socket bilan ulanib,
  yangi sotuv (`new_sale`) hodisasini kutadi.
- Sotuv yakunlanganda server `new_sale` yuboradi → printer-backend avtomatik
  chekni bosadi (agar `autoPrint: true`).
- Chekni qo'lda ham bosish mumkin (tarixdagi "Chop etish" tugmasi).

Asosiy fayllar:
- `extensions/printer-backend/printer.js` — USB ulanish + chek formati (ESC/POS)
- `extensions/printer-backend/main.js` — servis, WebSocket, avtomatik chop
- `extensions/printer-backend/settings.js` — `settings.json` boshqaruvi
- `extensions/printer-backend/socketManager.js` — serverga socket ulanishi

---

## 2. Apparat (hardware) ulash

1. Printerga qog'oz (80mm rulon) to'g'ri yo'nalishda solinadi.
2. USB kabel bilan kompyuterga ulanadi (tarmoq emas, USB).
3. Quvvat yoqiladi, indikator yashil yonishi kerak.
4. **Pul yashigi (cash drawer)** bo'lsa — printerning **RJ11/RJ12 (DK)**
   portiga ulanadi (kompyuterga emas). Yashik printer orqali ochiladi.

---

## 3. Windows drayveri — ENG MUHIM qadam

`escpos-usb` (libusb) printerni ko'rishi uchun unga **WinUSB** drayveri kerak.
Oddiy Xprinter drayveri (spooler) bilan libusb qurilmani **ko'rmaydi**.

### Zadig bilan WinUSB o'rnatish:
1. https://zadig.akeo.ie dan **Zadig** dasturini yuklab oling.
2. Printer USB bilan ulangan holda Zadig'ni **Administrator** sifatida oching.
3. Menyu: **Options → List All Devices** ni belgilang.
4. Ro'yxatdan printerni tanlang (odatda "USB Printing Support" yoki
   "XP-80", VID `0483` ko'rinadi).
5. Drayver maydonida **WinUSB** ni tanlang → **Replace Driver** bosing.
6. O'rnatgandan keyin ilovani qayta ishga tushiring.

> ⚠️ Agar keyinchalik printerni Word/oddiy drayver bilan ham ishlatmoqchi
> bo'lsangiz, WinUSB uni "egallab oladi". Bu POS uchun normal — chek faqat
> shu ilova orqali bosiladi.

### Linux:
libusb odatda tayyor. Foydalanuvchiga USB ruxsati kerak bo'lishi mumkin:
```bash
sudo usermod -aG plugdev,lp $USER   # keyin tizimga qayta kiring
```

---

## 4. VID:PID (printer modeli mos kelmasa)

Kod avtomatik bir nechta ma'lum Xprinter ID larini sinaydi
(`extensions/printer-backend/printer.js`):

```js
const XP80TC_VID = 0x0483;   // STMicroelectronics (XP-80TC)
const XP80TC_PID = 0x5743;
// + KNOWN_PRINTER_IDS ro'yxati (0x0416:0x5011, 0x28e9:0x0289, ...)
```

Agar printer topilmasa, ilovadagi **Sozlamalar → USB qurilmalar** (yoki
`GET http://127.0.0.1:45123/api/printer/usb-devices`) orqali ulangan
qurilmalar VID:PID sini ko'ring. So'ng o'sha juftlikni `printer.js` dagi
`KNOWN_PRINTER_IDS` ro'yxatiga qo'shing:

```js
const KNOWN_PRINTER_IDS = [
  [0x0483, 0x5743],
  [0xXXXX, 0xYYYY],   // ← sizning printeringiz
];
```

---

## 5. Sozlamalar (`settings.json`)

`extensions/printer-backend/settings.json`:

```json
{
  "socketUrl": "https://pos-system-backend-production-f743.up.railway.app",
  "language": "uz",
  "autoPrint": true,        // sotuv yakunlanganda avtomatik chek
  "openDrawer": true,       // naqd/aralash to'lovda pul yashigi ochiladi
  "drawerPin": 0,           // 0 = Pin2 (ko'p Xprinter), 5 = Pin5
  "branch": null,
  "user": null,
  "token": null
}
```

- `autoPrint: false` qilsangiz — chek faqat qo'lda bosiladi.
- `openDrawer: "always"` — har sotuvda yashik ochiladi (karta bo'lsa ham).
- `openDrawer: false` — yashik umuman ochilmaydi.

Bu qiymatlarni ilovaning **Sozlamalar** oynasidan ham o'zgartirish mumkin.

---

## 6. Tekshirish (test)

1. Ilovani ishga tushiring: `npm run dev` (yoki o'rnatilgan `.exe`).
2. Yuqori o'ngdagi **printer status** indikatorini ko'ring:
   - 🟢 **Ulangan** — tayyor.
   - 🟡 **Ulanmoqda** — qayta urinmoqda (USB/drayver tekshiring).
   - 🔴 **Xato** — pastdagi diagnostikaga qarang.
3. **Sozlamalar → Printerni sinash** tugmasi (yoki):
   ```bash
   curl -X POST http://127.0.0.1:45123/api/printer/test
   ```
4. Pul yashigini sinash:
   ```bash
   curl -X POST http://127.0.0.1:45123/api/printer/open-drawer -H "Content-Type: application/json" -d "{\"pin\":0}"
   ```
5. Haqiqiy sotuv qiling → chek avtomatik chiqishi kerak.

---

## 7. Diagnostika (xatolar)

| Belgi | Sabab | Yechim |
|-------|-------|--------|
| "USB printer topilmadi" + qurilmalar ro'yxati bo'sh | WinUSB drayveri yo'q | Zadig bilan WinUSB o'rnating (3-bo'lim) |
| Qurilma ko'rinadi, lekin xato VID:PID | Boshqa model | VID:PID ni `KNOWN_PRINTER_IDS` ga qo'shing (4-bo'lim) |
| Status 🟢 lekin chek chiqmaydi | `autoPrint: false` yoki filial mos emas | `settings.json` da `autoPrint: true`, filialni tekshiring |
| Chek chiqadi, yashik ochilmaydi | Yashik printerga ulanmagan yoki noto'g'ri pin | RJ11 kabel + `drawerPin` ni 0↔5 almashtiring |
| Server statusi 🔴 | Internet yoki `socketUrl` xato | Internet va `socketUrl` ni tekshiring (`/health`) |
| Matn krakozyabra | Kodlash | Printer 80mm/CP866 rejimida ekanini tekshiring |

Lokal servis loglari konsolda ko'rinadi (`UFLEX POS Printer Backend running...`).

---

## 8. Eslatma

- Chek eni **80mm = ~46 belgi** (monospace) ga moslangan.
- Logotip uchun `resources/icons/hadya_circle.png` ishlatiladi (ixtiyoriy;
  `sharp` kutubxonasi bo'lmasa logosiz bosiladi).
- Printer-backend faqat **lokal** (127.0.0.1:45123) ishlaydi — tashqi
  saytlar token/printerga kira olmaydi (xavfsizlik).
