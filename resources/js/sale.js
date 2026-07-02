// UFLEX POS Printer - Sotuv Moduli (Mahalliy POS Interfeysi)
// POS sotuv mantiqini webviewsiz takrorlaydi

const SaleModule = (() => {
  // ---- Holat ----
  let products = [];
  let filteredProducts = [];
  let searchQuery = "";
  let selectedCategory = "all";
  let backendCategories = [];
  let loading = false;

  // Ko'p savat
  let carts = [createEmptyCart(0)];
  let activeCartIndex = 0;

  // Sozlama
  const APP_CONFIG = { taxPercent: 10, maxDiscountPercent: 50 };

  // Kategoriyalar fallback xaritasi (backend ishlamasa)
  const DEFAULT_CATEGORY_META = [
    { key: "all", label: "Barchasi", icon: "apps" },
    { key: "cake", label: "Tort", icon: "cake" },
    { key: "cookie", label: "Pechene", icon: "cookie" },
    { key: "pastry", label: "Pirojniy", icon: "bakery_dining" },
    { key: "gum", label: "Saqich", icon: "bubble_chart" },
    { key: "drink", label: "Suv", icon: "local_cafe" },
    { key: "tea", label: "Choy", icon: "coffee" },
    { key: "food", label: "Taom", icon: "restaurant" },
    { key: "decoration", label: "Bezak", icon: "auto_awesome" },
    { key: "other", label: "Boshqalar", icon: "more_horiz" },
  ];

  const DEFAULT_CATEGORY_META_BY_KEY = new Map(
    DEFAULT_CATEGORY_META.map((item) => [item.key, item]),
  );

  function createEmptyCart(id) {
    return {
      id,
      items: [],
      selectedPaymentMethod: "cash",
      discountPercent: 0,
      discountType: "amount",
      serviceChargeEnabled: false,
      discount: false,
      notes: "",
      paymentDetails: { cash: 0, card: 0 },
      printReceipt: true,
      printQr: true,
    };
  }

  function getActiveCart() {
    return carts[activeCartIndex];
  }

  // Raqamli inputlarni formatlash (1234567 -> 1 234 567)
  function formatNum(n) {
    return Number(n).toLocaleString("ru-RU");
  }

  function formatAmountInputValue(value) {
    const amount = Math.round(Number(value) || 0);
    return amount > 0 ? formatNum(amount) : "";
  }

  function parseAmountInputValue(value) {
    return parseInt(String(value || "").replace(/[^0-9]/g, ""), 10) || 0;
  }

  function getLocalDateKey(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function roundQty2(value) {
    return Math.round((Number(value) || 0) * 100) / 100;
  }

  function roundQty4(value) {
    return Math.round((Number(value) || 0) * 10000) / 10000;
  }

  function calcQtyFromAmount(amount, unitPrice) {
    const amt = Number(amount) || 0;
    const price = Number(unitPrice) || 0;
    if (amt <= 0 || price <= 0) return 0;
    return roundQty4(amt / price);
  }

  function calcAmountFromQty(qty, unitPrice) {
    const q = Number(qty) || 0;
    const price = Number(unitPrice) || 0;
    if (q <= 0 || price <= 0) return 0;
    return roundQty2(q * price);
  }

  function setupNumericInput(el, onChange) {
    el.addEventListener("input", () => {
      const raw = el.value.replace(/[^0-9]/g, "");
      const num = parseInt(raw, 10) || 0;
      const pos = el.selectionStart;
      const oldLen = el.value.length;
      el.value = num > 0 ? formatNum(num) : "";
      const newLen = el.value.length;
      el.setSelectionRange(pos + (newLen - oldLen), pos + (newLen - oldLen));
      onChange(num);
    });
  }

  // ---- API so'rovlari ----
  function getApiHeaders() {
    return {
      Authorization: `Bearer ${currentToken || ""}`,
      "Content-Type": "application/json",
    };
  }

  function getServerUrl() {
    // return 'http://localhost:8080'; // Mahalliy server uchun
    const url =
      (typeof currentSettings !== "undefined" && currentSettings.socketUrl) ||
      "https://pos-system-backend-production-f743.up.railway.app";
    return url.replace(/\/+$/, "");
  }

  function normalizeCategoryKey(value) {
    const key = String(value || "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
    return key || "other";
  }

  function formatCategoryLabel(key) {
    return String(key || "other")
      .split("-")
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }

  function getDefaultCategoryMeta(key) {
    return (
      DEFAULT_CATEGORY_META_BY_KEY.get(key) || {
        key,
        label: formatCategoryLabel(key),
        icon: "category",
      }
    );
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // ---- Backend sotuv (transformSale, camelCase) -> app/printer formati ----
  function normalizeSale(s) {
    if (!s) return s;
    const statusMap = {
      completed: "completed",
      cancelled: "cancelled",
      refunded: "refunded",
    };
    return {
      _id: s._id || s.id,
      saleNumber: s.saleNumber || s._id || s.id,
      createdAt: s.createdAt,
      saleDate: s.saleDate || s.createdAt,
      subtotal: Number(s.subtotal || 0),
      discount: Number(s.discount || 0),
      taxAmount: Number(s.taxAmount || 0),
      total: Number(s.total || 0),
      status: statusMap[String(s.status || "").toLowerCase()] || s.status || "completed",
      paymentType: s.paymentType || "cash",
      paymentDetails: s.paymentDetails || null,
      branch: s.branch
        ? { _id: s.branch._id || s.branch.id, name: s.branch.name }
        : null,
      seller: s.seller
        ? { _id: s.seller._id || s.seller.id, fullName: s.seller.fullName }
        : null,
      items: (s.items || []).map((it) => ({
        product: it.product
          ? { _id: it.product._id || it.product.id, name: it.product.name, unit: it.product.unit }
          : null,
        productName: it.productName || it.product?.name,
        unit: it.product?.unit,
        quantity: Number(it.quantity || 0),
        unitPrice: Number(it.unitPrice || 0),
        totalPrice: Number(
          it.totalPrice != null
            ? it.totalPrice
            : Number(it.unitPrice || 0) * Number(it.quantity || 0)
        ),
      })),
    };
  }

  // Sotuvlarni backend kontraktidan oladi (GET /api/sales)
  async function fetchSalesNormalized(appParams) {
    const get = (k) => appParams.get(k);
    const p = new URLSearchParams();
    if (get("page")) p.set("page", get("page"));
    if (get("limit")) p.set("limit", get("limit"));
    if (get("branch")) p.set("branch", get("branch"));
    if (get("seller")) p.set("seller", get("seller"));
    if (get("status")) p.set("status", get("status"));
    if (get("paymentType")) p.set("paymentType", get("paymentType"));
    if (get("startDate")) p.set("startDate", get("startDate"));
    if (get("endDate")) p.set("endDate", get("endDate"));

    const res = await fetch(`${getServerUrl()}/api/sales?${p.toString()}`, {
      headers: getApiHeaders(),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || data.message || "Xato");

    // Backend allaqachon app-friendly shaklda qaytaradi:
    // { sales:[{_id, saleNumber, total, status, paymentType, items[], seller}], statistics, currentPage, totalPages, totalItems }
    const sales = data.sales || [];

    return {
      sales,
      statistics: {
        totalSales: data.statistics?.totalSales ?? sales.length,
        totalAmount: data.statistics?.totalAmount ?? 0,
      },
      currentPage: data.currentPage ?? 1,
      totalPages: data.totalPages ?? 1,
      totalItems: data.totalItems ?? sales.length,
    };
  }

  async function fetchCategories() {
    try {
      const res = await fetch(`${getServerUrl()}/api/categories`, {
        headers: getApiHeaders(),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || data?.message || "Kategoriyalarni olishda xato");
      }

      // Yangi backend: { data: [{ id, name }] }
      const list = Array.isArray(data) ? data : data.data || [];
      const normalized = new Map();
      list.forEach((item) => {
        const key = normalizeCategoryKey(item?.key || item?.name || "");
        if (!key || key === "all") return;

        const fallback = getDefaultCategoryMeta(key);
        normalized.set(key, {
          key,
          label:
            String(item?.name || "").trim() ||
            String(fallback.label || "").trim() ||
            formatCategoryLabel(key),
          icon: fallback.icon || "category",
          emoji: String(item?.emoji || "").trim(),
          order: Number.isFinite(Number(item?.order))
            ? Number(item.order)
            : Number.MAX_SAFE_INTEGER,
        });
      });

      backendCategories = Array.from(normalized.values()).sort((a, b) => {
        if (a.order !== b.order) return a.order - b.order;
        return a.label.localeCompare(b.label, "uz", { sensitivity: "base" });
      });
    } catch (err) {
      console.error("Kategoriyalarni yuklashda xato:", err);
      backendCategories = [];
    } finally {
      renderCategories();
    }
  }

  // Katalog mahsulotidan (yoki inventar mahsulotidan) app formatidagi yozuv quradi
  function buildProductEntry(p, stock) {
    const pid = String(p._id || p.id || "");
    if (!pid) return null;
    return {
      id: pid,
      _id: pid,
      productId: pid,
      name: (p.name || "N/A").toUpperCase(),
      salePrice: Number(p.salePrice || 0),
      costPrice: Number(p.costPrice || 0),
      stock: Number(stock || 0),
      // Skaner barcode YOKI sku bo'yicha topadi
      sku: p.barcode || p.sku || "",
      barcode: p.barcode || "",
      internalSku: p.sku || "",
      unit: p.unit || "dona",
      category: normalizeCategoryKey(p.category || p.categoryDetails?.key || ""),
      image: p.image || "",
      // Qoldiq nazorati o'chirilgan: admindan kiritilgan har bir mahsulot app'da
      // darhol sotiladi (filialga qoldiq kiritish shart emas). Qoldiq faqat
      // ma'lumot uchun ko'rsatiladi, sotuvni bloklamaydi.
      isUnlimited: true,
      tags: [],
    };
  }

  async function fetchProducts() {
    const branch = currentBranch;

    loading = true;
    renderProductGrid();

    try {
      const base = getServerUrl();
      const headers = getApiHeaders();

      // 1) BUTUN katalog (admin'dagidek barcha mahsulotlar) — GET /api/products
      // 2) Filial qoldig'i (stock) — GET /api/inventory/branch/:id (ixtiyoriy)
      // Ikkalasini parallel yuklaymiz.
      const catalogReq = fetch(`${base}/api/products`, { headers });
      const stockReq = branch?._id
        ? fetch(`${base}/api/inventory/branch/${branch._id}`, { headers }).catch(() => null)
        : Promise.resolve(null);

      const [catalogRes, stockRes] = await Promise.all([catalogReq, stockReq]);

      // Qoldiq xaritasi: productId -> umumiy soni
      const stockMap = new Map();
      if (stockRes && stockRes.ok) {
        try {
          const sdata = await stockRes.json();
          (sdata.products || []).forEach((inv) => {
            const ip = inv.product || {};
            const pid = String(ip._id || ip.id || "");
            if (!pid) return;
            stockMap.set(pid, (stockMap.get(pid) || 0) + Number(inv.quantity || 0));
          });
        } catch (_) {
          /* qoldiqsiz davom etamiz */
        }
      }

      const catalogData = await catalogRes.json();
      if (!catalogRes.ok) {
        throw new Error(
          catalogData?.error || catalogData?.message || "Mahsulotlarni olishda xato",
        );
      }

      // /api/products massiv qaytaradi; ehtimol {products:[]} formatida ham bo'lishi mumkin
      const list = Array.isArray(catalogData)
        ? catalogData
        : catalogData.products || [];

      const byProduct = new Map();
      list.forEach((p) => {
        const entry = buildProductEntry(p, stockMap.get(String(p._id || p.id || "")));
        if (entry && !byProduct.has(entry._id)) byProduct.set(entry._id, entry);
      });

      products = Array.from(byProduct.values()).sort((a, b) => {
        if (b.stock !== a.stock) return b.stock - a.stock;
        return a.name.localeCompare(b.name);
      });

      renderCategories();
      filterProducts();
    } catch (err) {
      console.error("Mahsulot yuklashda xato:", err);
      products = [];
      filterProducts();
    } finally {
      loading = false;
      renderProductGrid();
    }
  }

  function mergeInventories(data) {
    const map = new Map();
    for (const item of data) {
      if (item.products && Array.isArray(item.products)) {
        for (const pi of item.products) {
          if (!pi.product || !pi.product._id) continue;
          const pid = pi.product._id;
          const inv = {
            _id: pi._id,
            productId: pid,
            product: pi.product,
            quantity: pi.quantity,
            branch: item.branch,
          };
          if (!map.has(pid)) {
            map.set(pid, inv);
          } else {
            map.get(pid).quantity += inv.quantity;
          }
        }
      } else if (item.product && item.product._id) {
        const pid = item.product._id;
        if (!map.has(pid)) {
          map.set(pid, { ...item, productId: pid });
        } else {
          map.get(pid).quantity += item.quantity;
        }
      }
    }
    return Array.from(map.values());
  }

  async function createSale(saleData) {
    try {
      // App formati -> backend formati. ID'lar STRING. Narxni backend product'dan oladi.
      const items = (saleData.items || []).map((i) => ({
        productId: String(i.productId),
        quantity: Number(i.quantity),
      }));

      const body = {
        branchId: saleData.branchId ? String(saleData.branchId) : null,
        items,
        notes: saleData.notes || "Sotuv POS orqali",
      };
      if (saleData.sellerId) body.sellerId = String(saleData.sellerId);

      body.discount = Number(saleData.discount || 0);
      body.discountType = saleData.discountType || "amount";
      body.tax = !!saleData.tax;
      body.taxPercent = Number(saleData.taxPercent || 0);
      if (saleData.taxAmount != null) body.taxAmount = Number(saleData.taxAmount);
      if (saleData.saleDate) body.saleDate = saleData.saleDate;
      if (saleData.customerId) body.customerId = String(saleData.customerId);

      // To'lov turi: backend faqat cash/card/mixed qabul qiladi
      let pt = saleData.paymentType || "cash";
      if (pt === "terminal") pt = "card";
      body.paymentType = pt;
      if (pt === "mixed" && saleData.paymentDetails) {
        body.paymentDetails = {
          cash: Number(saleData.paymentDetails.cash || 0),
          card: Number(saleData.paymentDetails.card || 0),
        };
      }

      const res = await fetch(`${getServerUrl()}/api/sales`, {
        method: "POST",
        headers: getApiHeaders(),
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok || data.success === false) {
        throw new Error(data.error || data.message || "Xato");
      }

      // Backend javobi: { success, sale } — sale allaqachon app kutgan shaklda (transformSale)
      return { success: true, data: { sale: data.sale || data } };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  // ---- Filter / Qidirish (faqat search, kategoriya renderda) ----
  function filterProducts() {
    const q = searchQuery.toLowerCase();
    filteredProducts = products.filter((p) => {
      if (!q) return true;
      if (p.name.toLowerCase().includes(q)) return true;
      if (p.tags && p.tags.some((t) => t.toLowerCase().includes(q)))
        return true;
      return false;
    });
    renderProductGrid();
  }

  // ---- Savat mantiqi ----
  async function addToCart(product) {
    const cart = getActiveCart();
    const exists = cart.items.find((i) => i.id === product.id);

    if (!product.isUnlimited) {
      const currentQty = exists ? exists.qty : 0;
      if (product.stock <= 0 || currentQty >= product.stock) {
        showToast("Omborda yetarli mahsulot yo'q!", "error");
        return false;
      }
    }

    if (exists) {
      if (Object.prototype.hasOwnProperty.call(exists, "manualAmount")) {
        delete exists.manualAmount;
      }
      exists.qty = +exists.qty + 1;
    } else {
      cart.items.push({ ...product, productId: product.productId, qty: 1 });
    }
    renderCart();
    return true;
  }

  function updateQuantity(id, newQty, options = {}) {
    const { keepManualAmount = false, precision = 2 } = options;
    const cart = getActiveCart();
    const item = cart.items.find((i) => String(i.id) === String(id));
    if (!item) return false;

    const nextQty = precision === 4 ? roundQty4(newQty) : roundQty2(newQty);

    if (nextQty <= 0) {
      removeFromCart(id);
      return true;
    }

    if (!item.isUnlimited && item.stock < nextQty) {
      showToast("Omborda yetarli mahsulot yo'q!", "error");
      return false;
    }
    item.qty = nextQty;
    if (
      !keepManualAmount &&
      Object.prototype.hasOwnProperty.call(item, "manualAmount")
    ) {
      delete item.manualAmount;
    }
    renderCart();
    return true;
  }

  function removeFromCart(id) {
    const cart = getActiveCart();
    cart.items = cart.items.filter((i) => String(i.id) !== String(id));
    renderCart();
  }

  function getCartTotals() {
    const cart = getActiveCart();
    const subtotal = cart.items.reduce(
      (sum, i) => sum + (i.salePrice || 0) * i.qty,
      0,
    );
    const tax = cart.serviceChargeEnabled
      ? subtotal * (APP_CONFIG.taxPercent / 100)
      : 0;
    const subtotalWithTax = subtotal + tax;
    const discountAmount =
      cart.discountType === "percent"
        ? subtotalWithTax * (cart.discountPercent / 100)
        : cart.discountPercent;
    const total = subtotalWithTax - discountAmount;
    return { subtotal, tax, subtotalWithTax, discountAmount, total };
  }

  // ---- Ko'rsatish: Kategoriyalar (sale logikasi) ----
  function renderCategories() {
    const container = document.getElementById("sale-categories");
    if (!container) return;

    const productCats = [
      ...new Set(
        products.map((p) => normalizeCategoryKey(p.category || "other")),
      ),
    ];

    const orderedKeys = [];
    const pushIfMissing = (key) => {
      const normalized = normalizeCategoryKey(key);
      if (!orderedKeys.includes(normalized)) {
        orderedKeys.push(normalized);
      }
    };

    backendCategories.forEach((cat) => pushIfMissing(cat.key));
    productCats.forEach((catKey) => pushIfMissing(catKey));

    if (orderedKeys.length === 0) {
      selectedCategory = "all";
      container.style.display = "none";
      return;
    }
    container.style.display = "flex";

    const backendByKey = new Map(
      backendCategories.map((cat) => [normalizeCategoryKey(cat.key), cat]),
    );

    const getCatInfo = (key) => {
      if (key === "all") return getDefaultCategoryMeta("all");

      const normalizedKey = normalizeCategoryKey(key);
      const fromBackend = backendByKey.get(normalizedKey);
      const fallback = getDefaultCategoryMeta(normalizedKey);

      if (fromBackend) {
        return {
          key: normalizedKey,
          label: fromBackend.label || fallback.label,
          icon: fallback.icon || "category",
          emoji: fromBackend.emoji || "",
        };
      }
      return fallback;
    };

    const availableCats = ["all", ...orderedKeys];
    if (!availableCats.includes(selectedCategory)) {
      selectedCategory = "all";
    }

    container.innerHTML = availableCats
      .map((key) => {
        const c = getCatInfo(key);
        return `<button class="cat-btn${selectedCategory === key ? " active" : ""}" data-cat="${escapeHtml(key)}">
          ${escapeHtml(c.label)}
        </button>`;
      })
      .join("");

    container.querySelectorAll(".cat-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedCategory = btn.dataset.cat;
        container
          .querySelectorAll(".cat-btn")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        renderProductGrid();
      });
    });
  }

  // ---- Ko'rsatish: Mahsulotlar tarmog'i (sale logikasi) ----
  function renderProductGrid() {
    const grid = document.getElementById("sale-product-grid");
    if (!grid) return;

    if (loading) {
      grid.innerHTML = getProductsSkeleton(12);
      return;
    }

    // Kategoriya filtri (sale versiyasidek — displayProducts)
    const displayProducts =
      selectedCategory === "all"
        ? filteredProducts
        : filteredProducts.filter(
            (p) => (p.category || "other") === selectedCategory,
          );

    if (displayProducts.length === 0) {
      grid.innerHTML = `<div class="sale-loading"><span class="material-icons">inventory_2</span><span>${
        searchQuery
          ? "Qidiruv bo'yicha mahsulot topilmadi"
          : selectedCategory === "all"
            ? "Mahsulotlar mavjud emas"
            : "Bu kategoriyada mahsulot yo'q"
      }</span></div>`;
      return;
    }

    const serverUrl = getServerUrl();

    function renderCard(p) {
      const outOfStock = !p.isUnlimited && p.stock <= 0;
      // image_url to'liq URL bo'lsa (http...) to'g'ridan-to'g'ri, aks holda serverUrl qo'shiladi
      const imgSrc = p.image
        ? /^https?:\/\//.test(p.image)
          ? p.image
          : `${serverUrl}${p.image}`
        : "";
      return `<div class="sale-product-card${outOfStock ? " out-of-stock" : ""}" data-id="${p.id}">
        ${imgSrc ? `<div class="sp-img"><img src="${imgSrc}" alt="${p.name}" onerror="this.parentElement.style.display='none'" /></div>` : ""}
        <div class="sp-info">
          <div class="sp-name">${p.name}</div>
          <div class="sp-price">${(p.salePrice || 0).toLocaleString()} so'm</div>
          <div class="sp-stock">Qoldi: ${p.stock} ${p.unit || "dona"}</div>
        </div>
      </div>`;
    }

    grid.innerHTML = `<div class="product-cat-grid">${displayProducts.map(renderCard).join("")}</div>`;

    grid.querySelectorAll(".sale-product-card").forEach((card) => {
      card.addEventListener("click", () => {
        const id = card.dataset.id;
        const product = products.find((p) => String(p.id) === id);
        if (product && !(product.stock <= 0 && !product.isUnlimited)) {
          const added = addToCart(product);
          if (added) {
            card.classList.add("sp-added");
            setTimeout(() => card.classList.remove("sp-added"), 300);
          }
        }
      });
    });
  }

  // ---- Ko'rsatish: Savat dropdown ----
  function renderCartTabs() {
    const trigger = document.getElementById("cart-tab-list");
    const menu = document.getElementById("cart-dropdown-menu");
    const dropdown = document.getElementById("cart-dropdown");
    const removeBtn = document.getElementById("cart-remove-btn");
    if (!trigger || !menu) return;

    // Label yangilash
    const label = trigger.querySelector(".cart-dropdown-label");
    if (label) {
      label.textContent = `Savdo ${activeCartIndex + 1}`;
    }

    // Menyu elementlari - savatlar
    menu.innerHTML = carts
      .map((c, i) => {
        const lbl = `Savdo ${i + 1}`;
        return `<div class="cart-dropdown-item${i === activeCartIndex ? " active" : ""}" data-cart="${i}">${lbl}</div>`;
      })
      .join("");

    // Savat tanlash
    menu.querySelectorAll(".cart-dropdown-item[data-cart]").forEach((item) => {
      item.addEventListener("click", () => {
        activeCartIndex = parseInt(item.dataset.cart);
        dropdown.classList.remove("open");
        renderCartTabs();
        renderCart();
      });
    });

    // Trigger click — dropdown ochish/yopish
    trigger.onclick = (e) => {
      e.stopPropagation();
      dropdown.classList.toggle("open");
    };

    if (removeBtn) {
      removeBtn.style.display = carts.length > 1 ? "flex" : "none";
    }
  }

  // Dropdown tashqarisiga bosganda yopish
  if (!window._cartDropdownOutsideSet) {
    document.addEventListener("click", () => {
      const dropdown = document.getElementById("cart-dropdown");
      if (dropdown) dropdown.classList.remove("open");
    });
    window._cartDropdownOutsideSet = true;
  }

  // ---- Ko'rsatish: Savat ----
  function renderCart() {
    const cart = getActiveCart();
    const itemsEl = document.getElementById("cart-items");
    const footerEl = document.getElementById("cart-footer");
    const badgeEl = document.getElementById("cart-badge");

    if (!itemsEl) return;

    // Nishon
    const clearBtnEl = document.getElementById("cart-clear-btn");
    if (badgeEl) {
      if (cart.items.length > 0) {
        badgeEl.style.display = "inline-flex";
        badgeEl.textContent = cart.items.length;
      } else {
        badgeEl.style.display = "none";
      }
    }
    if (clearBtnEl) {
      clearBtnEl.style.display = cart.items.length > 0 ? "flex" : "none";
    }

    // Bo'sh holat
    if (cart.items.length === 0) {
      itemsEl.innerHTML = `<div class="cart-empty"><span class="material-icons">remove_shopping_cart</span><span>Savat bo'sh</span></div>`;
      if (footerEl) footerEl.style.display = "none";
      return;
    }

    if (footerEl) footerEl.style.display = "flex";

    // Tugma matnini yangilash
    const payBtn = document.getElementById("btn-pay");
    if (payBtn) {
      payBtn.innerHTML =
        '<span class="material-icons">credit_card</span> To\'lash';
    }

    itemsEl.innerHTML = cart.items
      .map(
        (item) => `
      <div class="cart-item" data-id="${item.id}">
        <div class="ci-top">
          <div class="ci-info">
            <span class="ci-name">${item.name}</span>
          </div>
          <button class="ci-remove" data-id="${item.id}">
            <span class="material-icons">delete</span>
          </button>
        </div>
        <div class="ci-bottom">
          <div class="ci-qty">
            <button class="ci-qty-btn minus" data-id="${item.id}">
              <span class="material-icons">remove</span>
            </button>
            <input type="number" class="ci-qty-input" value="${item.qty}" min="0.01" step="0.01" data-id="${item.id}" />
            <button class="ci-qty-btn plus" data-id="${item.id}">
              <span class="material-icons">add</span>
            </button>
            <input
              type="text"
              class="ci-amount-input"
              value="${formatAmountInputValue(item.manualAmount > 0 ? item.manualAmount : calcAmountFromQty(item.qty, item.salePrice))}"
              data-id="${item.id}"
              ${Number(item.salePrice) > 0 ? "" : "disabled"}
              inputmode="numeric"
              placeholder="Summa"
              title="Summa"
            />
          </div>
        </div>
      </div>`,
      )
      .join("");

    // Hodisa tinglovchilari
    itemsEl.querySelectorAll(".ci-remove").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        removeFromCart(btn.dataset.id);
      });
    });
    itemsEl.querySelectorAll(".ci-qty-btn.minus").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = cart.items.find((i) => i.id === btn.dataset.id);
        if (item) updateQuantity(btn.dataset.id, item.qty - 1);
      });
    });
    itemsEl.querySelectorAll(".ci-qty-btn.plus").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = cart.items.find((i) => i.id === btn.dataset.id);
        if (item) updateQuantity(btn.dataset.id, item.qty + 1);
      });
    });
    itemsEl.querySelectorAll(".ci-qty-input").forEach((input) => {
      input.addEventListener("change", (e) => {
        const val = parseFloat(e.target.value);
        if (val > 0) {
          updateQuantity(input.dataset.id, val);
          return;
        }
        const item = cart.items.find((i) => i.id === input.dataset.id);
        if (item) {
          input.value = item.qty;
        }
      });
    });
    itemsEl.querySelectorAll(".ci-amount-input").forEach((input) => {
      setupNumericInput(input, (num) => {
        const item = cart.items.find((i) => i.id === input.dataset.id);
        if (!item) return;
        if (num > 0) {
          item.manualAmount = num;
        } else if (Object.prototype.hasOwnProperty.call(item, "manualAmount")) {
          delete item.manualAmount;
        }
      });

      input.addEventListener("change", (e) => {
        const item = cart.items.find((i) => i.id === input.dataset.id);
        if (!item) return;

        const unitPrice = Number(item.salePrice) || 0;
        const amount = parseAmountInputValue(e.target.value);
        if (!(amount > 0) || unitPrice <= 0) {
          if (Object.prototype.hasOwnProperty.call(item, "manualAmount")) {
            delete item.manualAmount;
          }
          input.value = formatAmountInputValue(
            calcAmountFromQty(item.qty, unitPrice),
          );
          return;
        }

        item.manualAmount = amount;
        const nextQty = calcQtyFromAmount(amount, unitPrice);
        if (nextQty <= 0) {
          delete item.manualAmount;
          input.value = formatAmountInputValue(
            calcAmountFromQty(item.qty, unitPrice),
          );
          return;
        }

        const updated = updateQuantity(input.dataset.id, nextQty, {
          keepManualAmount: true,
          precision: 4,
        });
        if (!updated) {
          if (Object.prototype.hasOwnProperty.call(item, "manualAmount")) {
            delete item.manualAmount;
          }
          input.value = formatAmountInputValue(
            calcAmountFromQty(item.qty, unitPrice),
          );
        }
      });
    });
  }

  // ---- To'lov modali ----
  async function openPaymentModal() {
    const cart = getActiveCart();
    if (cart.items.length === 0) return;

    if (cart.selectedPaymentMethod === "mixed") {
      const { total } = getCartTotals();
      cart.paymentDetails = { cash: total, card: 0 };
    }

    renderPaymentModal();
    document.getElementById("payment-modal").style.display = "flex";
  }

  function closePaymentModal() {
    document.getElementById("payment-modal").style.display = "none";
  }

  // DOM ni qayta qurmay faqat to'lov raqamlarini yangilash
  function updatePaymentTotals() {
    const cart = getActiveCart();
    const { discountAmount, total } = getCartTotals();
    // Chegirma qatorini yangilash
    const discountRow = document.querySelector(".pm-discount-row");
    if (discountRow && discountAmount <= 0) {
      discountRow.remove();
    } else if (discountRow) {
      discountRow.querySelector("span:first-child").textContent =
        `Chegirma${cart.discountType === "percent" ? ` (${cart.discountPercent}%)` : ""}:`;
      discountRow.querySelector(".pm-red").textContent =
        `-${discountAmount.toLocaleString()} so'm`;
    } else if (discountAmount > 0) {
      // Chegirma qatori hali yo'q bo'lsa, yaratish
      const controls = document.querySelector(".pm-discount-controls");
      if (controls) {
        const row = document.createElement("div");
        row.className = "pm-row pm-discount-row";
        row.innerHTML = `<span>Chegirma${cart.discountType === "percent" ? ` (${cart.discountPercent}%)` : ""}:</span>
          <span class="pm-red">-${discountAmount.toLocaleString()} so'm</span>`;
        controls.appendChild(row);
      }
    }
    // To'lov summasini yangilash
    const totalEl = document.querySelector(".pm-total-value");
    if (totalEl) totalEl.textContent = total.toLocaleString() + " so'm";
  }

  function renderPaymentModal() {
    const cart = getActiveCart();
    const { subtotal, tax, subtotalWithTax, discountAmount, total } =
      getCartTotals();
    const body = document.getElementById("payment-modal-body");
    if (!body) return;

    body.innerHTML = `
      <div class="pm-section">
        <div class="pm-row">
          <span>Mahsulotlar jami:</span>
          <span>${subtotal.toLocaleString()} so'm</span>
        </div>

        <div class="pm-row pm-toggle-row">
          <label class="pm-switch-label">
            <span class="pm-switch">
              <input type="checkbox" id="pm-discount-toggle" ${cart.discount ? "checked" : ""} />
              <span class="pm-switch-slider"></span>
            </span>
            <span class="pm-switch-text">Chegirma</span>
          </label>
        </div>

        <div class="pm-discount-wrap${cart.discount ? " pm-open" : ""}" id="pm-discount-wrap">
          <div class="pm-discount-controls">
            <div class="pm-discount-input-wrap">
              <input type="text" id="pm-discount-value" value="${cart.discountPercent > 0 ? formatNum(cart.discountPercent) : ""}"
                class="pm-discount-input" placeholder="${cart.discountType === "percent" ? "%" : "so'm"}" />
              <div class="csm-dropdown pm-discount-type-dd" id="pm-discount-type-dd">
                <div class="csm-dropdown-selected">${cart.discountType === "percent" ? "Foiz %" : "So'm"}</div>
                <div class="csm-dropdown-menu">
                  <div class="csm-dropdown-item ${cart.discountType === "amount" ? "active" : ""}" data-value="amount">So'm</div>
                  <div class="csm-dropdown-item ${cart.discountType === "percent" ? "active" : ""}" data-value="percent">Foiz %</div>
                </div>
              </div>
              <button class="btn btn-sm btn-secondary" id="pm-discount-clear">Tozalash</button>
            </div>
            ${
              discountAmount > 0
                ? `<div class="pm-row pm-discount-row">
                <span>Chegirma${cart.discountType === "percent" ? ` (${cart.discountPercent}%)` : ""}:</span>
                <span class="pm-red">-${discountAmount.toLocaleString()} so'm</span>
              </div>`
                : ""
            }
          </div>
        </div>

        <div class="pm-row pm-toggle-row">
          <label class="pm-switch-label">
            <span class="pm-switch">
              <input type="checkbox" id="pm-print-toggle" ${cart.printReceipt !== false ? "checked" : ""} />
              <span class="pm-switch-slider"></span>
            </span>
            <span class="pm-switch-text">Chek</span>
          </label>
        </div>

        <div class="pm-row pm-toggle-row">
          <label class="pm-switch-label">
            <span class="pm-switch">
              <input type="checkbox" id="pm-qr-toggle" ${cart.printQr !== false ? "checked" : ""} />
              <span class="pm-switch-slider"></span>
            </span>
            <span class="pm-switch-text">QR code</span>
          </label>
        </div>

        <div class="pm-divider"></div>

        <div class="pm-row pm-total-row">
          <span>To'lov summasi:</span>
          <span class="pm-total-value">${total.toLocaleString()} so'm</span>
        </div>
      </div>

      <div class="pm-section">
        <div class="pm-label">To'lov usuli:</div>
        <div class="pm-methods">
          <button class="pm-method${cart.selectedPaymentMethod === "cash" ? " active" : ""}" data-method="cash">
            <span class="material-icons">payments</span> Naqd
          </button>
          <button class="pm-method${cart.selectedPaymentMethod === "card" ? " active" : ""}" data-method="card">
            <span class="material-icons">credit_card</span> Karta
          </button>
          <button class="pm-method${cart.selectedPaymentMethod === "mixed" ? " active" : ""}" data-method="mixed">
            <span class="material-icons">account_balance_wallet</span> Aralash
          </button>
        </div>

        ${
          cart.selectedPaymentMethod === "mixed"
            ? `<div class="pm-mixed">
            <div class="pm-mixed-row">
              <label><span class="material-icons">payments</span> Naqd</label>
              <input type="text" id="pm-cash" value="${cart.paymentDetails.cash > 0 ? formatNum(cart.paymentDetails.cash) : ""}" class="pm-mixed-input" placeholder="0" /> so'm
            </div>
            <div class="pm-mixed-row">
              <label><span class="material-icons">credit_card</span> Karta</label>
              <input type="text" id="pm-card" value="${cart.paymentDetails.card > 0 ? formatNum(cart.paymentDetails.card) : ""}" class="pm-mixed-input" placeholder="0" /> so'm
            </div>
            <div class="pm-row">
              <span>Jami to'lov:</span>
              <span id="pm-mixed-total" class="${Math.abs(cart.paymentDetails.cash + cart.paymentDetails.card - total) < 0.01 ? "pm-green" : "pm-red"}">
                ${(cart.paymentDetails.cash + cart.paymentDetails.card).toLocaleString()} so'm
              </span>
            </div>
            <div class="pm-row">
              <span>Kerakli summa:</span>
              <span class="pm-green">${total.toLocaleString()} so'm</span>
            </div>
          </div>`
            : ""
        }
      </div>

      <div class="pm-section">
        <label class="pm-label">Izoh (ixtiyoriy)</label>
        <textarea id="pm-notes" class="pm-textarea" placeholder="Sotuv haqida izoh..." rows="2">${cart.notes || ""}</textarea>
      </div>

      <div class="pm-actions">
        <button class="btn btn-secondary" id="pm-cancel">Bekor qilish</button>
        <button class="btn btn-sale-confirm" id="pm-confirm">
          <span class="material-icons">receipt</span>
          To'lovni tasdiqlash
        </button>
      </div>
    `;

    // Hodisalarni bog'lash
    bindPaymentModalEvents();
  }

  function bindPaymentModalEvents() {
    const cart = getActiveCart();

    // Chek / QR switch'lari (har sotuvda YONIQ, sotuv bilan birga yuboriladi)
    const printToggle = document.getElementById("pm-print-toggle");
    if (printToggle) {
      printToggle.addEventListener("change", (e) => {
        cart.printReceipt = e.target.checked;
      });
    }
    const qrToggle = document.getElementById("pm-qr-toggle");
    if (qrToggle) {
      qrToggle.addEventListener("change", (e) => {
        cart.printQr = e.target.checked;
      });
    }

    const discountWrap = document.getElementById("pm-discount-wrap");
    const discountValue = document.getElementById("pm-discount-value");

    // Chegirma miqdori
    if (discountValue) {
      setupNumericInput(discountValue, (num) => {
        cart.discountPercent = num;
        updatePaymentTotals();
      });
    }

    // Chegirma turi dropdown (So'm / Foiz %)
    const discountTypeDd = document.getElementById("pm-discount-type-dd");
    if (discountTypeDd) {
      const selected = discountTypeDd.querySelector(".csm-dropdown-selected");
      const menu = discountTypeDd.querySelector(".csm-dropdown-menu");
      if (selected && menu) {
        selected.addEventListener("click", (e) => {
          e.stopPropagation();
          menu.classList.toggle("open");
        });
      }

      discountTypeDd.querySelectorAll(".csm-dropdown-item").forEach((item) => {
        item.addEventListener("click", (e) => {
          e.stopPropagation();
          const nextType =
            item.dataset.value === "percent" ? "percent" : "amount";
          cart.discountType = nextType;
          cart.discountPercent = 0;

          discountTypeDd
            .querySelectorAll(".csm-dropdown-item")
            .forEach((i) => i.classList.remove("active"));
          item.classList.add("active");
          if (selected) selected.textContent = item.textContent;
          if (menu) menu.classList.remove("open");
          if (discountValue) {
            discountValue.value = "";
            discountValue.placeholder = nextType === "percent" ? "%" : "so'm";
          }
          updatePaymentTotals();
        });
      });
    }

    if (!window._pmDiscountDropdownOutsideSet) {
      document.addEventListener("click", () => {
        const openMenu = document.querySelector(
          "#pm-discount-type-dd .csm-dropdown-menu.open",
        );
        if (openMenu) openMenu.classList.remove("open");
      });
      window._pmDiscountDropdownOutsideSet = true;
    }

    // Chegirma almashtirish
    const discountToggle = document.getElementById("pm-discount-toggle");
    if (discountToggle) {
      discountToggle.addEventListener("change", () => {
        cart.discount = discountToggle.checked;
        if (!cart.discount) {
          cart.discountPercent = 0;
          cart.discountType = "amount";
          if (discountValue) {
            discountValue.value = "";
            discountValue.placeholder = "so'm";
          }
          if (discountTypeDd) {
            const selected = discountTypeDd.querySelector(
              ".csm-dropdown-selected",
            );
            if (selected) selected.textContent = "So'm";
            const openMenu = discountTypeDd.querySelector(
              ".csm-dropdown-menu.open",
            );
            if (openMenu) openMenu.classList.remove("open");
            discountTypeDd
              .querySelectorAll(".csm-dropdown-item")
              .forEach((opt) => opt.classList.remove("active"));
            const amountOpt = discountTypeDd.querySelector(
              '.csm-dropdown-item[data-value="amount"]',
            );
            if (amountOpt) amountOpt.classList.add("active");
          }
        }

        if (discountWrap) {
          discountWrap.classList.toggle("pm-open", cart.discount);
        }
        updatePaymentTotals();
      });
    }

    // Chegirmani tozalash
    const discountClear = document.getElementById("pm-discount-clear");
    if (discountClear) {
      discountClear.addEventListener("click", () => {
        cart.discountPercent = 0;
        if (discountValue) discountValue.value = "";
        updatePaymentTotals();
      });
    }

    // To'lov usullari
    document.querySelectorAll(".pm-method").forEach((btn) => {
      btn.addEventListener("click", () => {
        cart.selectedPaymentMethod = btn.dataset.method;
        if (btn.dataset.method === "mixed") {
          const { total } = getCartTotals();
          cart.paymentDetails = { cash: total, card: 0 };
        } else {
          cart.paymentDetails = { cash: 0, card: 0 };
        }
        renderPaymentModal();
      });
    });

    // Aralash to'lov kiritmalari (Formatlash va Avtomatik hisoblash)
    ["pm-cash", "pm-card"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        // setupNumericInput ichida raqam o'zgarganda ishlaydi
        setupNumericInput(el, (num) => {
          const key = id.replace("pm-", "");
          const otherKey = key === "cash" ? "card" : "cash";
          const otherEl = document.getElementById(`pm-${otherKey}`);

          const { total } = getCartTotals();

          // 1. Joriy qiymatni saqlash
          cart.paymentDetails[key] = num;

          // 2. Qoldiqni hisoblash
          let remainder = total - num;
          if (remainder < 0) remainder = 0;
          cart.paymentDetails[otherKey] = remainder;

          // 3. Ikkinchi inputni formatlab yangilash
          if (otherEl) {
            // toLocaleString() bo'shliqlarni qo'shib beradi
            otherEl.value =
              remainder > 0 ? remainder.toLocaleString("fr-FR") : "";
          }

          // 4. Jami indikatorini yangilash
          const totalEl = document.getElementById("pm-mixed-total");
          const mixedSum = cart.paymentDetails.cash + cart.paymentDetails.card;

          if (totalEl) {
            totalEl.textContent = mixedSum.toLocaleString("fr-FR") + " so'm";
            totalEl.className =
              Math.abs(mixedSum - total) < 0.01 ? "pm-green" : "pm-red";
          }
        });

        // INPUT FORMATLASH: Foydalanuvchi yozayotgan maydonni ham chiroyli qilish
        el.addEventListener("input", (e) => {
          // Faqat raqamlarni olamiz
          let val = e.target.value.replace(/\D/g, "");
          if (val) {
            // Har 3 xonadan keyin bo'shliq qo'shish
            e.target.value = Number(val).toLocaleString("fr-FR");
          }
        });
      }
    });

    // Izohlar
    const notesEl = document.getElementById("pm-notes");
    if (notesEl) {
      notesEl.addEventListener("input", () => {
        cart.notes = notesEl.value;
      });
    }

    // Bekor qilish
    const cancelBtn = document.getElementById("pm-cancel");
    if (cancelBtn) {
      cancelBtn.addEventListener("click", closePaymentModal);
    }

    // Tasdiqlash
    const confirmBtn = document.getElementById("pm-confirm");
    if (confirmBtn) {
      confirmBtn.addEventListener("click", completePayment);
    }
  }

  async function completePayment() {
    const cart = getActiveCart();
    if (cart.items.length === 0) {
      showToast("Savatcha bo'sh!", "error");
      return;
    }

    const { subtotal, tax, subtotalWithTax, discountAmount, total } =
      getCartTotals();

    // Aralash to'lovni tekshirish
    if (cart.selectedPaymentMethod === "mixed") {
      const mixedSum = cart.paymentDetails.cash + cart.paymentDetails.card;
      if (Math.abs(mixedSum - total) > 0.01) {
        showToast(
          `To'lov summasi noto'g'ri! Kerak: ${total.toLocaleString()} so'm, kiritilgan: ${mixedSum.toLocaleString()} so'm`,
          "error",
        );
        return;
      }
    }

    // Tasdiqlash tugmasini o'chirish
    const confirmBtn = document.getElementById("pm-confirm");
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.innerHTML =
        '<span class="material-icons spin">sync</span> Saqlanmoqda...';
    }

    const saleData = {
      branchId: currentBranch?._id,
      sellerId: currentUser?._id,
      items: cart.items.map((item) => ({
        productId: item.productId,
        quantity: item.qty,
        unitPrice: item.salePrice,
      })),
      discount: discountAmount,
      discountType: "amount",
      paymentType: cart.selectedPaymentMethod,
      paymentDetails:
        cart.selectedPaymentMethod === "mixed"
          ? cart.paymentDetails
          : undefined,
      tax: cart.serviceChargeEnabled,
      taxPercent: APP_CONFIG.taxPercent,
      taxAmount: tax,
      notes: cart.notes || "Sotuv POS orqali",
      saleDate: new Date().toISOString(),
      printReceipt: cart.printReceipt !== false,
      printQr: cart.printQr !== false,
    };
    const result = await createSale(saleData);

    if (result.success) {
      // Yangi sotuv — savatni tozalash
      carts[activeCartIndex] = createEmptyCart(activeCartIndex);
      closePaymentModal();
      renderCart();
      renderCartTabs();
      showToast(
        `Sotuv muvaffaqiyatli! Raqam: ${result.data.sale?.saleNumber || ""}`,
        "success",
      );

      fetchProducts(); // Qoldiqni yangilash
    } else {
      showToast(`Xatolik: ${result.error}`, "error");
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.innerHTML =
          '<span class="material-icons">receipt</span> To\'lovni tasdiqlash';
      }
    }
  }

  // ---- Skanerlangan kodni qayta ishlash (USB skaner) ----
  function handleScannedCode(code) {
    const trimmed = (code || "").trim();
    if (!trimmed) return false;
    // Shtrix-kod (sku YOKI barcode) bo'yicha mahsulotni topamiz
    const product = products.find(
      (p) =>
        (p.sku && p.sku === trimmed) || (p.barcode && p.barcode === trimmed),
    );
    if (!product) {
      // Topilmadi — noma'lum mahsulotni tez qo'shish oynasini ochamiz
      openQuickAddModal(trimmed);
      return false;
    }
    const added = addToCart(product);
    if (added) showToast(`Qo'shildi: ${product.name}`, "success");
    return added;
  }

  // ---- USB shtrix-kod skaneri (keyboard-wedge) ----
  let barcodeBuffer = "";
  let barcodeTimer = null;

  function handleBarcodeKey(e) {
    // Quick-add oynasi ochiq bo'lsa — USB tinglovchini o'tkazib yuboramiz
    const qaModal = document.getElementById("quick-add-modal");
    if (qaModal && qaModal.style.display !== "none" && qaModal.style.display !== "") return;

    // Faqat sotuv tab aktiv va hech qanday input fokusda bo'lmaganda ishlash
    const activeTab = document.querySelector(".tab-btn.active");
    if (!activeTab || activeTab.dataset.tab !== "sotuv") return;

    const focused = document.activeElement;
    const isInput =
      focused &&
      (focused.tagName === "INPUT" ||
        focused.tagName === "TEXTAREA" ||
        focused.tagName === "SELECT");

    // Qidiruv kiritishga ruxsat berish
    if (isInput && focused.id !== "sale-search") return;

    if (e.key === "Enter" && barcodeBuffer.length >= 3) {
      const code = barcodeBuffer.trim();
      barcodeBuffer = "";
      handleScannedCode(code);
      return;
    }

    if (e.key.length === 1) {
      barcodeBuffer += e.key;
      clearTimeout(barcodeTimer);
      barcodeTimer = setTimeout(() => {
        barcodeBuffer = "";
      }, 100);
    }
  }

  // ---- Noma'lum shtrix-kodni tez qo'shish (skanerdan) ----
  let _quickAddBarcode = "";

  function openQuickAddModal(barcode) {
    _quickAddBarcode = barcode || "";
    const modal = document.getElementById("quick-add-modal");
    if (!modal) return;

    const barcodeInput = document.getElementById("qa-barcode");
    const nameInput = document.getElementById("qa-name");
    const salePriceInput = document.getElementById("qa-sale-price");
    const costPriceInput = document.getElementById("qa-cost-price");
    const stockInput = document.getElementById("qa-stock");
    const unitSelect = document.getElementById("qa-unit");
    const categorySelect = document.getElementById("qa-category");
    const errorBox = document.getElementById("qa-error");

    if (barcodeInput) barcodeInput.value = _quickAddBarcode;
    if (nameInput) nameInput.value = "";
    if (salePriceInput) salePriceInput.value = "";
    if (costPriceInput) costPriceInput.value = "";
    if (stockInput) stockInput.value = "";
    if (unitSelect) unitSelect.value = "dona";
    if (errorBox) {
      errorBox.style.display = "none";
      errorBox.textContent = "";
    }

    // Kategoriya ro'yxatini backendCategories dan to'ldiramiz
    if (categorySelect) {
      const opts = ['<option value="">— Tanlanmagan —</option>'];
      backendCategories
        .filter((c) => c.key && c.key !== "all")
        .forEach((c) => {
          opts.push(
            `<option value="${escapeHtml(c.key)}">${escapeHtml(c.label || c.key)}</option>`,
          );
        });
      categorySelect.innerHTML = opts.join("");
      categorySelect.value = "";
    }

    modal.style.display = "flex";
    // Narx maydonlarini formatlash (1234 -> 1 234)
    [salePriceInput, costPriceInput, stockInput].forEach((el) => {
      if (!el || el._qaFormatBound) return;
      el.addEventListener("input", () => {
        const n = parseAmountInputValue(el.value);
        el.value = n > 0 ? formatNum(n) : "";
      });
      el._qaFormatBound = true;
    });
    setTimeout(() => nameInput && nameInput.focus(), 50);
  }

  function closeQuickAddModal() {
    const modal = document.getElementById("quick-add-modal");
    if (modal) modal.style.display = "none";
    _quickAddBarcode = "";
  }

  async function submitQuickAdd() {
    const nameInput = document.getElementById("qa-name");
    const salePriceInput = document.getElementById("qa-sale-price");
    const costPriceInput = document.getElementById("qa-cost-price");
    const stockInput = document.getElementById("qa-stock");
    const unitSelect = document.getElementById("qa-unit");
    const categorySelect = document.getElementById("qa-category");
    const errorBox = document.getElementById("qa-error");
    const saveBtn = document.getElementById("qa-save");

    const showErr = (msg) => {
      if (errorBox) {
        errorBox.textContent = msg;
        errorBox.style.display = "block";
      }
    };

    const name = (nameInput?.value || "").trim();
    const salePrice = parseAmountInputValue(salePriceInput?.value);
    const costPrice = parseAmountInputValue(costPriceInput?.value);
    const initialStock = parseAmountInputValue(stockInput?.value);
    const unit = unitSelect?.value || "dona";
    const category = categorySelect?.value || "";

    if (!name) {
      showErr("Mahsulot nomini kiriting!");
      nameInput && nameInput.focus();
      return;
    }
    if (!(salePrice > 0)) {
      showErr("Sotuv narxini kiriting!");
      salePriceInput && salePriceInput.focus();
      return;
    }

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML =
        '<span class="material-icons spin">sync</span> Saqlanmoqda...';
    }

    const body = {
      name,
      salePrice,
      costPrice: costPrice > 0 ? costPrice : null,
      unit,
      category: category || null,
      barcode: _quickAddBarcode,
    };
    if (initialStock > 0) {
      body.initialStock = initialStock;
      if (currentBranch?._id) body.branchId = String(currentBranch._id);
    }

    try {
      const res = await fetch(`${getServerUrl()}/api/products`, {
        method: "POST",
        headers: getApiHeaders(),
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Saqlashda xato");
      }

      // Yangi mahsulotni lokal katalogga qo'shamiz (keyingi skan topsin)
      const entry = buildProductEntry(data, initialStock);
      if (entry) {
        if (!products.some((p) => p._id === entry._id)) {
          products.push(entry);
        }
        renderCategories();
        filterProducts();
      }

      closeQuickAddModal();
      if (entry) {
        const added = await addToCart(entry);
        if (added) showToast(`Qo'shildi: ${entry.name}`, "success");
      }
    } catch (err) {
      showErr(err.message || "Saqlashda xato");
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<span class="material-icons">save</span> Saqlash';
      }
    }
  }

  // ---- Ishga tushirish ----
  function init() {
    // Qidiruv (debounce — har bosishda emas, to'xtagach filtrlanadi)
    const searchInput = document.getElementById("sale-search");
    if (searchInput) {
      let _searchTimer = null;
      searchInput.addEventListener("input", (e) => {
        searchQuery = e.target.value;
        clearTimeout(_searchTimer);
        _searchTimer = setTimeout(filterProducts, 200);
      });
    }

    // Savat tablari
    const addCartBtn = document.getElementById("cart-add-btn");
    if (addCartBtn) {
      addCartBtn.addEventListener("click", () => {
        if (carts.length >= 5) {
          showToast("Maksimum 5 ta savdo!", "warning");
          return;
        }
        const newCart = createEmptyCart(carts.length);
        carts.push(newCart);
        activeCartIndex = carts.length - 1;
        renderCartTabs();
        renderCart();
      });
    }

    const clearCartBtn = document.getElementById("cart-clear-btn");
    if (clearCartBtn) {
      clearCartBtn.addEventListener("click", async () => {
        const cart = getActiveCart();
        if (cart.items.length === 0) return;
        const confirmed = await showCustomConfirm(
          "Savatchadagi barcha mahsulotlar o'chiriladi. Davom etasizmi?",
          "Savatni tozalash",
        );
        if (!confirmed) return;
        cart.items = [];
        renderCart();
      });
    }

    const removeCartBtn = document.getElementById("cart-remove-btn");
    if (removeCartBtn) {
      removeCartBtn.addEventListener("click", async () => {
        if (carts.length <= 1) {
          showToast("Kamida bitta savdo bo'lishi kerak!", "error");
          return;
        }
        const confirmed = await showCustomConfirm(
          `"Savdo ${activeCartIndex + 1}" ni o'chirishni xohlaysizmi?`,
          "Savdoni o'chirish",
        );
        if (!confirmed) return;
        carts.splice(activeCartIndex, 1);
        if (activeCartIndex >= carts.length) {
          activeCartIndex = carts.length - 1;
        }
        renderCartTabs();
        renderCart();
      });
    }

    // To'lash tugmasi
    const payBtn = document.getElementById("btn-pay");
    if (payBtn) {
      payBtn.addEventListener("click", openPaymentModal);
    }

    // To'lov modalini yopish
    const modalClose = document.getElementById("payment-modal-close");
    if (modalClose) {
      modalClose.addEventListener("click", closePaymentModal);
    }

    // Ustiga bosish orqali yopish
    const modalOverlay = document.getElementById("payment-modal");
    if (modalOverlay) {
      modalOverlay.addEventListener("click", (e) => {
        if (e.target === modalOverlay) closePaymentModal();
      });
    }

    // Shtrix-kod tinglovchi (USB skaner)
    document.addEventListener("keydown", handleBarcodeKey);

    // Tez qo'shish (quick-add) modali — noma'lum shtrix-kod skanerlanganda
    const qaForm = document.getElementById("quick-add-form");
    if (qaForm) {
      qaForm.addEventListener("submit", (e) => {
        e.preventDefault();
        submitQuickAdd();
      });
    }
    const qaClose = document.getElementById("quick-add-close");
    if (qaClose) qaClose.addEventListener("click", closeQuickAddModal);
    const qaCancel = document.getElementById("qa-cancel");
    if (qaCancel) qaCancel.addEventListener("click", closeQuickAddModal);
    const qaModal = document.getElementById("quick-add-modal");
    if (qaModal) {
      qaModal.addEventListener("click", (e) => {
        if (e.target === qaModal) closeQuickAddModal();
      });
      // Esc bilan yopish
      qaModal.addEventListener("keydown", (e) => {
        if (e.key === "Escape") closeQuickAddModal();
      });
    }

    // Dastlabki ko'rsatish
    renderCartTabs();
    renderCart();

    // Ma'lumotlarni yuklash
    fetchCategories();
    fetchProducts();

    // Tarix moduli
    initHistory();
  }

  async function refresh() {
    await Promise.all([fetchCategories(), fetchProducts()]);
  }

  // ---- Sotuv Tarixi ----
  let historyPage = 1;
  let historyLoading = false;
  let historyFilters = {
    search: "",
    startDate: "",
    endDate: "",
    paymentType: "",
    status: "",
    seller: "",
  };
  let sellersList = [];

  async function fetchSaleHistory(page = 1) {
    if (historyLoading) return;
    historyLoading = true;

    const listEl = document.getElementById("history-list");
    if (listEl) {
      listEl.innerHTML = getHistorySkeleton(6);
    }

    // Stats skeleton
    const statsEl = document.getElementById("history-stats");
    if (statsEl && !statsEl.querySelector(".hs-card")) {
      statsEl.innerHTML = getHistoryStatsSkeleton();
    }

    // Pagination tugmalarini disable qilish
    const paginationEl = document.getElementById("history-pagination");
    if (paginationEl) {
      paginationEl.querySelectorAll(".hp-btn").forEach((btn) => {
        btn.disabled = true;
        btn.classList.add("hp-disabled");
      });
    }

    try {
      const params = new URLSearchParams({ page, limit: 20 });
      if (currentBranch?._id) params.set("branch", currentBranch._id);
      if (historyFilters.search) params.set("search", historyFilters.search);
      if (historyFilters.startDate)
        params.set("startDate", historyFilters.startDate);
      if (historyFilters.endDate) params.set("endDate", historyFilters.endDate);
      if (historyFilters.paymentType)
        params.set("paymentType", historyFilters.paymentType);
      if (historyFilters.status) params.set("status", historyFilters.status);
      if (historyFilters.seller) params.set("seller", historyFilters.seller);

      const data = await fetchSalesNormalized(params);

      historyPage = page;

      // Bugungi savdo summasi uchun alohida so'rov (filtrsiz)
      const todayStr = getLocalDateKey();
      const todayParams = new URLSearchParams({
        page: 1,
        limit: 1,
        startDate: todayStr,
        endDate: todayStr,
      });
      if (currentBranch?._id) todayParams.set("branch", currentBranch._id);
      const todayData = await fetchSalesNormalized(todayParams);
      const todaySales = todayData?.statistics?.totalAmount || 0;

      renderHistoryStats(data.statistics, todaySales);
      renderHistoryList(data.sales);
      renderHistoryPagination(
        data.currentPage,
        data.totalPages,
        data.totalItems,
      );

      // Bugungi mahsulotlar jadvali va sotuvchi statistikasi (faqat birinchi sahifada)
      if (page === 1) {
        fetchTodayProducts();
        fetchSellerStats();
      }
    } catch (err) {
      console.error("Tarix yuklashda xato:", err);
      if (listEl) {
        listEl.innerHTML = `<div class="history-empty"><span class="material-icons">error_outline</span><span>Xatolik: ${err.message}</span></div>`;
      }
    } finally {
      historyLoading = false;
    }
  }

  function renderHistoryStats(stats, todaySales) {
    const el = document.getElementById("history-stats");
    if (!el || !stats) return;

    el.innerHTML = `
      <div class="hs-card">
        <span class="material-icons">receipt</span>
        <div class="hs-info">
          <span class="hs-value">${stats.totalSales || 0}</span>
          <span class="hs-label">Sotuvlar</span>
        </div>
      </div>
      <div class="hs-card">
        <span class="material-icons">account_balance_wallet</span>
        <div class="hs-info">
          <span class="hs-value">${formatNum(Math.round(stats.totalAmount || 0))}</span>
          <span class="hs-label">Jami summa</span>
        </div>
      </div>
      <div class="hs-card">
        <span class="material-icons">today</span>
        <div class="hs-info">
          <span class="hs-value">${formatNum(Math.round(todaySales || 0))}</span>
          <span class="hs-label">Bugungi savdo</span>
        </div>
      </div>
    `;
  }

  function renderHistoryList(sales) {
    const el = document.getElementById("history-list");
    if (!el) return;

    if (!sales || sales.length === 0) {
      el.innerHTML = `<div class="history-empty"><span class="material-icons">inbox</span><span>Sotuvlar topilmadi</span></div>`;
      return;
    }

    const paymentLabels = { cash: "Naqd", card: "Karta", mixed: "Aralash" };
    const statusLabels = {
      completed: "Tugallangan",
      cancelled: "Bekor qilingan",
      refunded: "Qaytarilgan",
    };
    const statusClasses = {
      completed: "hl-status-ok",
      cancelled: "hl-status-cancel",
      refunded: "hl-status-cancel",
    };

    el.innerHTML = sales
      .map((sale) => {
        const date = new Date(sale.saleDate || sale.createdAt);
        const dateStr = date.toLocaleDateString("uz-UZ", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        });
        const timeStr = date.toLocaleTimeString("uz-UZ", {
          hour: "2-digit",
          minute: "2-digit",
        });
        const sellerName = sale.seller?.fullName || "";
        const sellerBadge = sellerName
          ? `<span class="hl-badge hl-badge-seller"><span class="material-icons">person</span>${sellerName}</span>`
          : "";

        return `
        <div class="history-item" data-sale-id="${sale._id}">
          <div class="hi-left">
            <div class="hi-number">${sale.saleNumber}</div>
            <div class="hi-meta">
              <span class="hi-date"><span class="material-icons">schedule</span>${dateStr} ${timeStr}</span>
              ${sellerBadge}
              <span class="hl-badge hl-badge-payment"><span class="material-icons">${sale.paymentType === "cash" ? "payments" : sale.paymentType === "card" ? "credit_card" : "account_balance_wallet"}</span>${paymentLabels[sale.paymentType] || "To'lov"}</span>
            </div>
          </div>
          <div class="hi-right">
            <div class="hi-total">${formatNum(Math.round(sale.total))} <small>so'm</small></div>
            <span class="hl-status ${statusClasses[sale.status] || ""}">${statusLabels[sale.status] || sale.status}</span>
          </div>
          <div class="hi-actions">
            <button class="hi-print-btn" data-sale-id="${sale._id}" title="Chek chiqarish">
              <span class="material-icons">print</span>
            </button>
            ${
              sale.status !== "cancelled"
                ? `
              <button class="hi-cancel-btn" data-sale-id="${sale._id}" data-sale-number="${sale.saleNumber}" data-sale-total="${sale.total}" title="Bekor qilish">
                <span class="material-icons">delete</span>
              </button>
            `
                : ""
            }
          </div>
        </div>
      `;
      })
      .join("");

    // Click handlers — row click opens detail
    el.querySelectorAll(".history-item").forEach((item) => {
      item.addEventListener("click", (e) => {
        if (
          e.target.closest(".hi-print-btn") ||
          e.target.closest(".hi-cancel-btn")
        )
          return;
        openSaleDetail(item.dataset.saleId);
      });
    });

    // Print button handlers
    el.querySelectorAll(".hi-print-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        printSaleCheck(btn.dataset.saleId);
      });
    });

    // Cancel button handlers
    el.querySelectorAll(".hi-cancel-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openCancelConfirm(
          btn.dataset.saleId,
          btn.dataset.saleNumber,
          parseFloat(btn.dataset.saleTotal),
        );
      });
    });
  }

  function renderHistoryPagination(current, totalPages, totalItems) {
    const el = document.getElementById("history-pagination");
    if (!el || totalPages <= 1) {
      if (el)
        el.innerHTML =
          totalItems > 0
            ? `<span class="hp-info">${totalItems} ta sotuv</span>`
            : "";
      return;
    }

    const perPage = 20;
    const from = (current - 1) * perPage + 1;
    const to = Math.min(current * perPage, totalItems);

    let btns = "";

    // Birinchi sahifa + orqaga
    btns += `<button class="hp-btn${current === 1 ? " hp-disabled" : ""}" data-page="1" ${current === 1 ? "disabled" : ""}><span class="material-icons">first_page</span></button>`;
    btns += `<button class="hp-btn${current === 1 ? " hp-disabled" : ""}" data-page="${current - 1}" ${current === 1 ? "disabled" : ""}><span class="material-icons">chevron_left</span></button>`;

    // Sahifa raqamlari
    let pages = [];
    pages.push(1);
    if (current > 3) pages.push("...");
    for (
      let i = Math.max(2, current - 1);
      i <= Math.min(totalPages - 1, current + 1);
      i++
    ) {
      pages.push(i);
    }
    if (current < totalPages - 2) pages.push("...");
    if (totalPages > 1) pages.push(totalPages);

    for (const p of pages) {
      if (p === "...") {
        btns += `<span class="hp-dots">...</span>`;
      } else {
        btns += `<button class="hp-btn${p === current ? " hp-active" : ""}" data-page="${p}">${p}</button>`;
      }
    }

    // Oldinga + oxirgi sahifa
    btns += `<button class="hp-btn${current === totalPages ? " hp-disabled" : ""}" data-page="${current + 1}" ${current === totalPages ? "disabled" : ""}><span class="material-icons">chevron_right</span></button>`;
    btns += `<button class="hp-btn${current === totalPages ? " hp-disabled" : ""}" data-page="${totalPages}" ${current === totalPages ? "disabled" : ""}><span class="material-icons">last_page</span></button>`;

    el.innerHTML = `<span class="hp-info">${from}–${to} / ${formatNum(totalItems)}</span><div class="hp-buttons">${btns}</div>`;

    el.querySelectorAll(".hp-btn:not([disabled]):not(.hp-active)").forEach(
      (btn) => {
        btn.addEventListener("click", () =>
          fetchSaleHistory(parseInt(btn.dataset.page)),
        );
      },
    );
  }

  async function openSaleDetail(saleId) {
    const modal = document.getElementById("sale-detail-modal");
    const body = document.getElementById("sale-detail-body");
    const title = document.getElementById("sale-detail-title");
    if (!modal || !body) return;

    body.innerHTML = `<div class="history-loading"><span class="material-icons spin">sync</span><span>Yuklanmoqda...</span></div>`;
    modal.style.display = "flex";

    try {
      const res = await fetch(`${getServerUrl()}/api/sales/${saleId}`, {
        headers: getApiHeaders(),
      });
      const raw = await res.json();
      if (!res.ok) throw new Error(raw.error || raw.message || "Xato");
      const sale = normalizeSale(raw);

      if (title) title.textContent = `Sotuv #${sale.saleNumber}`;

      const date = new Date(sale.saleDate || sale.createdAt);
      const dateStr = date.toLocaleDateString("uz-UZ", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
      const timeStr = date.toLocaleTimeString("uz-UZ", {
        hour: "2-digit",
        minute: "2-digit",
      });

      const paymentLabels = { cash: "Naqd", card: "Karta", mixed: "Aralash" };
      const statusLabels = {
        completed: "Tugallangan",
        cancelled: "Bekor qilingan",
        refunded: "Qaytarilgan",
      };
      const detailStatusClasses = {
        completed: "hl-status-ok",
        cancelled: "hl-status-cancel",
        refunded: "hl-status-cancel",
      };

      body.innerHTML = `
        <div class="sd-section">
          <div class="sd-row"><span class="sd-label">Sana:</span><span>${dateStr} ${timeStr}</span></div>
          <div class="sd-row"><span class="sd-label">Sotuvchi:</span><span>${sale.seller?.fullName || "—"}</span></div>
          <div class="sd-row"><span class="sd-label">Filial:</span><span>${sale.branch?.name || "—"}</span></div>
          <div class="sd-row"><span class="sd-label">Holat:</span><span class="hl-status ${detailStatusClasses[sale.status] || ""}">${statusLabels[sale.status] || sale.status}</span></div>
        </div>

        <div class="sd-section">
          <div class="sd-section-title">Mahsulotlar</div>
          <div class="sd-items">
            ${sale.items
              .map(
                (item) => `
              <div class="sd-item">
                <div class="sd-item-name">${item.productName || item.product?.name || "—"}</div>
                <div class="sd-item-detail">
                  <span>${item.quantity} × ${formatNum(Math.round(item.unitPrice))}</span>
                  <span class="sd-item-total">${formatNum(Math.round(item.totalPrice))} so'm</span>
                </div>
              </div>
            `,
              )
              .join("")}
          </div>
        </div>

        <div class="sd-section sd-totals">
          <div class="sd-row"><span>Subtotal:</span><span>${formatNum(Math.round(sale.subtotal))} so'm</span></div>
          ${sale.tax ? `<div class="sd-row"><span>Xizmat haqi (${sale.taxPercent}%):</span><span>+${formatNum(Math.round(sale.taxAmount))} so'm</span></div>` : ""}
          ${sale.discount > 0 ? `<div class="sd-row"><span>Chegirma:</span><span>-${formatNum(Math.round(sale.discount))} ${sale.discountType === "percent" ? "%" : "so'm"}</span></div>` : ""}
          <div class="sd-row sd-total-row"><span>Jami:</span><span>${formatNum(Math.round(sale.total))} so'm</span></div>
        </div>

        <div class="sd-section">
          <div class="sd-row"><span class="sd-label">To'lov:</span><span>${paymentLabels[sale.paymentType] || "To'lov"}</span></div>
          ${
            sale.paymentType === "mixed" && sale.paymentDetails
              ? `
            <div class="sd-mixed">
              ${sale.paymentDetails.cash ? `<div class="sd-row"><span>Naqd:</span><span>${formatNum(Math.round(sale.paymentDetails.cash))} so'm</span></div>` : ""}
              ${sale.paymentDetails.card ? `<div class="sd-row"><span>Karta:</span><span>${formatNum(Math.round(sale.paymentDetails.card))} so'm</span></div>` : ""}
            </div>
          `
              : ""
          }
        </div>

        ${sale.notes ? `<div class="sd-section"><div class="sd-label">Izoh:</div><div class="sd-notes">${sale.notes}</div></div>` : ""}

        <div class="sd-actions">
          <button class="btn btn-primary btn-block sd-print-btn" data-sale-id="${sale._id}">
            <span class="material-icons">print</span>Chek chiqarish
          </button>
          ${
            sale.status !== "cancelled"
              ? `
            <button class="btn btn-danger-outline btn-block sd-cancel-btn" data-sale-id="${sale._id}" data-sale-number="${sale.saleNumber}" data-sale-total="${sale.total}">
              <span class="material-icons">delete</span>Bekor qilish
            </button>
          `
              : ""
          }
        </div>
      `;

      // Action button handlers
      const printBtn = body.querySelector(".sd-print-btn");
      if (printBtn)
        printBtn.addEventListener("click", () =>
          printSaleCheck(printBtn.dataset.saleId),
        );

      const cancelBtn = body.querySelector(".sd-cancel-btn");
      if (cancelBtn)
        cancelBtn.addEventListener("click", () =>
          openCancelConfirm(
            cancelBtn.dataset.saleId,
            cancelBtn.dataset.saleNumber,
            parseFloat(cancelBtn.dataset.saleTotal),
          ),
        );
    } catch (err) {
      body.innerHTML = `<div class="history-empty"><span class="material-icons">error_outline</span><span>${err.message}</span></div>`;
    }
  }

  async function fetchTodayProducts() {
    const section = document.getElementById("today-products-section");
    const body = document.getElementById("tp-body");
    if (!section || !body) return;

    // Loader ko'rsatish
    section.classList.remove("tp-hidden");
    body.innerHTML = `<div class="history-loading"><span class="material-icons spin">sync</span><span>Yuklanmoqda...</span></div>`;

    try {
      // Filter date ishlatish, aks holda bugungi sana
      const hasDateFilter = historyFilters.startDate || historyFilters.endDate;
      const todayStr = getLocalDateKey();
      const startDate = historyFilters.startDate || todayStr;
      const endDate = historyFilters.endDate || todayStr;

      const params = new URLSearchParams({ startDate, endDate, limit: 500 });
      if (currentBranch?._id) params.set("branch", currentBranch._id);

      // Sarlavhani yangilash
      const headerText = section.querySelector(".tp-header span:nth-child(2)");
      if (headerText) {
        headerText.textContent = hasDateFilter
          ? "Tanlangan davr sotilgan mahsulotlar"
          : "Bugungi sotilgan mahsulotlar";
      }

      const data = await fetchSalesNormalized(params);

      const sales = data.sales || [];
      if (sales.length === 0) {
        section.classList.add("tp-hidden");
        return;
      }

      // Mahsulotlarni aggregate qilish
      const productMap = new Map();
      for (const sale of sales) {
        if (sale.status === "cancelled") continue;
        for (const item of sale.items) {
          const name = item.productName || item.product?.name || "—";
          const unit = item.unit || item.product?.unit || "dona";
          const key = name;
          if (productMap.has(key)) {
            const p = productMap.get(key);
            p.quantity += item.quantity;
            p.total += item.totalPrice;
          } else {
            productMap.set(key, {
              name,
              unit,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              total: item.totalPrice,
            });
          }
        }
      }

      const products = Array.from(productMap.values()).sort(
        (a, b) => b.total - a.total,
      );
      const grandTotal = products.reduce((s, p) => s + p.total, 0);

      section.classList.remove("tp-hidden");
      body.innerHTML = `
        <table class="tp-table">
          <thead>
            <tr><th>Mahsulot</th><th>Soni</th><th>Narxi</th><th>Jami</th></tr>
          </thead>
          <tbody>
            ${products
              .map(
                (p) => `
              <tr>
                <td>${p.name}</td>
                <td>${p.quantity} ${p.unit}</td>
                <td>${formatNum(Math.round(p.unitPrice))}</td>
                <td>${formatNum(Math.round(p.total))}</td>
              </tr>
            `,
              )
              .join("")}
          </tbody>
          <tfoot>
            <tr><td>Jami</td><td></td><td></td><td>${formatNum(Math.round(grandTotal))}</td></tr>
          </tfoot>
        </table>
      `;
    } catch (err) {
      console.error("Mahsulotlar analitikasi xato:", err);
      section.classList.add("tp-hidden");
    }
  }

  async function fetchSellersList() {
    try {
      const res = await fetch(`${getServerUrl()}/api/workers?limit=200`, {
        headers: getApiHeaders(),
      });
      const data = await res.json();
      if (!res.ok) return;

      const list = (data.data || data.workers || data || []).map((w) => ({
        ...w,
        _id: w.id,
        fullName: w.name,
        branch: w.branch ? { ...w.branch, _id: w.branch.id } : null,
      }));
      const branchId = currentBranch?._id;
      sellersList = list.filter((w) => {
        const wBranch = w.branch?._id;
        return !branchId || wBranch === branchId;
      });

      // Dropdown ni yangilash
      const dropdown = document.querySelector(
        "#history-seller-filter .cs-dropdown",
      );
      if (dropdown) {
        dropdown.innerHTML =
          `<div class="cs-option cs-active" data-value="">Barchasi</div>` +
          sellersList
            .map(
              (w) =>
                `<div class="cs-option" data-value="${w._id}">${w.fullName || w.username || "—"}</div>`,
            )
            .join("");
      }
    } catch (err) {
      console.error("Sotuvchilar ro'yxatini yuklashda xato:", err);
    }
  }

  async function fetchSellerStats() {
    const section = document.getElementById("seller-stats-section");
    const body = document.getElementById("seller-stats-body");
    if (!section || !body) return;

    // Faqat sotuvchi tanlanganda ko'rsatish
    if (!historyFilters.seller) {
      section.classList.add("tp-hidden");
      return;
    }

    section.classList.remove("tp-hidden");
    body.innerHTML = `<div class="history-loading"><span class="material-icons spin">sync</span><span>Yuklanmoqda...</span></div>`;

    try {
      const todayStr = getLocalDateKey();
      const startDate = historyFilters.startDate || todayStr;
      const endDate = historyFilters.endDate || todayStr;

      const params = new URLSearchParams({
        startDate,
        endDate,
        limit: 500,
        status: "completed",
      });
      if (currentBranch?._id) params.set("branch", currentBranch._id);
      params.set("seller", historyFilters.seller);

      const data = await fetchSalesNormalized(params);

      const sales = data.sales || [];

      // Sotuvchi ismini topish
      const seller = sellersList.find((w) => w._id === historyFilters.seller);
      const sellerName = seller?.fullName || seller?.username || "Sotuvchi";

      // Sarlavhani yangilash
      const headerText = section.querySelector(".tp-header span:nth-child(2)");
      if (headerText)
        headerText.textContent = `${sellerName} — savdo statistikasi`;

      if (sales.length === 0) {
        body.innerHTML = `<div class="history-empty"><span class="material-icons">inbox</span><span>Yopilgan buyurtmalar topilmadi</span></div>`;
        return;
      }

      let grandTotal = 0;
      let grandTax = 0;

      for (const sale of sales) {
        grandTotal += sale.total || 0;
        grandTax += sale.tax ? sale.taxAmount || 0 : 0;
      }

      body.innerHTML = `
        <div class="seller-summary">
          <div class="ws-row">
            <span class="ws-label">Yopilgan buyurtmalar:</span>
            <span class="ws-value">${sales.length} ta</span>
          </div>
          <div class="ws-row">
            <span class="ws-label">Umumiy summa:</span>
            <span class="ws-value">${formatNum(Math.round(grandTotal))} so'm</span>
          </div>
          <div class="ws-row ws-highlight">
            <span class="ws-label">Xizmat haqi jami:</span>
            <span class="ws-value">${formatNum(Math.round(grandTax))} so'm</span>
          </div>
        </div>
      `;
    } catch (err) {
      console.error("Sotuvchi statistikasi xato:", err);
      section.classList.add("tp-hidden");
    }
  }

  async function printSaleCheck(saleId) {
    try {
      showToast("Chek tayyorlanmoqda...", "info");
      const res = await fetch(`${getServerUrl()}/api/sales/${saleId}`, {
        headers: getApiHeaders(),
      });
      const raw = await res.json();
      if (!res.ok) throw new Error(raw.error || raw.message || "Xato");
      const sale = normalizeSale(raw);

      // Qayta chop etishda ham QR qo'shamiz (chek har doim chiqadi)
      const rid = sale.id || sale._id || saleId;
      sale.receiptUrl = `${getServerUrl()}/r/${rid}`;
      sale.printReceipt = true;
      sale.printQr = true;

      if (typeof sendToBackend === "function") {
        sendToBackend({ type: "print-sale-check", payload: sale });
      } else {
        showToast("Printer ulanmagan", "error");
      }
    } catch (err) {
      showToast("Chek chiqarishda xato: " + err.message, "error");
    }
  }

  let _cancelSaleId = null;

  function openCancelConfirm(saleId, saleNumber, total) {
    _cancelSaleId = saleId;
    const modal = document.getElementById("cancel-confirm-modal");
    const info = document.getElementById("cancel-sale-info");
    const reasonInput = document.getElementById("cancel-reason-input");
    if (!modal) return;

    if (info)
      info.innerHTML = `<strong>#${saleNumber}</strong> — ${formatNum(Math.round(total))} so'm`;
    if (reasonInput) reasonInput.value = "";
    modal.style.display = "flex";
  }

  async function cancelSale() {
    if (!_cancelSaleId) return;

    const reason = (
      document.getElementById("cancel-reason-input")?.value || ""
    ).trim();
    const confirmBtn = document.getElementById("cancel-confirm-yes");
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.innerHTML =
        '<span class="material-icons spin">sync</span>Bekor qilinmoqda...';
    }

    try {
      // Yangi backend: bekor qilish = qaytarish (/return) — qoldiq tiklanadi
      const res = await fetch(
        `${getServerUrl()}/api/sales/${_cancelSaleId}/return`,
        {
          method: "POST",
          headers: { ...getApiHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({ reason }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || data.message || "Xato");

      showToast("Sotuv bekor qilindi", "success");
      document.getElementById("cancel-confirm-modal").style.display = "none";
      document.getElementById("sale-detail-modal").style.display = "none";
      _cancelSaleId = null;
      fetchSaleHistory(historyPage);
    } catch (err) {
      showToast("Bekor qilishda xato: " + err.message, "error");
    } finally {
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.innerHTML =
          '<span class="material-icons">delete</span>Bekor qilish';
      }
    }
  }

  function initHistory() {
    // Search
    const searchEl = document.getElementById("history-search");
    if (searchEl) {
      let debounce;
      searchEl.addEventListener("input", () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          historyFilters.search = searchEl.value.trim();
          fetchSaleHistory(1);
        }, 400);
      });
    }

    // Date filters — custom date picker
    const monthNames = [
      "Yanvar",
      "Fevral",
      "Mart",
      "Aprel",
      "May",
      "Iyun",
      "Iyul",
      "Avgust",
      "Sentabr",
      "Oktabr",
      "Noyabr",
      "Dekabr",
    ];
    const weekDays = ["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"];
    const todayDate = new Date();
    const todayStr = getLocalDateKey(todayDate);
    historyFilters.startDate = todayStr;
    historyFilters.endDate = todayStr;

    function formatDateLabel(val) {
      if (!val) return "Tanlang";
      const d = new Date(val + "T00:00:00");
      return d.toLocaleDateString("uz-UZ", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
    }

    function initCustomDatePicker(
      wrapperId,
      labelId,
      calId,
      filterKey,
      getMinDate,
      getMaxDate,
    ) {
      const wrap = document.getElementById(wrapperId);
      const label = document.getElementById(labelId);
      const calEl = document.getElementById(calId);
      if (!wrap || !calEl) return;

      let viewYear = todayDate.getFullYear();
      let viewMonth = todayDate.getMonth();
      let selectedDate = todayStr;

      if (label) label.textContent = formatDateLabel(todayStr);

      function renderCalendar() {
        const minDate = getMinDate ? getMinDate() : null;
        const maxDate = getMaxDate ? getMaxDate() : null;
        const firstDay = new Date(viewYear, viewMonth, 1);
        let startWeekday = firstDay.getDay() - 1;
        if (startWeekday < 0) startWeekday = 6;
        const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
        const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

        let daysHtml = "";
        // Previous month trailing days
        for (let i = startWeekday - 1; i >= 0; i--) {
          daysHtml += `<button class="cd-cal-day cd-other-month" data-date="" disabled>${prevMonthDays - i}</button>`;
        }
        // Current month days
        for (let d = 1; d <= daysInMonth; d++) {
          const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
          const isToday = dateStr === todayStr ? " cd-today" : "";
          const isSelected = dateStr === selectedDate ? " cd-selected" : "";
          const isDisabled =
            (minDate && dateStr < minDate) || (maxDate && dateStr > maxDate);
          daysHtml += `<button class="cd-cal-day${isToday}${isSelected}${isDisabled ? " cd-disabled" : ""}" data-date="${dateStr}" ${isDisabled ? "disabled" : ""}>${d}</button>`;
        }
        // Next month leading days
        const totalCells = startWeekday + daysInMonth;
        const remaining = totalCells % 7 === 0 ? 0 : 7 - (totalCells % 7);
        for (let i = 1; i <= remaining; i++) {
          daysHtml += `<button class="cd-cal-day cd-other-month" data-date="" disabled>${i}</button>`;
        }

        calEl.innerHTML = `
          <div class="cd-cal-header">
            <button class="cd-cal-nav" data-dir="-1"><span class="material-icons">chevron_left</span></button>
            <span class="cd-cal-title">${monthNames[viewMonth]} ${viewYear}</span>
            <button class="cd-cal-nav" data-dir="1"><span class="material-icons">chevron_right</span></button>
          </div>
          <div class="cd-cal-weekdays">${weekDays.map((w) => `<span>${w}</span>`).join("")}</div>
          <div class="cd-cal-days">${daysHtml}</div>
        `;

        // Nav buttons
        calEl.querySelectorAll(".cd-cal-nav").forEach((btn) => {
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const dir = parseInt(btn.dataset.dir);
            viewMonth += dir;
            if (viewMonth < 0) {
              viewMonth = 11;
              viewYear--;
            }
            if (viewMonth > 11) {
              viewMonth = 0;
              viewYear++;
            }
            renderCalendar();
          });
        });

        // Day buttons
        calEl.querySelectorAll(".cd-cal-day:not([disabled])").forEach((btn) => {
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            selectedDate = btn.dataset.date;
            if (label) label.textContent = formatDateLabel(selectedDate);
            historyFilters[filterKey] = selectedDate;
            wrap.classList.remove("cd-open");
            if (historyFilters.startDate && historyFilters.endDate) {
              fetchSaleHistory(1);
            } else if (!historyFilters.startDate && !historyFilters.endDate) {
              fetchSaleHistory(1);
            }
          });
        });
      }

      // Toggle calendar
      wrap.querySelector(".cd-display").addEventListener("click", (e) => {
        e.stopPropagation();
        // Close other pickers
        document.querySelectorAll(".custom-date.cd-open").forEach((el) => {
          if (el !== wrap) el.classList.remove("cd-open");
        });
        document
          .querySelectorAll(".custom-select.cs-open")
          .forEach((el) => el.classList.remove("cs-open"));
        const opening = !wrap.classList.contains("cd-open");
        wrap.classList.toggle("cd-open");
        if (opening) {
          // Sync view to selected date
          if (selectedDate) {
            const sd = new Date(selectedDate + "T00:00:00");
            viewYear = sd.getFullYear();
            viewMonth = sd.getMonth();
          }
          renderCalendar();
        }
      });

      // Close on outside click
      document.addEventListener("click", () =>
        wrap.classList.remove("cd-open"),
      );
      calEl.addEventListener("click", (e) => e.stopPropagation());
    }

    initCustomDatePicker(
      "history-date-start-wrap",
      "history-date-start-label",
      "history-date-start-cal",
      "startDate",
      null,
      () => historyFilters.endDate || todayStr,
    );
    initCustomDatePicker(
      "history-date-end-wrap",
      "history-date-end-label",
      "history-date-end-cal",
      "endDate",
      () => historyFilters.startDate || null,
      () => todayStr,
    );

    // Custom dropdown helper
    function initCustomSelect(elementId, filterKey) {
      const el = document.getElementById(elementId);
      if (!el) return;
      const csSelected = el.querySelector(".cs-selected");
      const csLabel = el.querySelector(".cs-label");

      csSelected.addEventListener("click", (e) => {
        e.stopPropagation();
        document
          .querySelectorAll(".custom-date.cd-open")
          .forEach((d) => d.classList.remove("cd-open"));
        document.querySelectorAll(".custom-select.cs-open").forEach((s) => {
          if (s !== el) s.classList.remove("cs-open");
        });
        el.classList.toggle("cs-open");
      });

      el.querySelectorAll(".cs-option").forEach((opt) => {
        opt.addEventListener("click", (e) => {
          e.stopPropagation();
          el.querySelectorAll(".cs-option").forEach((o) =>
            o.classList.remove("cs-active"),
          );
          opt.classList.add("cs-active");
          csLabel.textContent = opt.textContent;
          el.classList.remove("cs-open");
          historyFilters[filterKey] = opt.dataset.value;
          fetchSaleHistory(1);
        });
      });

      document.addEventListener("click", () => el.classList.remove("cs-open"));
    }

    initCustomSelect("history-payment-filter", "paymentType");
    initCustomSelect("history-status-filter", "status");

    // Sotuvchilar ro'yxatini yuklash va filterni ishga tushirish
    fetchSellersList().then(() => {
      initCustomSelect("history-seller-filter", "seller");
    });

    // Date preset dropdown
    const datePreset = document.getElementById("history-date-preset");
    const customRange = document.getElementById("cd-custom-range");
    const startLabel = document.getElementById("history-date-start-label");
    const endLabel = document.getElementById("history-date-end-label");
    if (datePreset) {
      const presetSelected = datePreset.querySelector(".cs-selected");
      const presetLabel = datePreset.querySelector(".cs-label");

      function applyDatePreset(value) {
        const now = new Date();
        let start, end;
        switch (value) {
          case "today":
            start = end = todayStr;
            break;
          case "yesterday": {
            const y = new Date(now);
            y.setDate(y.getDate() - 1);
            start = end = getLocalDateKey(y);
            break;
          }
          case "week": {
            const day = now.getDay();
            const diff = day === 0 ? 6 : day - 1;
            const mon = new Date(now);
            mon.setDate(mon.getDate() - diff);
            start = getLocalDateKey(mon);
            end = todayStr;
            break;
          }
          case "month":
            start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
            end = todayStr;
            break;
          case "custom":
            if (customRange) customRange.style.display = "flex";
            return;
        }
        if (customRange) customRange.style.display = "none";
        if (
          historyFilters.startDate === start &&
          historyFilters.endDate === end
        )
          return;
        historyFilters.startDate = start;
        historyFilters.endDate = end;
        if (startLabel) startLabel.textContent = formatDateLabel(start);
        if (endLabel) endLabel.textContent = formatDateLabel(end);
        fetchSaleHistory(1);
      }

      presetSelected.addEventListener("click", (e) => {
        e.stopPropagation();
        document
          .querySelectorAll(".custom-date.cd-open")
          .forEach((d) => d.classList.remove("cd-open"));
        document.querySelectorAll(".custom-select.cs-open").forEach((s) => {
          if (s !== datePreset) s.classList.remove("cs-open");
        });
        datePreset.classList.toggle("cs-open");
      });

      datePreset.querySelectorAll(".cs-option").forEach((opt) => {
        opt.addEventListener("click", (e) => {
          e.stopPropagation();
          datePreset
            .querySelectorAll(".cs-option")
            .forEach((o) => o.classList.remove("cs-active"));
          opt.classList.add("cs-active");
          presetLabel.textContent = opt.textContent;
          datePreset.classList.remove("cs-open");
          applyDatePreset(opt.dataset.value);
        });
      });

      document.addEventListener("click", () =>
        datePreset.classList.remove("cs-open"),
      );
    }

    // Detail modal close
    const detailClose = document.getElementById("sale-detail-close");
    if (detailClose)
      detailClose.addEventListener("click", () => {
        document.getElementById("sale-detail-modal").style.display = "none";
      });
    const detailModal = document.getElementById("sale-detail-modal");
    if (detailModal)
      detailModal.addEventListener("click", (e) => {
        if (e.target === detailModal) detailModal.style.display = "none";
      });

    // Cancel confirm modal
    const cancelModal = document.getElementById("cancel-confirm-modal");
    const cancelClose = document.getElementById("cancel-confirm-close");
    const cancelNo = document.getElementById("cancel-confirm-no");
    const cancelYes = document.getElementById("cancel-confirm-yes");
    const closeCancelModal = () => {
      if (cancelModal) cancelModal.style.display = "none";
      _cancelSaleId = null;
    };
    if (cancelClose) cancelClose.addEventListener("click", closeCancelModal);
    if (cancelNo) cancelNo.addEventListener("click", closeCancelModal);
    if (cancelModal)
      cancelModal.addEventListener("click", (e) => {
        if (e.target === cancelModal) closeCancelModal();
      });
    if (cancelYes) cancelYes.addEventListener("click", cancelSale);

    // Tab switch listener — kerakli ma'lumotni tab ochilganda yuklash
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.tab === "tarix") fetchSaleHistory(1);
      });
    });
  }

  async function refresh() {
    await Promise.all([fetchCategories(), fetchProducts()]);
  }

  function refreshHistoryIfActive() {
    const historyTab = document.getElementById("tab-tarix");
    if (historyTab && historyTab.classList.contains("active")) {
      fetchSaleHistory(historyPage || 1);
    }
  }

  // ---- Skeleton helpers ----
  function getProductsSkeleton(count = 12) {
    return `<div class="skeleton-product-grid">${Array(count)
      .fill(
        `
      <div class="skeleton-product-card">
        <div class="skeleton skeleton-img"></div>
        <div class="skeleton-body">
          <div class="skeleton skeleton-line w70"></div>
          <div class="skeleton skeleton-line w50"></div>
        </div>
      </div>
    `,
      )
      .join("")}</div>`;
  }

  function getHistorySkeleton(count = 6) {
    return `<div class="skeleton-history-list">${Array(count)
      .fill(
        `
      <div class="skeleton-history-item">
        <div class="skeleton-left">
          <div class="skeleton skeleton-line w120"></div>
          <div class="skeleton skeleton-line w80"></div>
        </div>
        <div class="skeleton-right">
          <div class="skeleton skeleton-line w80"></div>
          <div class="skeleton skeleton-line w60"></div>
        </div>
      </div>
    `,
      )
      .join("")}</div>`;
  }

  function getHistoryStatsSkeleton() {
    return Array(3)
      .fill(
        `
      <div class="skeleton-hs-card">
        <div class="skeleton skeleton-icon"></div>
        <div class="skeleton-info">
          <div class="skeleton skeleton-line w60"></div>
          <div class="skeleton skeleton-line w40"></div>
        </div>
      </div>
    `,
      )
      .join("");
  }

  // Umumiy API
  return {
    init,
    refresh,
    fetchProducts,
    renderCategories,
    initHistory,
    fetchSaleHistory,
    refreshHistoryIfActive,
  };
})();
