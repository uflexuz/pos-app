const net = require("net");
const escpos = require("escpos");
escpos.Network = require("escpos-network");
const settings = require("./settings");
const moment = require("moment");
const path = require("path");
const fs = require("fs");

// Функция форматирования чисел
function formatNumber(num) {
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

// Функция для выравнивания текста (space-between)
function formatLineSpaceBetween(leftText, rightText, totalWidth = 46) {
  function truncateText(text, maxLength) {
    if (text.length <= maxLength) {
      return text;
    }
    return text.substring(0, maxLength - 3) + "...";
  }

  let finalRightText =
    rightText.length > 40 ? rightText.substring(0, 40) : rightText;

  let availableLeft = totalWidth - finalRightText.length - 1;
  let finalLeftText = leftText;
  if (finalLeftText.length > availableLeft) {
    finalLeftText = truncateText(leftText, availableLeft);
  }

  const spacesNeeded =
    totalWidth - finalLeftText.length - finalRightText.length;
  if (spacesNeeded <= 0) {
    return finalLeftText + " " + finalRightText;
  }
  return finalLeftText + " ".repeat(spacesNeeded) + finalRightText;
}

// Функция для печати логотипа
async function printLogo(printer) {
  try {
    const sharp = require("sharp");
    const getPixels = require("get-pixels");

    // Path to logo
    let logoPath = path.join(__dirname, "assets", "hadya_circle.png");

    // Check in parent directory too
    if (!fs.existsSync(logoPath)) {
      logoPath = path.join(
        __dirname,
        "..",
        "..",
        "resources",
        "icons",
        "hadya_circle.png",
      );
    }

    console.log("Logo path:", logoPath);
    console.log("File exists:", fs.existsSync(logoPath));

    if (fs.existsSync(logoPath)) {
      console.log("Loading logo from:", logoPath);

      try {
        const imageBuffer = await sharp(logoPath)
          .resize(200, null, {
            withoutEnlargement: true,
            kernel: sharp.kernel.mitchell,
            fastShrinkOnLoad: false,
          })
          .greyscale()
          .gamma(1)
          .normalise()
          .sharpen({ sigma: 2 })
          .threshold(180)
          .png({
            quality: 100,
            compressionLevel: 0,
            progressive: false,
            force: true,
          })
          .toBuffer();

        console.log(
          "Sharp processed image successfully, buffer size:",
          imageBuffer.length,
        );

        const pixels = await new Promise((resolve, reject) => {
          getPixels(imageBuffer, "image/png", (err, pixels) => {
            if (err) {
              reject(err);
            } else {
              resolve(pixels);
            }
          });
        });

        const Image = require("escpos/image");
        const image = new Image(pixels);

        try {
          printer.align("ct");
          try {
            printer.raster(image, "dhdw");
            console.log("Logo printed with raster double density");
          } catch (rasterError) {
            printer.image(image, "d24");
            console.log("Logo printed with 24-dot density");
          }
          printer.text("");
        } catch (printError) {
          console.error("Error printing image:", printError.message);
          printer.align("ct").style("b");
          printer.text("HADYA CAFE");
        }
      } catch (imageError) {
        console.error("Error processing image:", imageError.message);
        printer.align("ct").style("b");
        printer.text("HADYA CAFE");
        printer.text("");
      }
    } else {
      console.log("Logo file not found at:", logoPath);
      printer.align("ct").style("b");
      printer.text("HADYA CAFE");
      printer.text("");
    }
  } catch (error) {
    console.error("Error loading logo:", error);
    printer.align("ct").style("b");
    printer.text("HADYA CAFE");
    printer.text("");
  }
}

// Подключение к принтеру
function connectToPrinter() {
  return new Promise((resolve, reject) => {
    try {
      const printerSettings = settings.getSettings();
      const ip = printerSettings.printerIp;

      if (!ip) {
        return reject(new Error("IP-адрес принтера не указан в настройках"));
      }

      console.log(`Connecting to printer at: ${ip}:9100`);

      const device = new escpos.Network(ip, 9100);
      const timeout = setTimeout(() => {
        reject(new Error("Таймаут подключения к принтеру"));
      }, 10000);

      device.open(function (err) {
        clearTimeout(timeout);
        if (err) {
          reject(new Error(`Ошибка подключения к принтеру: ${err.message}`));
        } else {
          resolve(device);
        }
      });
    } catch (error) {
      reject(new Error(`Общая ошибка подключения: ${error.message}`));
    }
  });
}

// Тестирование подключения к принтеру (raw TCP — надёжнее escpos)
function testConnection(ip) {
  return new Promise((resolve, reject) => {
    const testIp = ip || settings.getSettings().printerIp;
    if (!testIp) {
      return reject(new Error("Printer IP kiritilmagan"));
    }

    let done = false;
    const socket = new net.Socket();

    const finish = (err) => {
      if (done) return;
      done = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(true);
    };

    socket.setTimeout(5000);
    socket.connect(9100, testIp, () => finish(null));
    socket.on("timeout", () => finish(new Error("Ulanish vaqti tugadi")));
    socket.on("error", (err) => finish(err));
  });
}

// Печать чека для продажи
function printSaleCheck(data) {
  return new Promise(async (resolve, reject) => {
    try {
      const device = await connectToPrinter();
      const printer = new escpos.Printer(device);

      const saleNumber = data.saleNumber || "N/A";
      const branchName = data.branch?.name || "HADYA CAFE";
      const createdDate = data.createdAt
        ? moment(data.createdAt).format("DD-MM-YYYY HH:mm:ss")
        : moment().format("DD-MM-YYYY HH:mm:ss");

      const items = (data.items || []).map((item) => ({
        name: item.productName || item.product?.name || "Mahsulot",
        quantity: item.quantity || 1,
        unitPrice: item.unitPrice || 0,
        totalPrice: item.totalPrice || 0,
      }));

      const subtotal = data.subtotal || 0;
      const discount = data.discount || 0;
      const discountType = data.discountType || "amount";
      const tax = data.tax || false;
      const taxAmount = data.taxAmount || 0;
      const taxPercent = data.taxPercent || 12;
      const total = data.total || 0;
      const paymentType = data.paymentType || "cash";
      const paymentDetails = data.paymentDetails || {};

      await printLogo(printer);

      printer.align("ct").style("b");
      printer.text(`${branchName} #${saleNumber.slice(-4)}`);
      printer.text(`${createdDate}`);
      printer.drawLine();

      printer.align("lt");
      printer.text("MAHSULOTLAR:");
      printer.text("");

      items.forEach((item, index) => {
        const productLine = formatLineSpaceBetween(
          `${index + 1}. ${item.name}`,
          `${item.quantity}x`,
        );
        printer.text(productLine);

        const priceLine = formatLineSpaceBetween(
          `${formatNumber(item.unitPrice)} so'm`,
          `${formatNumber(item.totalPrice)} so'm`,
        );
        printer.text(priceLine);
      });

      printer.text("");
      printer.drawLine();

      const subtotalLine = formatLineSpaceBetween(
        "Jami:",
        `${formatNumber(subtotal)} so'm`,
      );
      printer.text(subtotalLine);

      if (discount > 0) {
        const discountValue =
          discountType === "percent"
            ? `${discount}%`
            : `${formatNumber(discount)} so'm`;
        const discountLine = formatLineSpaceBetween(
          `Chegirma (${discountValue}):`,
          `-${formatNumber(
            discountType === "percent" ? (subtotal * discount) / 100 : discount,
          )} so'm`,
        );
        printer.text(discountLine);
      }

      if (tax && taxAmount > 0) {
        const taxLine = formatLineSpaceBetween(
          `Xizmat haqi (${taxPercent}%):`,
          `+${formatNumber(taxAmount)} so'm`,
        );
        printer.text(taxLine);
      }

      printer.drawLine();

      printer.align("ct");
      printer.raw(Buffer.from([0x1b, 0x21, 0x30]));
      printer.text("JAMI TO'LOV:");
      printer.text(`${formatNumber(total)} so'm`);
      printer.raw(Buffer.from([0x1b, 0x21, 0x00]));

      printer.drawLine();

      printer.align("lt");
      let paymentTypeText = "";
      switch (paymentType) {
        case "cash":
          paymentTypeText = "Naqd pul";
          break;
        case "card":
          paymentTypeText = "Plastik karta";
          break;
        case "credit":
          paymentTypeText = "Nasiya";
          break;
        case "mixed":
          paymentTypeText = "Aralash to'lov";
          break;
        default:
          paymentTypeText = "Naqd pul";
      }

      printer.text(`To'lov turi: ${paymentTypeText}`);

      if (paymentType === "mixed") {
        if (paymentDetails.cash > 0) {
          const cashLine = formatLineSpaceBetween(
            "Naqd:",
            `${formatNumber(paymentDetails.cash)} so'm`,
          );
          printer.text(cashLine);
        }
        if (paymentDetails.card > 0) {
          const cardLine = formatLineSpaceBetween(
            "Karta:",
            `${formatNumber(paymentDetails.card)} so'm`,
          );
          printer.text(cardLine);
        }
        if (paymentDetails.credit > 0) {
          const creditLine = formatLineSpaceBetween(
            "Nasiya:",
            `${formatNumber(paymentDetails.credit)} so'm`,
          );
          printer.text(creditLine);
        }
      }

      printer.drawLine();
      printer.align("ct");

      // QR code - Telegram chat link (raw ESC/POS commands)
      try {
        const qrData = "https://t.me/hadya_cafe_chat";
        const qrLen = qrData.length + 3;
        printer.raw(
          Buffer.from([0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]),
        ); // QR model 2
        printer.raw(
          Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06]),
        ); // QR size 6
        printer.raw(
          Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x30]),
        ); // Error correction L
        const storeHeader = Buffer.from([
          0x1d,
          0x28,
          0x6b,
          qrLen & 0xff,
          (qrLen >> 8) & 0xff,
          0x31,
          0x50,
          0x30,
        ]);
        const storeData = Buffer.from(qrData, "ascii");
        printer.raw(Buffer.concat([storeHeader, storeData])); // Store QR data
        printer.raw(
          Buffer.from([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]),
        ); // Print QR
      } catch (qrErr) {
        console.error("QR code print error:", qrErr.message);
        printer.text("t.me/hadya_cafe_chat");
      }
      printer.drawLine();
      printer.align("ct");
      printer.text("Hadya Kafe - Shirinliklar va Tortlar");
      printer.text("Buyurtma: To'y va Tadbirlar");
      printer.text("RMK: +998 94 079 0101");
      printer.text("Qizil ko'prik: +998 88 517 33 33");
      printer.raw(Buffer.from([0x1b, 0x21, 0x01]));
      printer.text("");
      printer.text("UFLEX. Telegram: @u_flex");
      printer.text("IT - xizmatlar va dasturiy ta'minot\n\n");
      printer.raw(Buffer.from([0x1b, 0x21, 0x00]));

      // Звуковой сигнал
      printer.raw(Buffer.from([0x07]));
      printer.raw(Buffer.from([0x1b, 0x42, 0x02, 0x03]));

      printer.cut().close(() => {
        console.log("Sale check printed successfully");
        resolve(true);
      });
    } catch (error) {
      console.error("Error printing sale check:", error);
      reject(error);
    }
  });
}

module.exports = {
  connectToPrinter,
  printSaleCheck,
  testConnection,
  formatNumber,
  formatLineSpaceBetween,
  printLogo,
};
