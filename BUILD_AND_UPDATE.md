# 🚀 UFLEX POS Printer — Build va Auto-Update qo'llanmasi

Bu loyiha **Neutralino.js** asosida qurilgan va Windows, macOS, Ubuntu (Linux) uchun bir vaqtda build qilinadi. Online yangilanish (auto-update) ham qo'llab-quvvatlanadi.

---

## 📋 Talablar

- **Node.js** ≥ 18
- **npm**
- (Linux uchun installer): `dpkg-deb`, `appimagetool`
- (Windows installer'ni yaratish uchun): NSIS yoki Inno Setup (ixtiyoriy)

---

## 🔧 Lokal build qilish

```bash
# 1) Bog'lamlarni o'rnatish
npm run setup

# 2) Hamma platformalar uchun build
npm run build

# 3) Maxsus paketlar
npm run package           # Windows installer
npm run package:portable  # Windows portable
npm run package:linux     # .deb / AppImage (Ubuntu)
```

Build natijasi: `dist/uflex-pos-printer/` ichida quyidagi fayllar paydo bo'ladi:

| Fayl                              | Platforma                                    |
| --------------------------------- | -------------------------------------------- |
| `uflex-pos-printer-win_x64.exe`   | Windows 64-bit                               |
| `uflex-pos-printer-mac_arm64`     | macOS Apple Silicon (M1/M2/M3)               |
| `uflex-pos-printer-mac_x64`       | macOS Intel                                  |
| `uflex-pos-printer-mac_universal` | macOS universal                              |
| `uflex-pos-printer-linux_x64`     | Linux/Ubuntu 64-bit                          |
| `uflex-pos-printer-linux_arm64`   | Linux ARM64                                  |
| `resources.neu`                   | Frontend resurslari (auto-updater uchun ham) |

---

## 🌍 Avtomatik build: GitHub Actions orqali

`.github/workflows/release.yml` workflow'i **siz `v*` tegli versiya push qilganingizda** avtomatik:

1. Loyihani build qiladi
2. Hamma 3 OS uchun arxivlangan release fayllarini yaratadi
3. `update-manifest.json` faylini yaratadi
4. Hammasini **GitHub Releases**'ga joylaydi

### Yangi versiya chiqarish:

```bash
# 1) Versiyani o'zgartiring (ixtiyoriy — workflow o'zi tag'dan oladi)
# 2) Tag yarating va push qiling
git tag v1.0.1
git push origin v1.0.1
```

10-15 daqiqada relizga tayyor: `https://github.com/fozilxonabdusalamov/qossop-app/releases`

---

## 🔄 Online Auto-Update (Onlayn yangilanish)

### Qanday ishlaydi:

1. Foydalanuvchi ilovani ochadi
2. 5 sekunddan keyin `resources/js/updater.js` GitHub Releases'dan `update-manifest.json`'ni o'qiydi
3. Agar yangiroq versiya topilsa — modal oyna chiqadi: **"Yangi versiya mavjud, yangilashni xohlaysizmi?"**
4. Foydalanuvchi rozi bo'lsa → `resources.neu` yuklab olinadi va o'rniga qo'yiladi
5. Ilova qayta ishga tushadi → yangi versiya ishlaydi

### Manifest URL (sozlash):

`resources/js/updater.js` faylida:

```js
const UPDATE_MANIFEST_URL =
  "https://github.com/fozilxonabdusalamov/qossop-app/releases/latest/download/update-manifest.json";
```

### Manifest formati:

```json
{
  "applicationId": "com.uflex.pos.printer",
  "version": "1.0.1",
  "resourcesURL": "https://github.com/.../releases/download/v1.0.1/resources.neu",
  "data": {
    "changelog": "Yangiliklar matni"
  }
}
```

> **Diqqat:** `Neutralino.updater.install()` faqat `resources.neu` faylini yangilaydi (ya'ni HTML/CSS/JS — frontend qismi). Agar **binary**'ni (`.exe`, `.dmg`) ham yangilash kerak bo'lsa, foydalanuvchini GitHub Releases sahifasiga yo'naltirasiz, yoki o'zingiz qo'shimcha skript yozasiz.

### Test qilish:

1. Lokalda versiyani 1.0.0 deb qoldiring
2. GitHub'da yangi tag (v1.0.1) push qiling → workflow ishlaydi
3. Ilovani oching → 5 sekunddan keyin modal chiqadi

### Qo'lda yangilanishni tekshirish (kodda):

```js
window.UflexUpdater.checkForUpdates(); // silent: false — natijani ko'rsatadi
```

Buni biror tugmaga bog'lasangiz bo'ladi.

---

## 📝 Versiyani o'zgartirish (qo'lda)

3 ta joyda versiyani sinxron qilib qo'ying:

1. `package.json` → `"version"`
2. `neutralino.config.json` → `"version"`
3. Git tag: `git tag v1.0.1 && git push origin v1.0.1`

Yoki GitHub Actions o'zi tag'dan olib qo'yadi.

---

## 🍎 macOS uchun qo'shimcha eslatma

macOS binary'sini birinchi marta ishga tushirishda Apple Gatekeeper bloklashi mumkin. Yechim:

```bash
chmod +x uflex-pos-printer-mac_arm64
xattr -cr uflex-pos-printer-mac_arm64
```

To'liq notarization uchun Apple Developer account kerak (`codesign` + `notarytool`).

---

## 🐧 Ubuntu/Linux uchun

```bash
chmod +x uflex-pos-printer-linux_x64
./uflex-pos-printer-linux_x64
```

Yoki `npm run package:linux` orqali `.deb` paket yarating.

---

## ✅ Yakuniy chek-list

- [x] `resources/js/updater.js` qo'shildi
- [x] `index.html`'ga ulandi
- [x] `main.js`'da auto-updater ishga tushadi
- [x] `nativeAllowList`'ga `updater.*` qo'shildi
- [x] GitHub Actions workflow tayyor
- [x] README yangilandi

**Birinchi reliz uchun:**

```bash
git add .
git commit -m "feat: auto-updater + cross-platform build"
git push
git tag v1.0.0
git push origin v1.0.0
```
