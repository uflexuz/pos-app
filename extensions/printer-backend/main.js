const express = require("express");
const cors = require("cors");
const http = require("http");
const WebSocket = require("ws");
const printer = require("./printer");
const settings = require("./settings");
const socketManager = require("./socketManager");

const app = express();
const PORT = 45123; // Local port for communication with Neutralino

// XAVFSIZLIK: bu lokal servis token va sozlamalarni qaytaradi.
// Faqat lokal (localhost/127.0.0.1) manbalarga ruxsat beramiz — aks holda
// kassir ochgan istalgan veb-sayt 127.0.0.1:45123 dan tokenni o'qiy olardi.
const LOCALHOST_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;
app.use(
  cors({
    origin(origin, cb) {
      // origin yo'q (native/same-origin so'rovlar) yoki localhost bo'lsa — ruxsat
      if (!origin || LOCALHOST_ORIGIN.test(origin)) return cb(null, true);
      cb(new Error("CORS: faqat lokal manbalarga ruxsat etiladi"));
    },
  })
);
app.use(express.json());

// WebSocket server for real-time communication with UI
const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: "/ws" });

let uiConnection = null;
let currentPrinterStatus = "disconnected";
let currentSocketStatus = "disconnected";

wss.on("connection", (ws) => {
  console.log("UI connected via WebSocket");
  uiConnection = ws;

  // Send actual current status (not hardcoded disconnected)
  sendToUI({
    type: "printer-status",
    data: { status: currentPrinterStatus }
  });
  sendToUI({
    type: "socket-status",
    data: { status: currentSocketStatus }
  });

  ws.on("message", (message) => {
    try {
      const data = JSON.parse(message);
      handleUIMessage(data);
    } catch (error) {
      console.error("Error parsing WebSocket message:", error);
    }
  });

  ws.on("close", () => {
    console.log("UI disconnected");
    uiConnection = null;
  });
});

function sendToUI(data) {
  if (uiConnection && uiConnection.readyState === WebSocket.OPEN) {
    uiConnection.send(JSON.stringify(data));
  }
}

// --- Exponential backoff helper ---
// attempt 0→1s, 1→2s, 2→4s, 3→8s, 4→16s, 5+→30s + ±20% jitter
function backoffDelay(attempt, base = 1000, cap = 30000) {
  const exp = Math.min(base * Math.pow(2, attempt), cap);
  return Math.round(exp * (0.8 + Math.random() * 0.4)); // ±20% jitter
}

// --- Printer retry loop ---
let _printerRetryTimer = null;
let _printerRetryAttempt = 0;

function startPrinterRetry() {
  if (_printerRetryTimer) return;

  const delay = backoffDelay(_printerRetryAttempt);

  _printerRetryTimer = setTimeout(async function attempt() {
    _printerRetryTimer = null;
    if (currentPrinterStatus === "connected") return;

    try {
      await printer.testConnection();
      _printerRetryAttempt = 0;
      setPrinterStatus("connected");
    } catch {
      _printerRetryAttempt++;
      const nextDelay = backoffDelay(_printerRetryAttempt);
      console.log(`Printer retry #${_printerRetryAttempt}, next in ${nextDelay}ms`);
      _printerRetryTimer = setTimeout(attempt, nextDelay);
    }
  }, delay);
}

function stopPrinterRetry() {
  clearTimeout(_printerRetryTimer);
  _printerRetryTimer = null;
  _printerRetryAttempt = 0;
}

function setPrinterStatus(status, details) {
  if (currentPrinterStatus === status) return; // no-op if unchanged
  currentPrinterStatus = status;
  sendToUI({ type: "printer-status", data: { status, details } });
  if (status === "connected") {
    stopPrinterRetry();
  } else {
    startPrinterRetry();
  }
}

function setSocketStatus(status, details) {
  if (currentSocketStatus === status) return; // no-op if unchanged
  currentSocketStatus = status;
  sendToUI({ type: "socket-status", data: { status, details } });
}

async function handleUIMessage(message) {
  const { type, payload } = message;
  
  switch (type) {
    case "get-settings":
      sendToUI({ type: "settings", data: settings.getSettings() });
      break;

    case "save-settings":
      const saveResult = settings.saveSettings(payload);
      sendToUI({ 
        type: "save-settings-result", 
        data: { success: saveResult } 
      });
      break;

    case "test-connection":
      try {
        await printer.testConnection();
        sendToUI({ type: "test-connection-result", data: { success: true } });
        setPrinterStatus("connected");
      } catch (error) {
        sendToUI({ type: "test-connection-result", data: { success: false, error: error.message } });
        setPrinterStatus("error", error.message);
      }
      break;

    case "connect-printer":
      try {
        await printer.testConnection();
        sendToUI({ type: "connect-printer-result", data: { success: true } });
        setPrinterStatus("connected");
      } catch (error) {
        sendToUI({ type: "connect-printer-result", data: { success: false, error: error.message } });
        setPrinterStatus("error", error.message);
      }
      break;

    case "connect-socket":
      try {
        const currentSettings = settings.getSettings();
        settings.saveSettings({ ...currentSettings, socketUrl: payload.url });
        socketManager.connect(payload.url, (status, details) => {
          setSocketStatus(status, details);
        });
        sendToUI({ 
          type: "connect-socket-result", 
          data: { success: true } 
        });
      } catch (error) {
        sendToUI({ 
          type: "connect-socket-result", 
          data: { success: false, error: error.message } 
        });
      }
      break;

    case "print-sale-check":
      try {
        await printer.printSaleCheck(payload);
        sendToUI({
          type: "print-sale-check-result",
          data: { success: true }
        });
      } catch (error) {
        sendToUI({
          type: "print-sale-check-result",
          data: { success: false, error: error.message }
        });
      }
      break;

    case "test-print":
      try {
        await printer.printTestPage();
        sendToUI({ type: "test-print-result", data: { success: true } });
        setPrinterStatus("connected");
      } catch (error) {
        sendToUI({ type: "test-print-result", data: { success: false, error: error.message } });
        setPrinterStatus("error", error.message);
      }
      break;

    case "list-printers":
      try {
        const printers = await printer.listWindowsPrinters();
        const auto = await printer.autoDetectWindowsPrinter();
        sendToUI({ type: "list-printers-result", data: { printers, auto } });
      } catch (error) {
        sendToUI({ type: "list-printers-result", data: { printers: [], auto: null, error: error.message } });
      }
      break;

    case "set-branch":
      socketManager.setBranch(payload);
      break;

    case "open-drawer":
      try {
        await printer.openDrawerOnly(payload?.pin);
        sendToUI({ type: "open-drawer-result", data: { success: true } });
      } catch (error) {
        sendToUI({ type: "open-drawer-result", data: { success: false, error: error.message } });
      }
      break;

    case "list-usb":
      sendToUI({ type: "list-usb-result", data: { devices: printer.listUsbDevices() } });
      break;

    default:
      console.log("Unknown message type:", type);
  }
}

// REST API endpoints (alternative to WebSocket)
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: Date.now() });
});

app.get("/api/settings", (req, res) => {
  res.json(settings.getSettings());
});

app.post("/api/settings", (req, res) => {
  const result = settings.saveSettings(req.body);
  res.json({ success: result });
});

app.post("/api/printer/test", async (req, res) => {
  try {
    await printer.testConnection();
    res.json({ success: true });
  } catch (error) {
    res.json({ success: false, error: error.message });
  }
});

app.post("/api/printer/print-sale", async (req, res) => {
  try {
    await printer.printSaleCheck(req.body);
    res.json({ success: true });
  } catch (error) {
    res.json({ success: false, error: error.message });
  }
});

// Pul yashigini ochish (test/qo'lda). Body: { pin: 0 | 5 }
app.post("/api/printer/open-drawer", async (req, res) => {
  try {
    await printer.openDrawerOnly(req.body?.pin);
    res.json({ success: true });
  } catch (error) {
    res.json({ success: false, error: error.message });
  }
});

// Diagnostika: ulangan USB qurilmalar ro'yxati (VID:PID)
app.get("/api/printer/usb-devices", (req, res) => {
  res.json({ devices: printer.listUsbDevices() });
});

// Test sahifasini chop etish — printer fizik ishlayotganini tekshirish.
app.post("/api/printer/test-print", async (req, res) => {
  try {
    await printer.printTestPage();
    res.json({ success: true });
  } catch (error) {
    res.json({ success: false, error: error.message });
  }
});

// O'rnatilgan Windows printerlar ro'yxati + avtomatik aniqlangan termal printer.
app.get("/api/printer/printers", async (req, res) => {
  try {
    const printers = await printer.listWindowsPrinters();
    const auto = await printer.autoDetectWindowsPrinter();
    res.json({ printers, auto });
  } catch (error) {
    res.json({ printers: [], auto: null, error: error.message });
  }
});

// Start server
server.listen(PORT, "127.0.0.1", () => {
  console.log(`UFLEX POS Printer Backend running on http://127.0.0.1:${PORT}`);
  
  // Auto-initialize
  setTimeout(() => {
    const savedSettings = settings.getSettings();

    // Auto-connect to USB printer (retry loop handles reconnection)
    setPrinterStatus("connecting");
    printer.testConnection()
      .then(() => setPrinterStatus("connected"))
      .catch(() => setPrinterStatus("disconnected")); // retry loop starts automatically

    // Auto-connect to socket
    if (savedSettings.socketUrl) {
      socketManager.connect(savedSettings.socketUrl, (status, details) => {
        setSocketStatus(status, details);
      });
    }

    // Yangi sotuv xabari UI ga yuborish + avtomatik chek
    socketManager.setNewSaleCallback((saleData) => {
      sendToUI({ type: "new-sale-notification", data: saleData });

      // Faqat yangi (completed) sotuvlarda va sozlamada yoqilgan bo'lsa avtomatik chop etish
      const s = settings.getSettings();
      const isCompleted = !saleData.status || saleData.status === "completed";
      const sameBranch = !s.branch || !saleData.branch
        || (s.branch._id && (s.branch._id === (saleData.branch._id || saleData.branch)));

      if (s.autoPrint && isCompleted && sameBranch) {
        if (saleData.printReceipt === false) {
          console.log("Chek o'chirilgan (printReceipt=false), chop etilmaydi:", saleData.saleNumber);
          sendToUI({ type: "auto-print-result", data: { success: true, skipped: true, saleNumber: saleData.saleNumber } });
          return;
        }
        console.log("Auto-printing sale check:", saleData.saleNumber);
        printer.printSaleCheck(saleData)
          .then(() => sendToUI({ type: "auto-print-result", data: { success: true, saleNumber: saleData.saleNumber } }))
          .catch((err) => {
            console.error("Auto-print failed:", err.message);
            sendToUI({ type: "auto-print-result", data: { success: false, error: err.message, saleNumber: saleData.saleNumber } });
          });
      }
    });
  }, 2000);
});

// Handle process termination
process.on("SIGTERM", () => {
  console.log("Shutting down...");
  socketManager.disconnect();
  server.close();
  process.exit(0);
});

process.on("SIGINT", () => {
  console.log("Shutting down...");
  socketManager.disconnect();
  server.close();
  process.exit(0);
});
