# 🪟 U-FLEX POS — Windows `.exe` o'rnatuvchi

Bu papka **bir bosishda o'rnatiladigan** Windows `Setup.exe` faylini yasash uchun.
O'rnatuvchi quyidagilarni o'z ichiga oladi:

- Neutralino ilovasi (`app\`)
- Node.js backend (`backend\`) + portativ **node.exe** (`node\`)
- Start Menu / Ish stoli yorliqlari, ikonka va o'chirish (uninstall)

> ✅ Foydalanuvchi kompyuteriga **Node.js alohida o'rnatish shart emas** — hammasi ichida.

---

## 📁 Fayllar

| Fayl               | Vazifasi                                                       |
| ------------------ | -------------------------------------------------------------- |
| `uflex-pos.iss`    | Inno Setup skripti — `Setup.exe` ni yasaydi                    |
| `build-payload.js` | Build natijasi + backendni `payload/` ga joylaydi             |
| `launcher.vbs`     | Yorliq shu faylni ochadi (konsolsiz, yashirin)                |
| `launcher.ps1`     | Backendni yashirin ishga tushiradi, ilova yopilsa to'xtatadi  |
| `app.ico`          | UFLEX ilova ikonkasi                                           |

---

## 🚀 1-usul (TAVSIYA ETILADI): GitHub Actions orqali

macOS'da to'g'ridan-to'g'ri Windows `.exe` yasab bo'lmaydi (Windows muhiti kerak).
Eng oson yo'l — GitHub'ga yuklab, avtomatik build qildirish.

### Tag bilan (Release'ga ham tushadi):

```bash
git add .
git commit -m "feat: windows exe installer"
git push
git tag v1.0.1
git push origin v1.0.1
```

10-15 daqiqada tayyor bo'ladi:
`https://github.com/<repo>/releases` → **`UFLEX-POS-Setup-1.0.1-x64.exe`**

### Tagsiz (faqat sinab ko'rish):

GitHub → **Actions** → *Build & Release* → **Run workflow**.
Tugagach **Artifacts** bo'limidan `UFLEX-POS-Setup-x64` ni yuklab oling.

> Workflow `windows-latest` runner'da `npm install` qilgani uchun `usb` kabi
> native modullar **to'g'ri Windows versiyasida** quriladi.

---

## 💻 2-usul: Windows kompyuterda qo'lda

Windows mashinada (Node.js 20 o'rnatilgan bo'lsin):

```powershell
# 1) Bog'lamlar
npm run setup

# 2) Inno Setup'ni o'rnating (bir marta):
#    https://jrsoftware.org/isdl.php   (yoki: choco install innosetup)

# 3) Bitta buyruq bilan Setup.exe:
npm run package:exe
```

Natija: `dist\UFLEX-POS-Setup-x64.exe`

> Agar `node.exe` topilmadi degan ogohlantirish chiqsa, payload'ga node.exe qo'shing:
> ```powershell
> Copy-Item (Get-Command node).Source installer\payload\node\node.exe
> cd installer; iscc uflex-pos.iss
> ```

---

## 🧩 Ichki ishlash mantig'i

1. Foydalanuvchi `Setup.exe` ni ishga tushiradi → ilova `%LocalAppData%\Programs\U-FLEX POS` ga o'rnatiladi (admin shart emas).
2. Yorliq `launcher.vbs` ni ochadi → u `launcher.ps1` ni **yashirin** ishga tushiradi.
3. `launcher.ps1`:
   - `node\node.exe backend\main.js` ni oynasiz ishga tushiradi (port `45123`),
   - so'ng Neutralino ilovasini ochadi,
   - ilova yopilganda backend jarayonini to'xtatadi.

---

## 🎨 Ikonkani yangilash

`app.ico` ni almashtiring (256×256 li `.ico` tavsiya etiladi) yoki manba PNG'dan
qayta yarating. UFLEX logosi `resources/icons/logo.png` dan olingan.
