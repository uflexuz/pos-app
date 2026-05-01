const io = require("socket.io-client");

let socket = null;
let currentBranch = null;
let statusCallback = null;
let saleCallback = null;
let newSaleNotifyCallback = null;

function connect(socketUrl, onStatusChange, onNewSale) {
  try {
    // Normalize URL
    let url = (socketUrl || "http://localhost:8080").toString().trim();
    url = url.replace(/\/+$/, '');

    console.log(`Connecting to socket: ${url}`);
    
    statusCallback = onStatusChange;
    saleCallback = onNewSale;
    
    if (statusCallback) {
      statusCallback("connecting", `Serverga ulanmoqda... (${url})`);
    }

    // Disconnect existing socket
    if (socket) {
      socket.disconnect();
    }

    const baseOptions = {
      timeout: 5000,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,      // boshlang'ich: 1s
      reconnectionDelayMax: 30000,  // maksimum: 30s
      randomizationFactor: 0.3,     // ±30% jitter
    };

    // Try websocket first
    try {
      socket = io(url, { ...baseOptions, transports: ["websocket"] });
    } catch (err) {
      console.warn("Websocket-only connect failed, falling back to polling:", err);
      socket = io(url, { ...baseOptions, transports: ["polling"] });
    }

    socket.on("connect", () => {
      console.log("Socket connected successfully! id=", socket.id);
      if (statusCallback) {
        statusCallback("connected", `Serverga ulandi (id=${socket.id})`);
      }
    });

    socket.on("disconnect", (reason) => {
      console.log("Socket disconnected, reason:", reason);
      if (statusCallback) {
        statusCallback("disconnected", `Serverdan uzildi: ${reason}`);
      }
    });

    socket.on("connect_error", (error) => {
      console.error("Socket connect_error:", error);
      const details = error && error.message ? `${error.message}` : JSON.stringify(error);
      if (statusCallback) {
        statusCallback("error", `Ulanishda xato: ${details}`);
      }
    });

    socket.on("reconnect", (attemptNumber) => {
      console.log(`Socket reconnected after ${attemptNumber} attempts`);
      if (statusCallback) {
        statusCallback("connected", `${attemptNumber} urinishdan keyin qayta ulandi`);
      }
    });

    socket.on("reconnect_attempt", (attemptNumber) => {
      console.log(`Socket reconnection attempt ${attemptNumber}/3`);
      if (statusCallback) {
        statusCallback("connecting", `Qayta ulanish urinishi ${attemptNumber}/3`);
      }
    });

    socket.on("reconnect_error", (error) => {
      console.error("Socket reconnection error:", error);
      if (statusCallback) {
        statusCallback("error", `Qayta ulanish xatosi: ${error && error.message ? error.message : JSON.stringify(error)}`);
      }
    });


    // new_sale event — UI ga xabar berish (chek chiqarmaydi)
    socket.on("new_sale", (data) => {
      console.log("Received new_sale event:", data);
      if (newSaleNotifyCallback) newSaleNotifyCallback(data);
    });

    // sale_status_changed event — UI ga xabar berish
    socket.on("sale_status_changed", (data) => {
      console.log("Received sale_status_changed event:", data?.saleNumber, data?.status);
      if (newSaleNotifyCallback) newSaleNotifyCallback(data);
    });

    // reprint_sale event (qo'lda chek chiqarish)
    socket.on("reprint_sale", (data) => {
      console.log("Received reprint_sale event:", data);
      handleSaleEvent(data);
    });

    return socket;
  } catch (error) {
    console.error("Error connecting to socket:", error);
    if (statusCallback) {
      statusCallback("error", `Ulanish xatosi: ${error.message}`);
    }
    throw error;
  }
}

function handleSaleEvent(data) {
  if (!currentBranch) {
    console.log("No branch set, skipping print");
    return;
  }

  const saleBranchId = data.branch?._id || data.branch;
  
  console.log("User branch ID:", currentBranch._id);
  console.log("Sale branch ID:", saleBranchId);
  
  if (currentBranch._id === saleBranchId) {
    console.log("Branch matched! Printing check...");
    if (saleCallback) {
      saleCallback(data);
    }
  } else {
    console.log("Branch mismatch. Skipping print.");
  }
}

function setBranch(branch) {
  currentBranch = branch;
  console.log("Branch set:", branch);
}

function disconnect() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

function getSocket() {
  return socket;
}

function setNewSaleCallback(cb) {
  newSaleNotifyCallback = cb;
}

module.exports = {
  connect,
  disconnect,
  setBranch,
  getSocket,
  setNewSaleCallback,
};
