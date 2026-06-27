// UFLEX POS — Online Auto-Updater
// Neutralino.updater API yordamida resources.neu faylini yangilaydi.
// Manifest GitHub Releases'da turadi: update-manifest.json

const UPDATE_MANIFEST_URL =
  "https://github.com/fozilxonabdusalamov/qossop-app/releases/latest/download/update-manifest.json";

// Versiyalarni solishtirish (semver-ga o'xshash, oddiy)
function isNewerVersion(remote, local) {
  const r = remote.split(".").map((n) => parseInt(n, 10) || 0);
  const l = local.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(r.length, l.length); i++) {
    const rv = r[i] || 0;
    const lv = l[i] || 0;
    if (rv > lv) return true;
    if (rv < lv) return false;
  }
  return false;
}

// Foydalanuvchiga ko'rsatish uchun oddiy modal (styles.css'ga moslangan)
function showUpdateDialog({ version, changelog }) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.style.cssText = `
      position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:99999;
      display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;`;
    overlay.innerHTML = `
      <div style="background:#fff;border-radius:12px;max-width:440px;width:90%;
                  padding:24px;box-shadow:0 20px 60px rgba(0,0,0,.3);">
        <h2 style="margin:0 0 8px;color:#1a73e8;">🚀 Yangi versiya mavjud</h2>
        <p style="margin:4px 0;color:#444;">Versiya: <b>${version}</b></p>
        <p style="margin:8px 0 16px;color:#666;white-space:pre-wrap;">${
          changelog || "Yangilanishlar va xatolar tuzatildi."
        }</p>
        <div style="display:flex;gap:8px;justify-content:flex-end;">
          <button id="upd-skip"   style="padding:8px 16px;border:1px solid #ddd;background:#fff;border-radius:8px;cursor:pointer;">Keyinroq</button>
          <button id="upd-ok"     style="padding:8px 16px;border:0;background:#1a73e8;color:#fff;border-radius:8px;cursor:pointer;font-weight:600;">Yangilash</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector("#upd-ok").onclick = () => {
      overlay.remove();
      resolve(true);
    };
    overlay.querySelector("#upd-skip").onclick = () => {
      overlay.remove();
      resolve(false);
    };
  });
}

function showProgress(text) {
  let bar = document.getElementById("upd-progress");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "upd-progress";
    bar.style.cssText = `position:fixed;bottom:20px;right:20px;background:#1a73e8;color:#fff;
      padding:12px 18px;border-radius:10px;z-index:99999;box-shadow:0 8px 24px rgba(0,0,0,.25);
      font-family:system-ui,sans-serif;font-size:14px;`;
    document.body.appendChild(bar);
  }
  bar.textContent = text;
}
function hideProgress() {
  const bar = document.getElementById("upd-progress");
  if (bar) bar.remove();
}

async function checkForUpdates({ silent = false } = {}) {
  if (typeof Neutralino === "undefined" || !Neutralino.updater) {
    console.warn("[Updater] Neutralino.updater mavjud emas");
    return;
  }

  try {
    const localVersion = NL_APPVERSION || "0.0.0";
    console.log("[Updater] Tekshirilyapti... lokal versiya:", localVersion);

    // Manifest'ni yuklash
    const manifest =
      await Neutralino.updater.checkForUpdates(UPDATE_MANIFEST_URL);
    console.log("[Updater] Manifest:", manifest);

    if (!manifest || !manifest.version) {
      if (!silent) alert("Manifest topilmadi yoki noto'g'ri formatda.");
      return;
    }

    if (!isNewerVersion(manifest.version, localVersion)) {
      if (!silent)
        alert(`Sizda eng so'nggi versiya o'rnatilgan (v${localVersion}).`);
      return;
    }

    // Foydalanuvchidan ruxsat
    const ok = await showUpdateDialog({
      version: manifest.version,
      changelog: manifest.data?.changelog,
    });
    if (!ok) return;

    showProgress("📥 Yangilanish yuklab olinmoqda...");
    await Neutralino.updater.install();
    showProgress("✅ Yangilandi! Ilova qayta ishga tushadi...");

    setTimeout(async () => {
      hideProgress();
      try {
        await Neutralino.app.restartProcess();
      } catch (e) {
        await Neutralino.app.exit();
      }
    }, 1500);
  } catch (err) {
    hideProgress();
    console.error("[Updater] Xatolik:", err);
    if (!silent) {
      alert(
        "Yangilashda xatolik yuz berdi:\n" +
          (err.message || JSON.stringify(err)),
      );
    }
  }
}

// Avtomatik tekshirish: ilova ishga tushgandan 5 sekund keyin va keyin har 6 soatda
function startAutoUpdater() {
  // Birinchi tekshirish
  setTimeout(() => checkForUpdates({ silent: true }), 5000);
  // Davomiy tekshirish (6 soat)
  setInterval(() => checkForUpdates({ silent: true }), 6 * 60 * 60 * 1000);
}

// Global qilib eksport
window.UflexUpdater = { checkForUpdates, startAutoUpdater };
