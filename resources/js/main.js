// UFLEX POS Printer Ilovasi - Neutralino Frontend
// Backend WebSocket ulanishi
const BACKEND_URL = "ws://127.0.0.1:45123/ws";
const API_URL = "http://127.0.0.1:45123/api";

// Storage wrapper — localStorage ishlatadi (chrome rejimda Neutralino.storage ishlamaydi)
const AppStorage = {
  async getData(key) {
    return localStorage.getItem(key) || null;
  },
  async setData(key, value) {
    if (value === "" || value === null || value === undefined) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  },
};

let ws = null;
let currentSettings = {
  printerIp: "192.168.123.100",
  // Yangi Railway backend URL'i. Sozlamalar oynasidan o'zgartiriladi.
  socketUrl: "https://pos-system-backend-production-f743.up.railway.app",
};
let currentUser = null;
let currentBranch = null;
let currentToken = null;
let isMaximized = false;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 30; // Sekin ishga tushish uchun oshirilgan
const INITIAL_CONNECT_DELAY = 1500; // Birinchi ulanishdan oldin kutish

// DOM elementlari
let minimizeBtn, maximizeBtn, closeBtn, refreshBtn, refreshBtnHeader;
let testConnectionBtn, testSaleCheckBtn;
let printerStatus, printerIpInput, savePrinterSettingsBtn;
let socketUrlInput, saveSocketSettingsBtn, connectSocketBtn, socketStatus;
let autoPrintToggle;
// Printer sozlamalari elementlari
let testPrintBtn, testDrawerBtn, refreshPrintersBtn;
let printerModeSelect, printerNameSelect, openDrawerToggle, printerStatusSettings;
let loginScreen, mainContent, loginForm;
let userNameSpan, branchNameSpan, logoutBtn;
let backendStatusEl;

// Context menu va DevTools ni o'chirish
document.addEventListener("contextmenu", (e) => e.preventDefault());

// Ilovani ishga tushirish
document.addEventListener("DOMContentLoaded", async () => {
  // DOM elementlarini olish
  minimizeBtn = document.getElementById("minimize-btn");
  maximizeBtn = document.getElementById("maximize-btn");
  closeBtn = document.getElementById("close-btn");
  refreshBtn = document.getElementById("refresh-btn");
  refreshBtnHeader = document.getElementById("refresh-btn-header");

  testConnectionBtn = document.getElementById("test-connection");
  testSaleCheckBtn = document.getElementById("test-sale-check");
  printerStatus = document.getElementById("printer-status");
  printerIpInput = document.getElementById("printer-ip");
  savePrinterSettingsBtn = document.getElementById("save-printer-settings");

  // Printer sozlamalari
  testPrintBtn = document.getElementById("test-print-btn");
  testDrawerBtn = document.getElementById("test-drawer-btn");
  refreshPrintersBtn = document.getElementById("refresh-printers");
  printerModeSelect = document.getElementById("printer-mode");
  printerNameSelect = document.getElementById("printer-name");
  openDrawerToggle = document.getElementById("open-drawer-toggle");
  printerStatusSettings = document.getElementById("printer-status-settings");

  socketUrlInput = document.getElementById("socket-url");
  saveSocketSettingsBtn = document.getElementById("save-socket-settings");
  connectSocketBtn = document.getElementById("connect-socket");
  socketStatus = document.getElementById("socket-status");
  autoPrintToggle = document.getElementById("auto-print-toggle");

  loginScreen = document.getElementById("login-screen");
  mainContent = document.getElementById("main-content");
  loginForm = document.getElementById("login-form");
  userNameSpan = document.getElementById("user-name");
  branchNameSpan = document.getElementById("branch-name");
  logoutBtn = document.getElementById("logout-btn");
  backendStatusEl = document.getElementById("backend-status");

  // Parolni ko'rsatish/yashirish
  const togglePasswordBtn = document.getElementById("toggle-password");
  const passwordInput = document.getElementById("login-password");
  const toggleIcon = document.getElementById("toggle-password-icon");
  if (togglePasswordBtn) {
    togglePasswordBtn.addEventListener("click", () => {
      const isHidden = passwordInput.type === "password";
      passwordInput.type = isHidden ? "text" : "password";
      toggleIcon.textContent = isHidden ? "visibility_off" : "visibility";
    });
  }

  // Login maydoni: username YOKI telefon qabul qiladi (formatlash yo'q)

  // Neutralino ishga tushirish
  try {
    await Neutralino.init();
    console.log("Neutralino initialized");

    // Oyna hodisa ishlovchilarini sozlash
    try {
      Neutralino.events.on("windowClose", () => {
        try {
          Neutralino.app.exit();
        } catch (e) {
          window.close();
        }
      });
    } catch (e) {}

    // 🔄 Auto-updater'ni ishga tushirish (online yangilanish)
    try {
      if (window.UflexUpdater) {
        window.UflexUpdater.startAutoUpdater();
        console.log("[Updater] Auto-updater ishga tushdi");
      }
    } catch (e) {
      console.warn("Updater start error:", e);
    }
  } catch (error) {
    console.error("Neutralino init error:", error);
  }

  // Ilovani ishga tushirish
  await initializeApp();
});

async function initializeApp() {
  setupWindowControls();
  setupEventListeners();
  setupStatusPopup();

  // Backend uchun biroz kutish (ishga tushish uchun vaqt berish)
  console.log("Waiting for backend to start...");
  updateBackendStatus(false);
  setTimeout(() => {
    connectToBackend();
  }, INITIAL_CONNECT_DELAY);

  // Foydalanuvchi tizimga kirganligini tekshirish (backend settings.json dan).
  // Printer-servis sekin ishga tushishi mumkin — shuning uchun bir necha marta
  // qayta uriniladi. Token topilsa darhol sessiya tiklanadi. Topilmasa ham
  // login ekranini DARROV ko'rsatmaymiz: WebSocket ulanib "settings" kelganda
  // restoreSessionFromSettings() qayta urinadi (handleBackendMessage'da).
  let restored = false;
  for (let attempt = 0; attempt < 5 && !restored; attempt++) {
    try {
      const savedSettings = await (await fetch(`${API_URL}/settings`)).json();
      restored = restoreSessionFromSettings(savedSettings);
      if (restored) break;
      // Sozlama o'qildi, lekin token yo'q — login kerak
      showLoginScreen();
      break;
    } catch (e) {
      // Backend hali tayyor emas — kutib qayta urinamiz
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  // 5 urinishdan keyin ham backend javob bermasa: login ekranini ko'rsatamiz,
  // ammo WS ulangach "settings" kelsa sessiya baribir tiklanadi.
  if (!restored && !currentUser) showLoginScreen();

  console.log("App initialized successfully");
}

// Backend WebSocket ulanishi
function connectToBackend() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    return;
  }

  updateBackendStatus("connecting");

  try {
    ws = new WebSocket(BACKEND_URL);

    ws.onopen = () => {
      console.log("Connected to backend");
      reconnectAttempts = 0;
      updateBackendStatus(true);

      // Sozlamalarni so'rash
      sendToBackend({ type: "get-settings" });

      // Filial ma'lumotlarini yuborish (agar mavjud bo'lsa)
      if (currentBranch) {
        sendToBackend({ type: "set-branch", payload: currentBranch });
      }
    };

    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        handleBackendMessage(message);
      } catch (error) {
        console.error("Error parsing backend message:", error);
      }
    };

    ws.onclose = () => {
      console.log("Disconnected from backend");
      updateBackendStatus(false);

      // Kechikishdan keyin qayta ulanish
      if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        reconnectAttempts++;
        const delay = Math.min(1000 * reconnectAttempts, 10000);
        console.log(
          `Reconnecting in ${delay}ms (attempt ${reconnectAttempts})`,
        );
        setTimeout(connectToBackend, delay);
      }
    };

    ws.onerror = (error) => {
      console.error("Backend WebSocket error:", error);
    };
  } catch (error) {
    console.error("Error connecting to backend:", error);
    updateBackendStatus(false);

    // Ulanishni qayta urinish
    if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
      reconnectAttempts++;
      setTimeout(connectToBackend, 2000);
    }
  }
}

function sendToBackend(message) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  } else {
    console.warn("Backend not connected");
    connectToBackend();
  }
}

function handleBackendMessage(message) {
  const { type, data } = message;

  switch (type) {
    case "settings":
      currentSettings = data;
      updateSettingsUI();
      // Sessiyani tiklash: printer-servis sekin ishga tushsa, startup'dagi HTTP
      // tekshiruv login ekranini ko'rsatib qo'yishi mumkin. WebSocket ulanib,
      // saqlangan sozlamalar kelganda — agar token bor bo'lsa — qayta login
      // so'ramasdan to'g'ridan-to'g'ri ichkariga kiritamiz.
      restoreSessionFromSettings(data);
      break;

    case "save-settings-result":
      if (data.success) {
        showToast("Sozlamalar saqlandi", "success");
      } else {
        showToast("Sozlamalarni saqlashda xato", "error");
      }
      break;

    case "printer-status":
      updatePrinterStatus(data.status);
      if (data.details && data.status === "error") {
        showToast(data.details, "error");
      }
      break;

    case "socket-status":
      updateSocketStatus(data.status);
      break;

    case "test-connection-result":
      if (!data.success) {
        showToast(`Ulanishda xato: ${data.error}`, "error");
      }
      break;

    case "connect-printer-result":
      if (!data.success) {
        showToast(`Xato: ${data.error}`, "error");
      }
      break;

    case "connect-socket-result":
      if (!data.success) {
        showToast(`Xato: ${data.error}`, "error");
      }
      break;

    case "print-sale-check-result":
      if (data.success) {
        showToast("Chek chop etildi", "success");
      } else {
        showToast(`Xato: ${data.error}`, "error");
      }
      break;

    case "test-print-result":
      if (data.success) {
        showToast("Test chek chiqdi ✓ — printer ishlayapti", "success");
      } else {
        showToast(`Test chek xatosi: ${data.error}`, "error");
      }
      break;

    case "open-drawer-result":
      if (data.success) {
        showToast("Pul yashigi ochildi ✓", "success");
      } else {
        showToast(`Yashik xatosi: ${data.error}`, "error");
      }
      break;

    case "list-printers-result":
      if (data.printers && data.printers.length) {
        const sel = currentSettings.printerName || data.auto || "";
        setPrinterNameOptions(data.printers, sel);
      } else if (data.error) {
        console.warn("Printerlar ro'yxati xatosi:", data.error);
      }
      break;

    case "new-sale-notification":
      if (data.status === "completed") {
        showToast(`Yopildi: ${data.saleNumber || ""}`, "success");
      } else if (data.status === "cancelled") {
        showToast(`Bekor qilindi: ${data.saleNumber || ""}`, "warning");
      } else {
        showToast(
          `Yangi sotuv: ${data.saleNumber || ""} — ${(data.total || 0).toLocaleString()} so'm`,
          "info",
        );
      }
      break;

    case "auto-print-result":
      if (data.success) {
        showToast(`Avtomatik chek: ${data.saleNumber || ""}`, "success");
      } else {
        showToast(`Avto-chek xatosi: ${data.error}`, "error");
      }
      break;

    default:
      console.log("Unknown message type:", type);
  }
}

// ---- Status popup ----
let _statusPrinter = "disconnected";
let _statusServer = "disconnected";

function _applyStatusRow(
  dotEl,
  valEl,
  itemEl,
  status,
  connectedText,
  connectingText,
  disconnectedText,
) {
  if (!dotEl || !valEl) return;
  dotEl.className = "sp-dot";
  valEl.className = "sp-val";
  if (status === "connected") {
    dotEl.classList.add("sd-connected");
    valEl.classList.add("sv-connected");
    valEl.textContent = connectedText;
    if (itemEl) {
      itemEl.classList.remove("sp-clickable");
      itemEl.onclick = null;
    }
    if (itemEl) itemEl.querySelector(".sp-arrow").style.display = "none";
  } else if (status === "connecting") {
    dotEl.classList.add("sd-connecting");
    valEl.classList.add("sv-connecting");
    valEl.textContent = connectingText;
    if (itemEl) {
      itemEl.classList.remove("sp-clickable");
      itemEl.onclick = null;
    }
    if (itemEl) itemEl.querySelector(".sp-arrow").style.display = "none";
  } else {
    dotEl.classList.add("sd-disconnected");
    valEl.classList.add("sv-disconnected");
    valEl.textContent = disconnectedText;
    if (itemEl) {
      itemEl.classList.add("sp-clickable");
      itemEl.querySelector(".sp-arrow").style.display = "";
      itemEl.onclick = () => {
        closeStatusPopup();
        document.querySelector('.tab-btn[data-tab="sozlamalar"]')?.click();
      };
    }
  }
}

function _refreshStatusBtn() {
  const btns = [
    document.getElementById("status-btn"),
    document.getElementById("status-btn-header"),
  ];
  btns.forEach((btn) => {
    if (!btn) return;
    btn.className =
      btn.id === "status-btn-header"
        ? "control-btn status-btn"
        : "control-btn status-btn";
    if (_statusPrinter === "connected" && _statusServer === "connected") {
      btn.classList.add("s-connected");
    } else if (
      _statusPrinter === "connecting" ||
      _statusServer === "connecting"
    ) {
      btn.classList.add("s-connecting");
    } else {
      btn.classList.add("s-disconnected");
    }
  });
}

function updateBackendStatus(state) {
  _statusServer = state === true ? "connected" : state;
  _applyStatusRow(
    document.getElementById("sp-server-dot"),
    document.getElementById("sp-server-val"),
    document.getElementById("sp-server"),
    _statusServer,
    "Ulangan",
    "Ulanmoqda...",
    "Ulanmagan",
  );
  _refreshStatusBtn();
}

function closeStatusPopup() {
  document.getElementById("status-popup")?.classList.remove("open");
}

function setupStatusPopup() {
  const popup = document.getElementById("status-popup");
  if (!popup) return;

  // Popup'ni body'ga ko'chirish (overflow muammosini hal qilish)
  document.body.appendChild(popup);
  popup.style.position = "fixed";
  popup.style.zIndex = "9999";

  [
    document.getElementById("status-btn"),
    document.getElementById("status-btn-header"),
  ].forEach((btn) => {
    if (!btn) return;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const rect = btn.getBoundingClientRect();
      popup.style.top = rect.bottom + 6 + "px";
      popup.style.right = window.innerWidth - rect.right + "px";
      popup.style.left = "auto";
      popup.classList.toggle("open");
    });
  });

  document.addEventListener("click", (e) => {
    if (
      !e.target.closest("#status-btn-wrap") &&
      !e.target.closest("#status-btn-wrap-header") &&
      !e.target.closest(".status-popup")
    ) {
      closeStatusPopup();
    }
  });
}

// Oyna boshqaruvi
function setupWindowControls() {
  // Sarlavha paneli sudrab tortish
  const titlebar = document.getElementById("titlebar");
  if (titlebar) {
    titlebar.addEventListener("mousedown", async (e) => {
      if (e.target.closest(".window-controls")) return;
      try {
        await Neutralino.window.drag();
      } catch (e) {}
    });

    titlebar.addEventListener("dblclick", async (e) => {
      if (e.target.closest(".window-controls")) return;
      await toggleMaximize();
    });
  }

  if (minimizeBtn) {
    minimizeBtn.addEventListener("click", async () => {
      try {
        await Neutralino.window.minimize();
      } catch (e) {}
    });
  }

  if (maximizeBtn) {
    maximizeBtn.addEventListener("click", toggleMaximize);
  }

  if (closeBtn) {
    closeBtn.addEventListener("click", async () => {
      try {
        await Neutralino.app.exit();
      } catch (e) {
        window.close();
      }
    });
  }

  // F11 to'liq ekranni yoqish/o'chirish
  let isFullScreen = true;
  document.addEventListener("keydown", async (e) => {
    if (e.key === "F11") {
      e.preventDefault();
      isFullScreen = !isFullScreen;
      try {
        if (isFullScreen) {
          await Neutralino.window.setFullScreen();
        } else {
          await Neutralino.window.exitFullScreen();
          await Neutralino.window.maximize();
        }
      } catch (err) {
        // Chrome rejimda — brauzer o'zi F11 ni boshqaradi
      }
    }
  });
}

async function toggleMaximize() {
  try {
    if (isMaximized) {
      await Neutralino.window.unmaximize();
      isMaximized = false;
    } else {
      await Neutralino.window.maximize();
      isMaximized = true;
    }
  } catch (e) {}
  updateMaximizeIcon();
}

function updateMaximizeIcon() {
  const maximizeIcon = document.querySelector(".maximize-icon");
  const unmaximizeIcon = document.querySelector(".unmaximize-icon");

  if (isMaximized) {
    if (maximizeIcon) maximizeIcon.style.display = "none";
    if (unmaximizeIcon) unmaximizeIcon.style.display = "inline";
  } else {
    if (maximizeIcon) maximizeIcon.style.display = "inline";
    if (unmaximizeIcon) unmaximizeIcon.style.display = "none";
  }
}

// Kirish/Chiqish
// Saqlangan sozlamalardan (user+branch+token) sessiyani tiklaydi.
// Allaqachon kirilgan bo'lsa (currentUser bor) — hech narsa qilmaydi.
// Token bo'lsa — qayta login so'ramasdan ichki ekranni ko'rsatadi.
// true qaytaradi (tiklandi) yoki false (token yo'q).
function restoreSessionFromSettings(s) {
  if (currentUser) return true; // allaqachon kirilgan
  if (s && s.user && s.branch && s.token) {
    currentUser = s.user;
    currentBranch = s.branch;
    currentToken = s.token;
    showMainContent();
    sendToBackend({ type: "set-branch", payload: currentBranch });
    setTimeout(() => connectSocket(), 1000);
    return true;
  }
  return false;
}

function showLoginScreen() {
  if (loginScreen) loginScreen.style.display = "flex";
  if (mainContent) mainContent.style.display = "none";
  if (refreshBtn) refreshBtn.style.display = "none";
  if (refreshBtnHeader) refreshBtnHeader.style.display = "none";
  // Login sahifasida titlebar har doim ko'rinsin
  const titlebar = document.getElementById("titlebar");
  if (titlebar) titlebar.classList.remove("collapsed");
}

function showMainContent() {
  if (loginScreen) loginScreen.style.display = "none";
  if (mainContent) mainContent.style.display = "flex";
  if (refreshBtn) refreshBtn.style.display = "flex";
  if (refreshBtnHeader) refreshBtnHeader.style.display = "flex";

  // Titlebar holatini header-section bilan sinxronlashtirish
  const titlebar = document.getElementById("titlebar");
  const headerSection = document.getElementById("header-section");
  if (titlebar && headerSection) {
    if (headerSection.classList.contains("collapsed")) {
      titlebar.classList.add("collapsed");
    } else {
      titlebar.classList.remove("collapsed");
    }
  }

  // Aktiv tab mazmunini ko'rinadigan qilish
  const activeTabBtn = document.querySelector(".tab-btn.active");
  const activeTabId = activeTabBtn ? activeTabBtn.dataset.tab : "sotuv";
  document
    .querySelectorAll(".tab-content")
    .forEach((c) => (c.style.display = "none"));
  const activeTabContent = document.getElementById(`tab-${activeTabId}`);
  if (activeTabContent) {
    activeTabContent.style.display = "flex";
  }

  if (userNameSpan && currentUser) {
    userNameSpan.textContent =
      currentUser.fullName || currentUser.username || "Sotuvchi";
  }
  if (branchNameSpan && currentBranch) {
    branchNameSpan.textContent = currentBranch.name || "Filial";
  }

  // Sotuv modulini ishga tushirish
  if (typeof SaleModule !== "undefined") {
    SaleModule.init();
    SaleModule.fetchPendingOrders();
  }
}

async function handleLogin(event) {
  event.preventDefault();

  const phoneInput = document.getElementById("login-phone");
  const passwordInput = document.getElementById("login-password");
  const loginBtn = document.getElementById("login-btn");
  const loginBtnIcon = document.getElementById("login-btn-icon");
  const loginBtnText = document.getElementById("login-btn-text");

  const identifier = phoneInput ? phoneInput.value.trim() : "";
  const password = passwordInput?.value.trim();

  if (!identifier || !password) {
    showToast("Login va parolni kiriting", "warning");
    return;
  }

  let serverUrl = currentSettings.socketUrl;

  if (!serverUrl) {
    showToast("Server URL sozlanmagan", "error");
    return;
  }

  serverUrl = serverUrl.trim().replace(/\/+$/, "");

  const setLoading = (loading) => {
    loginBtn.disabled = loading;
    if (loading) {
      loginBtnIcon.textContent = "hourglass_empty";
      loginBtnText.textContent = "Yuklanmoqda...";
      loginBtn.style.opacity = "0.7";
    } else {
      loginBtnIcon.textContent = "login";
      loginBtnText.textContent = "Kirish";
      loginBtn.style.opacity = "";
    }
  };

  setLoading(true);
  try {
    // Backend: POST /api/worker/login  Body: { phone, password }
    const response = await fetch(`${serverUrl}/api/worker/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: identifier, password }),
    });

    const contentType = response.headers.get("content-type");
    if (!contentType || !contentType.includes("application/json")) {
      throw new Error(`Server noto'g'ri javob qaytardi`);
    }

    const data = await response.json();

    if (!response.ok || data.success === false) {
      throw new Error(data.error || data.message || "Login xatosi");
    }

    // Backend javobi: { success, token, worker: { _id, id, fullName, phone, role, branchId, branch:{_id,id,name} } }
    const u = data.worker;
    if (!u) {
      throw new Error("Ma'lumotlar topilmadi");
    }

    // branch obyekt yoki branchId (string) bo'lishi mumkin
    let branch = u.branch;
    if (!branch || typeof branch === "string") {
      const bid = (typeof branch === "string" ? branch : u.branchId) || null;
      branch = bid ? { _id: bid, id: bid, name: "Filial" } : null;
    }
    if (!branch) {
      throw new Error("Sotuvchiga filial biriktirilmagan!");
    }

    // Adapter: app ichida _id va fullName ishlatiladi
    currentUser = { ...u, _id: u.id || u._id, fullName: u.fullName, username: u.phone };
    currentBranch = { ...branch, _id: branch.id || branch._id };
    currentToken = data.token;

    // Auth ma'lumotlarini backend settings.json ga saqlash
    try {
      const curSettings = await (await fetch(`${API_URL}/settings`)).json();
      await fetch(`${API_URL}/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...curSettings,
          user: currentUser,
          branch: currentBranch,
          token: data.token,
        }),
      });
    } catch (e) {
      console.error("Settings save error:", e);
    }

    // Filial ma'lumotlarini backendga yuborish
    sendToBackend({ type: "set-branch", payload: currentBranch });

    showToast(
      `Xush kelibsiz, ${currentUser.fullName || currentUser.username}!`,
      "success",
    );
    showMainContent();

    // Socketga ulanish
    setTimeout(() => connectSocket(), 1000);
  } catch (error) {
    console.error("Login error:", error);
    showToast(error.message, "error");
    setLoading(false);
  }
}

async function handleLogout() {
  const confirmed = await showCustomConfirm(
    "Tizimdan chiqsangiz, qayta kirish uchun login qilishingiz kerak.",
    "Tizimdan chiqish",
  );

  if (!confirmed) return;

  currentUser = null;
  currentBranch = null;
  currentToken = null;
  try {
    const curSettings = await (await fetch(`${API_URL}/settings`)).json();
    await fetch(`${API_URL}/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...curSettings,
        user: null,
        branch: null,
        token: null,
      }),
    });
  } catch (e) {
    console.error("Settings clear error:", e);
  }

  showToast("Tizimdan chiqdingiz", "info");
  showLoginScreen();

  // Formani tozalash
  const phoneInput = document.getElementById("login-phone");
  const passwordInput = document.getElementById("login-password");
  if (phoneInput) phoneInput.value = "";
  if (passwordInput) passwordInput.value = "";
}

async function refreshUserData() {
  if (!currentToken) {
    showToast("Token topilmadi", "warning");
    handleLogout();
    return;
  }

  let serverUrl = currentSettings.socketUrl;
  if (!serverUrl) {
    showToast("Server URL sozlanmagan", "error");
    return;
  }

  serverUrl = serverUrl.trim().replace(/\/+$/, "");

  try {
    showToast("Ma'lumotlar yangilanmoqda...", "info");

    const response = await fetch(`${serverUrl}/api/worker/me`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${currentToken}`,
        "Content-Type": "application/json",
      },
    });

    const data = await response.json();

    if (!response.ok) {
      if (response.status === 401) {
        showToast("Sessiya tugagan", "warning");
        handleLogout();
        return;
      }
      throw new Error(data.error || data.message || "Xato");
    }

    // Backend /api/worker/me: { success, worker: { id, fullName, phone, role, branch } }
    const w = data.worker;
    if (w && (w.id || w._id)) {
      currentUser = { ...w, _id: w.id || w._id, fullName: w.fullName, username: w.phone };
      let b = w.branch;
      if (b && typeof b === "object") {
        currentBranch = { ...b, _id: b.id || b._id };
      } else if (w.branchId) {
        currentBranch = { _id: w.branchId, id: w.branchId, name: (currentBranch && currentBranch.name) || "Filial" };
      }
    }

    // Backend settings.json ga yangilash
    try {
      const curSettings = await (await fetch(`${API_URL}/settings`)).json();
      await fetch(`${API_URL}/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...curSettings,
          user: currentUser,
          branch: currentBranch,
        }),
      });
    } catch (e) {
      console.error("Settings update error:", e);
    }

    if (userNameSpan)
      userNameSpan.textContent = currentUser.fullName || currentUser.username;
    if (branchNameSpan)
      branchNameSpan.textContent = currentBranch.name || "Filial";

    sendToBackend({ type: "set-branch", payload: currentBranch });

    showToast("Ma'lumotlar yangilandi", "success");
  } catch (error) {
    console.error("Refresh error:", error);
    showToast(`Xato: ${error.message}`, "error");
  }
}

// Sozlamalar
function updateSettingsUI() {
  if (socketUrlInput && currentSettings.socketUrl) {
    socketUrlInput.value = currentSettings.socketUrl;
  }
  if (autoPrintToggle) {
    autoPrintToggle.checked = currentSettings.autoPrint !== false;
  }
  if (printerModeSelect) {
    printerModeSelect.value = currentSettings.printerMode || "auto";
    const grp = document.getElementById("printer-name-group");
    if (grp) grp.style.display = printerModeSelect.value === "usb" ? "none" : "";
  }
  if (openDrawerToggle) {
    openDrawerToggle.checked = currentSettings.openDrawer !== false;
  }
  // Saqlangan printer nomini ro'yxatga qo'shib tanlaymiz va ro'yxatni so'raymiz
  if (printerNameSelect) {
    setPrinterNameOptions(
      currentSettings.printerName ? [currentSettings.printerName] : [],
      currentSettings.printerName || "",
    );
    sendToBackend({ type: "list-printers" });
  }
}

// Printer nomi dropdownini to'ldiradi
function setPrinterNameOptions(printers, selected) {
  if (!printerNameSelect) return;
  const opts = ['<option value="">— Avtomatik aniqlash —</option>'];
  (printers || []).forEach((p) => {
    const sel = p === selected ? " selected" : "";
    opts.push(`<option value="${p}"${sel}>${p}</option>`);
  });
  printerNameSelect.innerHTML = opts.join("");
  if (selected) printerNameSelect.value = selected;
}

// Printer funktsiyalari
function testConnection(event) {
  if (event) event.preventDefault();

  showToast("USB printer ulanishi tekshirilmoqda...", "info");
  sendToBackend({ type: "test-connection", payload: {} });
}

function testSaleCheck(event) {
  if (event) event.preventDefault();

  showToast("Test chek chop etilmoqda...", "info");

  const testData = {
    saleNumber: "TEST-" + Date.now(),
    branch: { name: "UFLEX POS - Test" },
    createdAt: new Date().toISOString(),
    items: [
      { productName: "Osh", quantity: 2, unitPrice: 25000, totalPrice: 50000 },
      { productName: "Somsa", quantity: 3, unitPrice: 7000, totalPrice: 21000 },
      { productName: "Choy", quantity: 2, unitPrice: 3000, totalPrice: 6000 },
    ],
    subtotal: 77000,
    discount: 10,
    discountType: "percent",
    tax: true,
    taxPercent: 12,
    taxAmount: 8316,
    total: 77616,
    paymentType: "mixed",
    paymentDetails: { cash: 50000, card: 27616 },
  };

  sendToBackend({ type: "print-sale-check", payload: testData });
}

// Test sahifasini chop etish (dedikatsiyalangan test cheki)
function testPrint(event) {
  if (event) event.preventDefault();
  showToast("Test chek chop etilmoqda...", "info");
  sendToBackend({ type: "test-print" });
}

// Pul yashigini sinash
function testDrawer(event) {
  if (event) event.preventDefault();
  showToast("Pul yashigi ochilmoqda...", "info");
  sendToBackend({ type: "open-drawer", payload: { pin: currentSettings.drawerPin || 0 } });
}

// Printer sozlamalarini saqlash (rejim, printer nomi, pul yashigi)
function savePrinterSettings(event) {
  if (event) event.preventDefault();
  const newSettings = {
    ...currentSettings,
    printerMode: printerModeSelect ? printerModeSelect.value : "auto",
    printerName: printerNameSelect ? printerNameSelect.value : "",
    openDrawer: openDrawerToggle ? openDrawerToggle.checked : true,
  };
  currentSettings = newSettings;
  sendToBackend({ type: "save-settings", payload: newSettings });
  showToast("Printer sozlamalari saqlandi ✓", "success");
}

// Server URL'ini normallashtiradi: protokol bo'lmasa https:// qo'shadi,
// oxiridagi '/' larni olib tashlaydi. (Lokal manzilga http:// qo'yiladi.)
function normalizeServerUrl(raw) {
  let url = String(raw || "").trim();
  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) {
    const isLocal = /^(localhost|127\.0\.0\.1|192\.168\.|10\.|0\.0\.0\.0)/i.test(url);
    url = (isLocal ? "http://" : "https://") + url;
  }
  return url.replace(/\/+$/, "");
}

// Server tirikligini /health endpoint orqali tekshiradi (5s timeout).
async function pingServer(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${url}/health`, { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch (_e) {
    return false;
  }
}

async function saveSocketSettings(event) {
  if (event) event.preventDefault();

  const url = normalizeServerUrl(socketUrlInput?.value);
  if (!url) {
    showToast("Server URL kiriting", "warning");
    return;
  }

  // Normallashtirilgan URL'ni inputga qaytarib ko'rsatamiz.
  if (socketUrlInput) socketUrlInput.value = url;

  const newSettings = { ...currentSettings, socketUrl: url };
  sendToBackend({ type: "save-settings", payload: newSettings });
  currentSettings = newSettings;

  // Saqlangach serverga ulanib ko'ramiz — foydalanuvchiga aniq holatni bildiramiz.
  showToast("Saqlandi. Server tekshirilmoqda...", "info");
  const ok = await pingServer(url);
  showToast(
    ok ? "Server ulandi ✓" : "Server javob bermadi — URL ni tekshiring",
    ok ? "success" : "error"
  );
}

function connectSocket(event) {
  if (event) event.preventDefault();

  const url =
    normalizeServerUrl(socketUrlInput?.value) || currentSettings.socketUrl;
  if (!url) {
    showToast("Server URL kiriting", "warning");
    return;
  }

  sendToBackend({ type: "connect-socket", payload: { url } });
}

// Status yangilanishlari
function updatePrinterStatus(status) {
  // Settings panel
  if (printerStatus) {
    const statusElement = printerStatus.querySelector("span:last-child");
    const dotElement = printerStatus.querySelector(".status-dot");
    printerStatus.className = "status";
    dotElement.className = "status-dot";
    switch (status) {
      case "connected":
        printerStatus.classList.add("status-connected");
        dotElement.classList.add("status-dot-connected");
        if (statusElement) statusElement.textContent = "Ulangan";
        break;
      case "disconnected":
        printerStatus.classList.add("status-disconnected");
        dotElement.classList.add("status-dot-disconnected");
        if (statusElement) statusElement.textContent = "Ulanmagan";
        break;
      case "error":
        printerStatus.classList.add("status-error");
        dotElement.classList.add("status-dot-error");
        if (statusElement) statusElement.textContent = "Xato";
        break;
    }
  }

  // Printer sozlamalari kartochkasidagi status
  if (printerStatusSettings) {
    const valEl = printerStatusSettings.querySelector("span:last-child");
    const dotEl = printerStatusSettings.querySelector(".status-dot");
    printerStatusSettings.className = "status";
    if (dotEl) dotEl.className = "status-dot";
    const map = {
      connected: ["status-connected", "status-dot-connected", "Ulangan"],
      connecting: ["status-connecting", "status-dot-connecting", "Ulanmoqda..."],
      disconnected: ["status-disconnected", "status-dot-disconnected", "Ulanmagan"],
      error: ["status-error", "status-dot-error", "Xato"],
    };
    const [cls, dotCls, text] = map[status] || map.disconnected;
    printerStatusSettings.classList.add(cls);
    if (dotEl) dotEl.classList.add(dotCls);
    if (valEl) valEl.textContent = text;
  }

  // Popup row
  const normalizedStatus = status === "error" ? "disconnected" : status;
  _statusPrinter = normalizedStatus;
  _applyStatusRow(
    document.getElementById("sp-printer-dot"),
    document.getElementById("sp-printer-val"),
    document.getElementById("sp-printer"),
    normalizedStatus,
    "Ulangan",
    "Ulanmoqda...",
    status === "error" ? "Xato" : "Ulanmagan",
  );
  _refreshStatusBtn();
}

function updateSocketStatus(status) {
  if (!socketStatus) return;

  const statusElement = socketStatus.querySelector("span:last-child");
  const dotElement = socketStatus.querySelector(".status-dot");

  socketStatus.className = "status";
  dotElement.className = "status-dot";

  switch (status) {
    case "connected":
      socketStatus.classList.add("status-connected");
      dotElement.classList.add("status-dot-connected");
      if (statusElement) statusElement.textContent = "Ulangan";
      break;
    case "connecting":
      socketStatus.classList.add("status-connecting");
      dotElement.classList.add("status-dot-connecting");
      if (statusElement) statusElement.textContent = "Ulanmoqda...";
      break;
    case "disconnected":
      socketStatus.classList.add("status-disconnected");
      dotElement.classList.add("status-dot-disconnected");
      if (statusElement) statusElement.textContent = "Ulanmagan";
      break;
    case "error":
      socketStatus.classList.add("status-error");
      dotElement.classList.add("status-dot-error");
      if (statusElement) statusElement.textContent = "Xato";
      break;
  }
}

// Hodisa tinglovchilari
function setupEventListeners() {
  if (loginForm) {
    loginForm.addEventListener("submit", handleLogin);
  }
  if (logoutBtn) {
    logoutBtn.addEventListener("click", handleLogout);
  }
  if (refreshBtn) {
    refreshBtn.addEventListener("click", handleRefresh);
  }
  if (refreshBtnHeader) {
    refreshBtnHeader.addEventListener("click", handleRefresh);
  }
  if (testConnectionBtn) {
    testConnectionBtn.addEventListener("click", testConnection);
  }
  if (testSaleCheckBtn) {
    testSaleCheckBtn.addEventListener("click", testSaleCheck);
  }
  if (savePrinterSettingsBtn) {
    savePrinterSettingsBtn.addEventListener("click", savePrinterSettings);
  }
  if (testPrintBtn) {
    testPrintBtn.addEventListener("click", testPrint);
  }
  if (testDrawerBtn) {
    testDrawerBtn.addEventListener("click", testDrawer);
  }
  if (refreshPrintersBtn) {
    refreshPrintersBtn.addEventListener("click", () => {
      showToast("Printerlar ro'yxati yangilanmoqda...", "info");
      sendToBackend({ type: "list-printers" });
    });
  }
  if (printerModeSelect) {
    printerModeSelect.addEventListener("change", () => {
      // USB rejimida Windows printer nomi kerak emas — maydonni yashiramiz
      const grp = document.getElementById("printer-name-group");
      if (grp) grp.style.display = printerModeSelect.value === "usb" ? "none" : "";
    });
  }
  if (saveSocketSettingsBtn) {
    saveSocketSettingsBtn.addEventListener("click", saveSocketSettings);
  }
  if (connectSocketBtn) {
    connectSocketBtn.addEventListener("click", connectSocket);
  }
  if (autoPrintToggle) {
    autoPrintToggle.addEventListener("change", (e) => {
      const newSettings = { ...currentSettings, autoPrint: e.target.checked };
      currentSettings = newSettings;
      sendToBackend({ type: "save-settings", payload: newSettings });
      showToast(
        e.target.checked
          ? "Avtomatik chek yoqildi"
          : "Avtomatik chek o'chirildi",
        "info",
      );
    });
  }

  // Tab navigatsiyasi
  setupTabNavigation();

  // Sarlavha yig'ish/yoyish
  setupHeaderToggle();

  // Forma yuborishni oldini olish
  document.addEventListener("submit", (e) => {
    e.preventDefault();
  });

  // Socket URL kiritishda Enter tugmasi
  if (socketUrlInput) {
    socketUrlInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        connectSocket();
      }
    });
  }
}

// Tab navigatsiyasi
function setupTabNavigation() {
  const tabBtns = document.querySelectorAll(".tab-btn");
  const tabContents = document.querySelectorAll(".tab-content");

  console.log(
    "Setting up tabs:",
    tabBtns.length,
    "buttons,",
    tabContents.length,
    "contents",
  );

  tabBtns.forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      const tabId = btn.dataset.tab;
      console.log("Tab clicked:", tabId);

      // Barcha tablardan aktiv holatni olib tashlash
      tabBtns.forEach((b) => b.classList.remove("active"));
      tabContents.forEach((c) => {
        c.classList.remove("active");
        c.style.display = "none";
      });

      // Bosilgan tabga aktiv holatni qo'shish
      btn.classList.add("active");
      const targetContent = document.getElementById(`tab-${tabId}`);
      if (targetContent) {
        targetContent.classList.add("active");
        targetContent.style.display = "flex";
        console.log("Activated tab:", tabId);
      } else {
        console.error("Tab content not found:", `tab-${tabId}`);
      }
    });
  });
}

// Sarlavha yig'ish/yoyish - sarlavha paneli bilan
function setupHeaderToggle() {
  const headerSection = document.getElementById("header-section");
  const headerToggle = document.getElementById("header-toggle");
  const titlebar = document.getElementById("titlebar");
  const mainContent = document.getElementById("main-content");

  if (!headerToggle || !headerSection) return;

  // Yig'ilgan holatni almashtirish funktsiyasi
  const toggleCollapsed = () => {
    headerSection.classList.toggle("collapsed");
    if (titlebar) titlebar.classList.toggle("collapsed");
    if (mainContent) mainContent.classList.toggle("fullscreen");
    headerToggle.classList.toggle("fullscreen-mode");
    const collapsed = headerSection.classList.contains("collapsed");
    localStorage.setItem("headerCollapsed", collapsed.toString());
  };

  // Saqlangan holatni tiklash
  const savedState = localStorage.getItem("headerCollapsed");
  const isCollapsed = savedState === null ? false : savedState === "true";
  if (isCollapsed) {
    headerSection.classList.add("collapsed");
    if (titlebar) titlebar.classList.add("collapsed");
    if (mainContent) mainContent.classList.add("fullscreen");
    headerToggle.classList.add("fullscreen-mode");
  }

  headerToggle.addEventListener("click", toggleCollapsed);
}

// Yangilash tugmasini bosishni qayta ishlash
let _refreshRunning = false;
async function handleRefresh() {
  if (typeof SaleModule === "undefined" || _refreshRunning) return;
  _refreshRunning = true;

  // Ikkala tugmani ham disable + spin
  const btns = [refreshBtn, refreshBtnHeader].filter(Boolean);
  btns.forEach((btn) => {
    btn.disabled = true;
    const ic = btn.querySelector(".material-icons");
    if (ic) ic.classList.add("spin");
  });

  try {
    await Promise.all([
      SaleModule.refresh(), // sotuv: kategoriyalar va mahsulotlar
      SaleModule.fetchPendingOrders(),
      SaleModule.fetchSaleHistory(1), // order tarix (1-sahifa)
    ]);
    showToast("Barcha ma'lumotlar yangilandi", "success");
  } catch (err) {
    console.error("Refresh error:", err);
    showToast("Yangilashda xatolik yuz berdi", "error");
  } finally {
    btns.forEach((btn) => {
      btn.disabled = false;
      const ic = btn.querySelector(".material-icons");
      if (ic) ic.classList.remove("spin");
    });
    _refreshRunning = false;
  }
}

// Sotuv modulini yangilash
function refreshSale() {
  if (typeof SaleModule !== "undefined") {
    SaleModule.refresh();
    showToast("Mahsulotlar yangilandi", "success");
  }
}

// Toast bildirishnomalar
function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return null;

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `<span class="toast-message">${message}</span>`;

  container.appendChild(toast);

  const hide = () => {
    toast.classList.add("toast-hiding");
    toast.addEventListener("animationend", () => toast.remove(), {
      once: true,
    });
  };

  setTimeout(hide, 3000);

  return toast;
}

// O'zbek telefon formati: +998 (XX) XXX-XX-XX
function formatUzbekPhone(e) {
  const input = e.target;
  let raw = input.value.replace(/\D/g, "");

  if (!raw.startsWith("998")) {
    raw = "998" + raw;
  }
  if (raw.startsWith("998998")) {
    raw = raw.slice(3);
  }
  raw = raw.slice(0, 12);

  const op = raw.slice(3, 5);
  const p1 = raw.slice(5, 8);
  const p2 = raw.slice(8, 10);
  const p3 = raw.slice(10, 12);

  let result = "+998";
  if (op) result += " (" + op;
  if (raw.length >= 5) result += ")";
  if (p1) result += " " + p1;
  if (p2) result += "-" + p2;
  if (p3) result += "-" + p3;

  input.value = result;
}

function extractPhone(formatted) {
  // 998901234567 kabi raqamlarni qaytaradi
  return formatted.replace(/\D/g, "");
}

// Maxsus tasdiqlash dialogi
function showCustomConfirm(message, title = "Tasdiqlash") {
  return new Promise((resolve) => {
    const overlay = document.getElementById("custom-confirm");
    const titleEl = document.getElementById("confirm-title");
    const messageEl = document.getElementById("confirm-message");
    const okBtn = document.getElementById("confirm-ok");
    const cancelBtn = document.getElementById("confirm-cancel");

    if (!overlay || !titleEl || !messageEl || !okBtn || !cancelBtn) {
      resolve(confirm(message));
      return;
    }

    titleEl.textContent = title;
    messageEl.textContent = message;
    overlay.style.display = "flex";

    const handleOk = () => {
      overlay.style.display = "none";
      cleanup();
      resolve(true);
    };

    const handleCancel = () => {
      overlay.style.display = "none";
      cleanup();
      resolve(false);
    };

    const handleOverlayClick = (e) => {
      if (e.target === overlay) handleCancel();
    };

    const handleEscape = (e) => {
      if (e.key === "Escape") handleCancel();
    };

    const cleanup = () => {
      okBtn.removeEventListener("click", handleOk);
      cancelBtn.removeEventListener("click", handleCancel);
      overlay.removeEventListener("click", handleOverlayClick);
      document.removeEventListener("keydown", handleEscape);
    };

    okBtn.addEventListener("click", handleOk);
    cancelBtn.addEventListener("click", handleCancel);
    overlay.addEventListener("click", handleOverlayClick);
    document.addEventListener("keydown", handleEscape);
  });
}
