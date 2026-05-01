const fs = require("fs");
const path = require("path");

const settingsFile = path.join(__dirname, "settings.json");
const DEFAULT_SETTINGS = {
  printerIp: "192.168.123.100",
  socketUrl: "https://pos-system-uflex.up.railway.app",
  language: "uz",
  autoPrint: true,
  user: null,
  branch: null,
  token: null,
};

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
    console.log("Saving settings:", newSettings);
    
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
