(() => {
  const root = document.querySelector(".orders-app");

  if (!root || !window.khai?.orders || !window.khai?.auth) {
    return;
  }

  const HEADERS = {
    code: ["codigo", "cod", "codigo producto", "codigo articulo", "r"],
    product: ["producto", "descripcion", "descripcion producto", "nombre", "articulo"],
    cost: ["precio costo", "costo", "precio de costo", "preciocosto", "p costo"],
    sale: ["precio venta", "venta", "precio de venta", "precioventa", "p venta"],
    stock: ["existencia", "existencias", "stock", "inventario", "inv actual"],
    min: ["inv minimo", "inventario minimo", "minimo", "stock minimo"],
    max: ["inv maximo", "inventario maximo", "maximo", "stock maximo"],
  };

  const state = {
    session: null,
    locations: [],
    selectedLocation: "",
    activeSubmodule: "",
    inventory: [],
    orderItems: [],
    orders: [],
    selectedInventoryCode: "",
    selectedOrderId: null,
    selectedOrderDetail: null,
  };

  const el = {
    sessionName: document.getElementById("ordersSessionName"),
    sessionRole: document.getElementById("ordersSessionRole"),
    submoduleButtons: Array.from(document.querySelectorAll("[data-orders-jump]")),
    submoduleSections: Array.from(document.querySelectorAll("[data-orders-section]")),
    locationSelect: document.getElementById("ordersLocationSelect"),
    reviewLocationSelect: document.getElementById("ordersReviewLocationSelect"),
    inventoryFile: document.getElementById("ordersInventoryFile"),
    inventoryMeta: document.getElementById("ordersInventoryMeta"),
    lowCount: document.getElementById("ordersLowCount"),
    mediumCount: document.getElementById("ordersMediumCount"),
    highCount: document.getElementById("ordersHighCount"),
    thresholdCard: document.getElementById("ordersThresholdCard"),
    thresholdContent: document.getElementById("ordersThresholdContent"),
    thresholdProduct: document.getElementById("ordersThresholdProduct"),
    thresholdMeta: document.getElementById("ordersThresholdMeta"),
    lowThreshold: document.getElementById("ordersLowThreshold"),
    mediumThreshold: document.getElementById("ordersMediumThreshold"),
    saveThreshold: document.getElementById("ordersSaveThreshold"),
    inventorySearch: document.getElementById("ordersInventorySearch"),
    statusFilter: document.getElementById("ordersStatusFilter"),
    inventoryBody: document.getElementById("ordersInventoryBody"),
    codeInput: document.getElementById("ordersCodeInput"),
    packsInput: document.getElementById("ordersPacksInput"),
    unitsInput: document.getElementById("ordersUnitsInput"),
    noteInput: document.getElementById("ordersNoteInput"),
    preview: document.getElementById("ordersPreview"),
    addLine: document.getElementById("ordersAddLine"),
    clearDraft: document.getElementById("ordersClearDraft"),
    draftBody: document.getElementById("ordersDraftBody"),
    submitButton: document.getElementById("ordersSubmitButton"),
    inboxCount: document.getElementById("ordersInboxCount"),
    inboxList: document.getElementById("ordersInboxList"),
    detail: document.getElementById("ordersDetail"),
    detailEmpty: document.getElementById("ordersDetailEmpty"),
    detailContent: document.getElementById("ordersDetailContent"),
    detailTitle: document.getElementById("ordersDetailTitle"),
    detailMeta: document.getElementById("ordersDetailMeta"),
    detailStatus: document.getElementById("ordersDetailStatus"),
    detailNote: document.getElementById("ordersDetailNote"),
    detailActions: document.getElementById("ordersDetailActions"),
    detailBody: document.getElementById("ordersDetailBody"),
    toast: document.getElementById("ordersToast"),
  };

  let toastTimer;
  const params = new URLSearchParams(window.location.search);
  const orderIdFromUrl = Number(params.get("order") || 0);

  void init();

  async function init() {
    state.session = await window.khai.auth.getSession();

    if (!state.session) {
      window.location.replace("./login.html?next=orders");
      return;
    }

    const catalog = await window.khai.app?.getCatalog?.();
    const allLocations = Array.isArray(catalog?.locations) ? catalog.locations : [];
    state.locations = state.session.isSuperuser
      ? allLocations
      : allLocations.filter((location) => (state.session.locationAccess || []).includes(location.value));
    state.selectedLocation = state.locations[0]?.value || "";

    if (orderIdFromUrl > 0) {
      await syncLocationFromRequestedOrder(orderIdFromUrl);
    }

    renderSession();
    renderLocationSelect();
    bind();

    if (orderIdFromUrl > 0) {
      activateSubmodule("review", { scroll: false });
    } else {
      activateSubmodule("", { scroll: false });
    }

    await refreshLocationData({ preferredOrderId: orderIdFromUrl });
  }

  function bind() {
    el.submoduleButtons.forEach((button) => {
      button.addEventListener("click", () => {
        activateSubmodule(button.dataset.ordersJump);
      });
    });
    el.locationSelect.addEventListener("change", async () => {
      await handleLocationChange(el.locationSelect.value);
    });
    el.reviewLocationSelect?.addEventListener("change", async () => {
      await handleLocationChange(el.reviewLocationSelect.value);
    });
    el.inventoryFile.addEventListener("change", handleInventoryUpload);
    el.inventorySearch.addEventListener("input", renderInventory);
    el.statusFilter.addEventListener("change", renderInventory);
    el.inventoryBody.addEventListener("click", handleInventoryActions);
    el.inventoryBody.addEventListener("dblclick", handleInventoryDoubleClick);
    el.packsInput.addEventListener("input", renderPreview);
    el.unitsInput.addEventListener("input", renderPreview);
    el.addLine.addEventListener("click", addDraftLine);
    el.clearDraft.addEventListener("click", clearDraft);
    el.draftBody.addEventListener("click", handleDraftActions);
    el.submitButton.addEventListener("click", submitOrder);
    el.saveThreshold.addEventListener("click", saveThresholds);
    el.inboxList.addEventListener("click", handleInboxSelection);
    el.detailActions.addEventListener("click", handleOrderStatusChange);
  }

  function renderSession() {
    el.sessionName.textContent = state.session.displayName || state.session.username;
    el.sessionRole.textContent = state.session.isSuperuser
      ? "Superusuario con acceso a todos los locales"
      : `Usuario operativo asignado a ${state.locations.length} local${state.locations.length === 1 ? "" : "es"}`;
  }

  function renderLocationSelect() {
    const optionsMarkup = state.locations
      .map((location) => `<option value="${escapeHtml(location.value)}">${escapeHtml(location.label)}</option>`)
      .join("");

    el.locationSelect.innerHTML = optionsMarkup;

    if (el.reviewLocationSelect) {
      el.reviewLocationSelect.innerHTML = optionsMarkup;
    }

    syncLocationSelects();
  }

  async function refreshLocationData(options = {}) {
    if (!state.selectedLocation) {
      return;
    }

    try {
      const [inventoryPayload, ordersPayload] = await Promise.all([
        window.khai.orders.getInventory({ locationValue: state.selectedLocation }),
        window.khai.orders.list({ locationValue: state.selectedLocation }),
      ]);

      state.inventory = Array.isArray(inventoryPayload?.items) ? inventoryPayload.items : [];
      state.orders = Array.isArray(ordersPayload?.items) ? ordersPayload.items : [];
      state.selectedInventoryCode = state.inventory.some((item) => item.code === state.selectedInventoryCode)
        ? state.selectedInventoryCode
        : "";
      renderInventoryMeta(inventoryPayload);
      renderInventory();
      renderThresholdCard();
      renderPreview();
      renderDraft();
      renderOrders(options.preferredOrderId);
    } catch (error) {
      showToast(error?.message || "No pude cargar el modulo de pedidos.", "err");
    }
  }

  async function handleInventoryUpload(event) {
    const file = event.target.files[0];

    if (!file) {
      return;
    }

    if (typeof XLSX === "undefined") {
      showToast("No pude cargar la libreria de planillas.", "err");
      return;
    }

    try {
      showToast(`Procesando inventario de ${resolveLocationLabel(state.selectedLocation)}...`, "warn");
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
      const inventoryItems = parseRows(rows);

      if (!inventoryItems.length) {
        throw new Error("No encontre columnas validas de codigo y producto en el archivo.");
      }

      const payload = await window.khai.orders.saveInventory({
        locationValue: state.selectedLocation,
        fileName: file.name,
        items: inventoryItems,
      });

      state.inventory = Array.isArray(payload?.items) ? payload.items : [];
      state.selectedInventoryCode = "";
      renderInventoryMeta(payload);
      renderInventory();
      renderThresholdCard();
      renderPreview();
      showToast(`Inventario cargado para ${resolveLocationLabel(state.selectedLocation)}.`, "ok");
    } catch (error) {
      showToast(error?.message || "No pude procesar el inventario.", "err");
    } finally {
      el.inventoryFile.value = "";
    }
  }

  function parseRows(rows) {
    return rows
      .map((row) => {
        const rawCode = readCell(row, HEADERS.code);
        const rawProduct = readCell(row, HEADERS.product);

        if (!rawCode || !rawProduct) {
          return null;
        }

        const code = cleanCode(rawCode);
        const product = String(rawProduct).trim();
        const stock = parseNumberValue(readCell(row, HEADERS.stock));
        const cost = parseNumberValue(readCell(row, HEADERS.cost));
        const sale = parseNumberValue(readCell(row, HEADERS.sale));
        const minStock = parseNumberValue(readCell(row, HEADERS.min));
        const maxStock = parseNumberValue(readCell(row, HEADERS.max));
        const pcs = unitsFromProduct(product);

        if (!code || !product) {
          return null;
        }

        return {
          code,
          product,
          pcs,
          stock,
          cost,
          sale,
          minStock,
          maxStock,
        };
      })
      .filter(Boolean);
  }

  function readCell(row, candidates) {
    for (const [key, value] of Object.entries(row)) {
      if (candidates.includes(normalizeText(key))) {
        return value;
      }
    }

    return "";
  }

  function normalizeText(value) {
    return String(value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, " ")
      .trim()
      .toLowerCase();
  }

  function cleanCode(value) {
    return String(value ?? "")
      .trim()
      .toUpperCase()
      .replace(/\.0+$/, "")
      .replace(/\s+/g, "")
      .replace(/^LR/, "");
  }

  function parseNumberValue(value) {
    const normalized = String(value ?? "").trim();
    const parsed = Number(normalized.replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, ""));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function unitsFromProduct(product) {
    const match = String(product ?? "").match(/\/\s*(\d+(?:[.,]\d+)?)\s*(?=\/|$)/);
    return match ? parseInt(match[1].replace(/[^\d]/g, ""), 10) || 0 : 0;
  }

  function renderInventoryMeta(payload) {
    const summary = payload?.summary || { low: 0, medium: 0, high: 0 };
    el.lowCount.textContent = String(summary.low || 0);
    el.mediumCount.textContent = String(summary.medium || 0);
    el.highCount.textContent = String(summary.high || 0);

    if (!payload?.fileName) {
      el.inventoryMeta.textContent = `Aun no hay inventario cargado para ${resolveLocationLabel(state.selectedLocation)}.`;
      return;
    }

    el.inventoryMeta.textContent = `${resolveLocationLabel(state.selectedLocation)} | ${payload.fileName} | ${payload.totalItems} producto(s) | actualizado por ${payload.uploadedBy || "sistema"}.`;
  }

  function getFilteredInventory() {
    const query = normalizeText(el.inventorySearch.value);
    const statusFilter = el.statusFilter.value;

    return state.inventory.filter((item) => {
      if (statusFilter !== "all" && item.stockStatus !== statusFilter) {
        return false;
      }

      if (!query) {
        return true;
      }

      return normalizeText(`${item.code} ${item.product}`).includes(query);
    });
  }

  function renderInventory() {
    const items = getFilteredInventory();

    if (!items.length) {
      el.inventoryBody.innerHTML = `<tr><td colspan="8" class="orders-empty">No hay productos que coincidan con el filtro activo.</td></tr>`;
      return;
    }

    el.inventoryBody.innerHTML = items.map((item) => `
      <tr class="${item.code === state.selectedInventoryCode ? "is-selected" : ""}" data-inventory-code="${escapeHtml(item.code)}">
        <td>${escapeHtml(item.code)}</td>
        <td>${escapeHtml(item.product)}</td>
        <td>${numberFmt(item.pcs)}</td>
        <td>${numberFmt(item.stock)}</td>
        <td><span class="orders-status-pill orders-status-pill--${escapeHtml(item.stockStatus)}">${escapeHtml(item.stockStatusLabel)}</span></td>
        <td>${numberFmt(item.lowThresholdUnits)}</td>
        <td>${numberFmt(item.mediumThresholdUnits)}</td>
        <td>
          <div class="orders-inline-actions">
            <button class="button button--ghost" type="button" data-configure-product="${escapeHtml(item.code)}">Configurar</button>
            <button class="button button--secondary" type="button" data-add-product="${escapeHtml(item.code)}">Agregar</button>
          </div>
        </td>
      </tr>
    `).join("");
  }

  function handleInventoryActions(event) {
    const configureButton = event.target.closest("[data-configure-product]");
    const addButton = event.target.closest("[data-add-product]");

    if (configureButton) {
      state.selectedInventoryCode = configureButton.dataset.configureProduct;
      renderInventory();
      renderThresholdCard();
      renderPreview();
    }

    if (addButton) {
      prefillBuilder(addButton.dataset.addProduct);
    }
  }

  function handleInventoryDoubleClick(event) {
    const row = event.target.closest("[data-inventory-code]");

    if (!row) {
      return;
    }

    prefillBuilder(row.dataset.inventoryCode);
  }

  function getSelectedInventoryItem() {
    const code = state.selectedInventoryCode;
    return state.inventory.find((item) => item.code === code) || null;
  }

  function renderThresholdCard() {
    const item = getSelectedInventoryItem();

    if (!item) {
      el.thresholdContent.hidden = true;
      return;
    }

    el.thresholdContent.hidden = false;
    el.thresholdProduct.textContent = `${item.code} | ${item.product}`;
    el.thresholdMeta.textContent = `Stock actual ${numberFmt(item.stock)} | PCS ${numberFmt(item.pcs)} | ${item.stockStatusLabel}`;
    el.lowThreshold.value = String(item.lowThresholdUnits || 0);
    el.mediumThreshold.value = String(item.mediumThresholdUnits || 0);
  }

  async function saveThresholds() {
    const item = getSelectedInventoryItem();

    if (!item) {
      showToast("Selecciona primero un producto del inventario.", "warn");
      return;
    }

    try {
      const payload = await window.khai.orders.updateThreshold({
        locationValue: state.selectedLocation,
        code: item.code,
        lowStockUnits: el.lowThreshold.value,
        mediumStockUnits: el.mediumThreshold.value,
      });

      state.inventory = Array.isArray(payload?.items) ? payload.items : state.inventory;
      renderInventoryMeta(payload);
      renderInventory();
      renderThresholdCard();
      renderPreview();
      showToast(`Umbrales guardados para ${item.code}.`, "ok");
    } catch (error) {
      showToast(error?.message || "No pude guardar los umbrales.", "err");
    }
  }

  function prefillBuilder(code) {
    const item = state.inventory.find((entry) => entry.code === code);

    if (!item) {
      return;
    }

    state.selectedInventoryCode = item.code;
    el.codeInput.value = item.code;
    el.packsInput.value = "";
    el.unitsInput.value = "";
    renderInventory();
    renderThresholdCard();
    renderPreview();
    el.packsInput.focus();
  }

  function renderPreview() {
    const item = getSelectedInventoryItem();
    const packs = Math.max(0, Number(el.packsInput.value || 0));
    const units = Math.max(0, Number(el.unitsInput.value || 0));

    if (!item) {
      el.preview.textContent = "Selecciona un producto desde la tabla para preparar la linea del pedido.";
      return;
    }

    const total = packs * item.pcs + units;
    el.preview.innerHTML = `
      <strong>${escapeHtml(item.code)} | ${escapeHtml(item.product)}</strong><br>
      Stock actual: ${numberFmt(item.stock)} | PCS por embalaje: ${numberFmt(item.pcs)} | Total pedido: ${numberFmt(total)}
    `;
  }

  function addDraftLine() {
    const item = getSelectedInventoryItem();

    if (!item) {
      showToast("Selecciona un producto valido para agregarlo al pedido.", "warn");
      return;
    }

    const requestedPacks = Math.max(0, Number(el.packsInput.value || 0));
    const requestedUnits = Math.max(0, Number(el.unitsInput.value || 0));
    const totalRequestedUnits = requestedPacks * item.pcs + requestedUnits;

    if (totalRequestedUnits <= 0) {
      showToast("Debes indicar embalajes, unidades o ambos.", "warn");
      return;
    }

    const existing = state.orderItems.find((line) => line.code === item.code);

    if (existing) {
      existing.requestedPacks += requestedPacks;
      existing.requestedUnits += requestedUnits;
      existing.totalRequestedUnits += totalRequestedUnits;
    } else {
      state.orderItems.push({
        code: item.code,
        product: item.product,
        pcs: item.pcs,
        currentStock: item.stock,
        requestedPacks,
        requestedUnits,
        totalRequestedUnits,
      });
    }

    el.codeInput.value = "";
    el.packsInput.value = "";
    el.unitsInput.value = "";
    state.selectedInventoryCode = "";
    renderInventory();
    renderThresholdCard();
    renderPreview();
    renderDraft();
  }

  function renderDraft() {
    if (!state.orderItems.length) {
      el.draftBody.innerHTML = `<tr><td colspan="4" class="orders-empty">Todavia no hay lineas en el pedido.</td></tr>`;
      return;
    }

    el.draftBody.innerHTML = state.orderItems.map((line) => `
      <tr>
        <td>${escapeHtml(line.code)}</td>
        <td>${escapeHtml(line.product)}</td>
        <td>${numberFmt(line.totalRequestedUnits)}</td>
        <td><button class="button button--ghost" type="button" data-remove-draft="${escapeHtml(line.code)}">Quitar</button></td>
      </tr>
    `).join("");
  }

  function handleDraftActions(event) {
    const button = event.target.closest("[data-remove-draft]");

    if (!button) {
      return;
    }

    state.orderItems = state.orderItems.filter((line) => line.code !== button.dataset.removeDraft);
    renderDraft();
  }

  function clearDraft() {
    state.orderItems = [];
    el.noteInput.value = "";
    renderDraft();
  }

  async function submitOrder() {
    if (!state.orderItems.length) {
      showToast("Agrega al menos una linea antes de enviar el pedido.", "warn");
      return;
    }

    try {
      const order = await window.khai.orders.createOrder({
        locationValue: state.selectedLocation,
        note: el.noteInput.value,
        lines: state.orderItems,
      });

      clearDraft();
      await refreshLocationData({ preferredOrderId: order?.id || 0 });
      window.dispatchEvent(new CustomEvent("khai:refresh-notifications"));
      showToast("Pedido enviado correctamente.", "ok");
    } catch (error) {
      showToast(error?.message || "No pude enviar el pedido.", "err");
    }
  }

  function renderOrders(preferredOrderId = 0) {
    el.inboxCount.textContent = String(state.orders.length || 0);

    if (!state.orders.length) {
      el.inboxList.innerHTML = `<div class="orders-empty">No hay pedidos registrados para este local.</div>`;
      renderOrderDetail(null);
      return;
    }

    const nextSelectedId = state.orders.some((item) => item.id === preferredOrderId)
      ? preferredOrderId
      : state.orders.some((item) => item.id === state.selectedOrderId)
        ? state.selectedOrderId
        : state.orders[0].id;

    state.selectedOrderId = nextSelectedId;
    el.inboxList.innerHTML = state.orders.map((order) => `
      <article class="orders-inbox-item ${order.id === state.selectedOrderId ? "is-selected" : ""}" data-order-id="${order.id}">
        <div class="orders-inbox-item__top">
          <strong>${escapeHtml(order.createdByDisplayName)}</strong>
          <span class="orders-status-pill orders-status-pill--${escapeHtml(resolveOrderTone(order.statusKey))}">${escapeHtml(order.statusLabel)}</span>
        </div>
        <div class="orders-inbox-item__meta">
          <span>${escapeHtml(formatDate(order.createdAt))}</span>
          <span>${numberFmt(order.lineCount)} linea(s)</span>
        </div>
      </article>
    `).join("");

    void loadOrderDetail(state.selectedOrderId);
  }

  function handleInboxSelection(event) {
    const card = event.target.closest("[data-order-id]");

    if (!card) {
      return;
    }

    state.selectedOrderId = Number(card.dataset.orderId);
    renderOrders(state.selectedOrderId);
  }

  async function loadOrderDetail(orderId) {
    if (!orderId) {
      renderOrderDetail(null);
      return;
    }

    try {
      state.selectedOrderDetail = await window.khai.orders.get({ orderId });
      renderOrderDetail(state.selectedOrderDetail);
    } catch (error) {
      showToast(error?.message || "No pude abrir el detalle del pedido.", "err");
    }
  }

  function renderOrderDetail(order) {
    if (!order) {
      el.detailEmpty.hidden = false;
      el.detailContent.hidden = true;
      return;
    }

    el.detailEmpty.hidden = true;
    el.detailContent.hidden = false;
    el.detailTitle.textContent = `${order.locationLabel} | Pedido #${order.id}`;
    el.detailMeta.textContent = `${order.createdByDisplayName} | ${formatDate(order.createdAt)}`;
    el.detailStatus.textContent = order.statusLabel;
    el.detailStatus.className = `orders-badge orders-status-pill orders-status-pill--${resolveOrderTone(order.statusKey)}`;
    el.detailNote.textContent = order.note || "Sin observaciones.";
    el.detailActions.hidden = !state.session.isSuperuser;
    el.detailBody.innerHTML = order.lines.map((line) => `
      <tr>
        <td>${escapeHtml(line.code)}</td>
        <td>${escapeHtml(line.product)}</td>
        <td>${numberFmt(line.totalRequestedUnits)}</td>
        <td>${numberFmt(line.currentStock)}</td>
      </tr>
    `).join("");
  }

  async function handleOrderStatusChange(event) {
    const button = event.target.closest("[data-order-status]");

    if (!button || !state.selectedOrderId) {
      return;
    }

    try {
      await window.khai.orders.updateStatus({
        orderId: state.selectedOrderId,
        statusKey: button.dataset.orderStatus,
      });
      await refreshLocationData({ preferredOrderId: state.selectedOrderId });
      window.dispatchEvent(new CustomEvent("khai:refresh-notifications"));
      showToast("Estado del pedido actualizado.", "ok");
    } catch (error) {
      showToast(error?.message || "No pude actualizar el estado.", "err");
    }
  }

  function resolveLocationLabel(locationValue) {
    return state.locations.find((location) => location.value === locationValue)?.label || locationValue;
  }

  function resolveOrderTone(statusKey) {
    if (statusKey === "pending") return "low";
    if (statusKey === "reviewed") return "medium";
    return "high";
  }

  function formatDate(value) {
    if (!value) {
      return "Ahora";
    }

    const normalized = String(value).replace(" ", "T");
    const date = new Date(normalized);

    if (Number.isNaN(date.getTime())) {
      return value;
    }

    return date.toLocaleString("es-CL");
  }

  function numberFmt(value) {
    return Number(value || 0).toLocaleString("es-CL");
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(message, type = "") {
    clearTimeout(toastTimer);
    el.toast.textContent = String(message || "");
    el.toast.className = ["orders-toast", "show", type].filter(Boolean).join(" ");
    toastTimer = setTimeout(() => {
      el.toast.className = "orders-toast";
    }, 2800);
  }

  async function syncLocationFromRequestedOrder(orderId) {
    try {
      const order = await window.khai.orders.get({ orderId });

      if (!order?.locationValue) {
        return;
      }

      const hasLocationAccess = state.locations.some((location) => location.value === order.locationValue);

      if (hasLocationAccess) {
        state.selectedLocation = order.locationValue;
      }
    } catch (error) {
      showToast(error?.message || "No pude ubicar el pedido solicitado.", "err");
    }
  }

  function activateSubmodule(key, options = {}) {
    const normalizedKey = String(key || "").trim();
    const targetSections = el.submoduleSections.filter((section) => section.dataset.ordersSection === normalizedKey);
    const target = targetSections[0] || null;
    state.activeSubmodule = target ? normalizedKey : "";

    el.submoduleButtons.forEach((button) => {
      const isActive = button.dataset.ordersJump === state.activeSubmodule;
      button.setAttribute("aria-pressed", isActive ? "true" : "false");
    });

    el.submoduleSections.forEach((section) => {
      section.hidden = section.dataset.ordersSection !== state.activeSubmodule;
    });

    if (!target) {
      return;
    }

    target.classList.remove("orders-section-focus");
    void target.offsetWidth;
    target.classList.add("orders-section-focus");

    window.setTimeout(() => {
      target.classList.remove("orders-section-focus");
    }, 950);

    if (options.scroll === false) {
      return;
    }

    target.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  async function handleLocationChange(locationValue) {
    if (locationValue !== state.selectedLocation) {
      state.orderItems = [];
    }

    state.selectedLocation = locationValue;
    syncLocationSelects();
    await refreshLocationData();
  }

  function syncLocationSelects() {
    if (el.locationSelect) {
      el.locationSelect.value = state.selectedLocation;
    }

    if (el.reviewLocationSelect) {
      el.reviewLocationSelect.value = state.selectedLocation;
    }
  }
})();
