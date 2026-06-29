const fs = require("fs");
const path = require("path");

const settingsFile = path.join(__dirname, "settings.json");
const DEFAULT_SETTINGS = {
  printerIp: "192.168.123.100",
  socketUrl: "https://pos-system-backend-production-f743.up.railway.app",
  language: "uz",
  autoPrint: true,
  // Chop etish usuli: "auto" = avval Windows spooler (vendor drayver), bo'lmasa USB;
  // "windows" = faqat Windows printer navbati (printerName); "usb" = faqat escpos-usb.
  printerMode: "auto",
  // Windows printer nomi (masalan "XP-80C" yoki "POS-80"). Bo'sh bo'lsa avtomatik aniqlanadi.
  printerName: "",
  // Pul yashigi (cash drawer): true = naqd/aralash to'lovda ochiladi,
  // "always" = har doim, false = umuman ochilmaydi. drawerPin: 0 (Pin2) yoki 5 (Pin5).
  openDrawer: true,
  drawerPin: 0,
  user: null,
  branch: null,
  token: null,
};

// Loglarda maxfiy maydonlarni yashiradi (token logfaylga tushmasligi uchun).
function redactSensitive(obj) {
  if (!obj || typeof obj !== "object") return obj;
  const clone = { ...obj };
  if ("token" in clone) clone.token = clone.token ? "***" : null;
  return clone;
}

function getSettings() {
  try {
    if (!fs.existsSync(settingsFile)) {
      console.log("Settings file not found, using default settings");
      saveSettings(DEFAULT_SETTINGS);
      return DEFAULT_SETTINGS;
    }

    const settingsData = fs.readFileSync(settingsFile, "utf8");
    console.log("Reading settings from file:", settingsFile);

    const settings = JSON.parse(settingsData);

    const mergedSettings = {
      ...DEFAULT_SETTINGS,
      ...settings,
    };

    return mergedSettings;
  } catch (error) {
    console.error("Error reading settings:", error);
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(newSettings) {
  try {
    console.log("Saving settings:", redactSensitive(newSettings));

    if (!newSettings || typeof newSettings !== 'object') {
      console.error("Invalid settings format:", newSettings);
      return false;
    }
    
    fs.writeFileSync(settingsFile, JSON.stringify(newSettings, null, 2));
    console.log("Settings saved successfully to:", settingsFile);
    return true;
  } catch (error) {
    console.error("Error saving settings:", error.message);
    return false;
  }
}

module.exports = { getSettings, saveSettings };
