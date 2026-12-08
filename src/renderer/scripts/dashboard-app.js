(() => {
  const root = document.querySelector(".log-app");

  if (!root) {
    return;
  }

  const LOCATIONS = [
    { value: "KM90-1", label: "KM90-1", sheet: "KM90-1" },
    { value: "KM90-2", label: "KM90-2", sheet: "KM90-2" },
    { value: "ALMARZA", label: "Almarza", sheet: "ALMARZA" },
    { value: "SANTA_MARIA", label: "Santa Maria", sheet: "STA MARIA" },
    { value: "TEMUCO", label: "Temuco", sheet: "TEMUCO" },
    { value: "TALCA", label: "Talca", sheet: "TALCA" },
  ];
  const HEADERS = {
    code: ["codigo", "cod", "codigo producto", "codigo articulo", "r"],
    product: ["producto", "descripcion", "descripcion producto", "nombre", "articulo"],
    cost: ["precio costo", "costo", "precio de costo", "preciocosto", "p costo"],
    sale: ["precio venta", "venta", "precio de venta", "precioventa", "p venta"],
    stock: ["existencia", "existencias", "stock", "inventario", "inv actual"],
  };
  const api = window.khai?.dashboard || null;
  const fileApi = window.khai?.files || null;
  const historyApi = window.khai?.history || null;

  const state = {
    bases: {},
    inventory: [],
    mapsByLocation: new Map(),
    lines: [],
    preview: null,
    editingLineId: null,
    headerLocked: false,
    inventoryView: {
      sortKey: "location",
      sortDir: "asc",
    },
  };

  const el = {
    fileInput: gid("fileInput"),
    inventoryLocation: gid("inventoryLocation"),
    inventorySourceList: gid("inventorySourceList"),
    fileMeta: gid("fileMeta"),
    inventoryStatus: gid("inventoryStatus"),
    statProducts: gid("statProducts"),
    statLines: gid("statLines"),
    statPacks: gid("statPacks"),
    statUnits: gid("statUnits"),
    destination: gid("destination"),
    movementDate: gid("movementDate"),
    configSummary: gid("configSummary"),
    headerState: gid("headerState"),
    toggleHeaderLock: gid("toggleHeaderLock"),
    focusBuilder: gid("focusBuilder"),
    clearMovement: gid("clearMovement"),
    exportXlsx: gid("exportXlsx"),
    lineOrigin: gid("lineOrigin"),
    codeInput: gid("codeInput"),
    packsInput: gid("packsInput"),
    unitsInput: gid("unitsInput"),
    addLine: gid("addLine"),
    cancelEdit: gid("cancelEdit"),
    builderCard: gid("builderCard"),
    builderMode: gid("builderMode"),
    preview: gid("preview"),
    sheetBand: gid("sheetBand"),
    sheetTag: gid("sheetTag"),
    totalLabelCell: gid("totalLabelCell"),
    emptySheet: gid("emptySheet"),
    sheetWrap: gid("sheetWrap"),
    movementBody: gid("movementBody"),
    totalPacksCell: gid("totalPacksCell"),
    totalLooseUnitsCell: gid("totalLooseUnitsCell"),
    totalUnitsCell: gid("totalUnitsCell"),
    inventorySearch: gid("inventorySearch"),
    inventoryClearFilters: gid("inventoryClearFilters"),
    inventoryLocationFilter: gid("inventoryLocationFilter"),
    inventoryCodeFilter: gid("inventoryCodeFilter"),
    inventoryProductFilter: gid("inventoryProductFilter"),
    inventoryPcsFilter: gid("inventoryPcsFilter"),
    inventoryStockFilter: gid("inventoryStockFilter"),
    inventoryCostFilter: gid("inventoryCostFilter"),
    inventorySaleFilter: gid("inventorySaleFilter"),
    inventoryCount: gid("inventoryCount"),
    inventoryBody: gid("inventoryBody"),
    toast: gid("toast"),
    confirmModal: gid("confirmModal"),
    cancelModal: gid("cancelModal"),
    confirmUnlock: gid("confirmUnlock"),
  };

  const inventorySortButtons = Array.from(root.querySelectorAll("[data-inventory-sort]"));
  const inventorySortIndicators = new Map(
    Array.from(root.querySelectorAll("[data-sort-indicator]")).map((node) => [node.dataset.sortIndicator, node]),
  );

  let toastTimer;
  let persistTimer;

  void init();

  async function init() {
    const session = await window.khai?.auth?.getSession?.();

    if (!session) {
      window.location.replace("./login.html?next=dashboard");
      return;
    }

    fillSelects();
    applyDefaults();
    setModalOpen(false);
    const restored = await restoreSession();
    syncLineOriginSelect();
    updateConfigSummary();
    updateBand();
    updateInventoryMeta();
    renderSourceList();
    renderInventory();
    renderMovement();
    renderPreview();
    updateStats();
    updateBuilderMode();
    updateHeaderLockUI();
    bind();

    if (restored) {
      toast("Sesion recuperada desde SQLite.", "ok");
    }
  }

  function bind() {
    el.fileInput.addEventListener("change", loadInventory);
    el.inventorySourceList.addEventListener("click", handleSourceActions);
    [el.destination, el.movementDate].forEach((field) => {
      field.addEventListener("change", handleConfigChange);
      field.addEventListener("input", handleConfigChange);
    });
    el.toggleHeaderLock.addEventListener("click", handleHeaderLockToggle);
    el.focusBuilder.addEventListener("click", () => {
      el.builderCard.scrollIntoView({ behavior: "smooth", block: "center" });
      if (el.lineOrigin.value) {
        el.lineOrigin.focus();
        return;
      }
      el.codeInput.focus();
    });
    el.clearMovement.addEventListener("click", clearMovement);
    el.exportXlsx.addEventListener("click", downloadXlsx);
    el.lineOrigin.addEventListener("change", handleLineOriginChange);
    [el.codeInput, el.packsInput, el.unitsInput].forEach((field) => {
      field.addEventListener("input", handleBuilderInput);
    });
    el.codeInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        el.packsInput.focus();
      }
    });
    [el.packsInput, el.unitsInput].forEach((field) => {
      field.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          addLine();
        }
      });
    });
    el.addLine.addEventListener("click", addLine);
    el.cancelEdit.addEventListener("click", cancelEdit);
    el.movementBody.addEventListener("click", handleMovementActions);
    el.inventorySearch.addEventListener("input", renderInventory);
    el.inventoryClearFilters.addEventListener("click", clearInventoryFilters);
    [
      el.inventoryLocationFilter,
      el.inventoryCodeFilter,
      el.inventoryProductFilter,
      el.inventoryPcsFilter,
      el.inventoryStockFilter,
      el.inventoryCostFilter,
      el.inventorySaleFilter,
    ].forEach((field) => field.addEventListener("input", renderInventory));
    inventorySortButtons.forEach((button) => {
      button.addEventListener("click", () => handleInventorySort(button.dataset.inventorySort));
    });
    el.cancelModal.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeConfirmModal();
    });
    el.confirmUnlock.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      confirmHeaderUnlock();
    });
    el.confirmModal.addEventListener("click", (event) => {
      if (event.target === el.confirmModal) {
        closeConfirmModal();
      }
    });
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !el.confirmModal.hidden) {
        closeConfirmModal();
      }
    });
  }

  function gid(id) {
    return document.getElementById(id);
  }

  function fillSelects() {
    const options = LOCATIONS.map((location) => `<option value="${location.value}">${location.label}</option>`).join("");
    el.inventoryLocation.innerHTML = options;
    el.destination.innerHTML = options;
  }

  function applyDefaults() {
    el.inventoryLocation.value = "KM90-1";
    el.destination.value = "ALMARZA";
    el.movementDate.value = todayISO();
    el.inventoryStockFilter.value = ">0";
  }

  function isValidLocation(value) {
    return LOCATIONS.some((location) => location.value === value);
  }

  function loc(value) {
    return LOCATIONS.find((location) => location.value === value) || LOCATIONS[0];
  }

  function loadedLocations() {
    const order = new Map(LOCATIONS.map((location, index) => [location.value, index]));

    return Object.keys(state.bases)
      .filter((value) => isValidLocation(value))
      .sort((left, right) => (order.get(left) ?? 99) - (order.get(right) ?? 99));
  }

  function activeOrigins() {
    const used = state.lines
      .map((line) => line.origin)
      .filter((origin, index, collection) => collection.indexOf(origin) === index && isValidLocation(origin));

    return [...new Set([...loadedLocations(), ...used])];
  }

  function syncLineOriginSelect(preferredValue = el.lineOrigin.value) {
    const origins = activeOrigins();

    if (!origins.length) {
      el.lineOrigin.innerHTML = `<option value="">Carga una base por bodega</option>`;
      el.lineOrigin.value = "";
      el.lineOrigin.disabled = true;
      return;
    }

    el.lineOrigin.disabled = false;
    el.lineOrigin.innerHTML = origins
      .map((origin) => `<option value="${origin}">${escapeHtml(loc(origin).label)}</option>`)
      .join("");
    el.lineOrigin.value = origins.includes(preferredValue) ? preferredValue : origins[0];
  }

  function getOriginToneIndex(origin) {
    const index = activeOrigins().indexOf(origin);
    return index < 0 ? 0 : Math.min(index, 2);
  }

  function handleConfigChange() {
    updateConfigSummary();
    updateBand();
    renderMovement();
    renderPreview();
    persistState();
  }

  function handleLineOriginChange() {
    state.preview = findItem(el.codeInput.value, el.lineOrigin.value);
    updateBuilderMode();
    renderPreview();
    persistState();
  }

  function handleBuilderInput() {
    state.preview = findItem(el.codeInput.value, el.lineOrigin.value);
    updateBuilderMode();
    renderPreview();
  }

  function updateConfigSummary() {
    const baseCount = loadedLocations().length;

    if (!baseCount) {
      el.configSummary.textContent = "Origen por fila, un destino y fecha. Carga primero las bases de las bodegas.";
      return;
    }

    el.configSummary.textContent = `Origen por fila, un destino y fecha. ${baseCount} base${baseCount === 1 ? "" : "s"} lista${baseCount === 1 ? "" : "s"} para operar.`;
  }

  function fmtDate(value) {
    const [year, month, day] = String(value || todayISO()).split("-");
    return `${day}/${month}/${year}`;
  }

  function bandTitle() {
    const origins = state.lines
      .map((line) => line.origin)
      .filter((origin, index, collection) => collection.indexOf(origin) === index);
    const originLabel = origins.length
      ? origins.map((origin) => loc(origin).sheet).join(" + ")
      : "ORIGENES OPERATIVOS";

    return `INGRESO ${loc(el.destination.value).sheet} DE ${originLabel} ${fmtDate(el.movementDate.value)}`;
  }

  function bandTitleForOrigin(origin) {
    return `INGRESO ${loc(el.destination.value).sheet} DE ${loc(origin).sheet} ${fmtDate(el.movementDate.value)}`;
  }

  function sheetNameForOrigin(origin) {
    const raw = `${loc(origin).label} a ${loc(el.destination.value).label}`
      .replace(/[\\/?*\[\]:]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    return (raw || "Movimiento").slice(0, 31);
  }

  function updateBand() {
    el.sheetBand.textContent = bandTitle();
  }

  function updateInventoryMeta(message = "") {
    const baseCount = loadedLocations().length;

    if (state.inventory.length) {
      el.inventoryStatus.textContent = `${baseCount} base${baseCount === 1 ? "" : "s"}`;
      el.inventoryStatus.classList.add("ready");
      el.fileMeta.innerHTML = `<strong>${numberFmt(state.inventory.length)} productos combinados</strong>${baseCount} bodega${baseCount === 1 ? "" : "s"} disponible${baseCount === 1 ? "" : "s"} para buscar codigos y preparar salidas.`;
      return;
    }

    el.inventoryStatus.textContent = "Sin base";
    el.inventoryStatus.classList.remove("ready");
    el.fileMeta.innerHTML = `<strong>Esperando bases</strong>${escapeHtml(message || "Carga una base por bodega para habilitar la busqueda por codigo desde cada origen.")}`;
  }

  function renderSourceList() {
    const bases = loadedLocations().map((location) => state.bases[location]).filter(Boolean);

    if (!bases.length) {
      el.inventorySourceList.innerHTML = "";
      return;
    }

    el.inventorySourceList.innerHTML = bases.map((base) => `
      <div class="log-source-card">
        <div class="log-source-card__top">
          <span class="log-source-card__label">${escapeHtml(loc(base.location).label)}</span>
          <button class="log-source-remove" type="button" data-source-remove="${escapeHtml(base.location)}">Quitar base</button>
        </div>
        <div class="log-source-card__meta">
          <strong>${escapeHtml(base.label || "Base cargada")}</strong><br>
          ${numberFmt(base.items.length)} productos disponibles en esta bodega.
        </div>
      </div>
    `).join("");
  }

  function handleSourceActions(event) {
    const removeButton = event.target.closest("[data-source-remove]");

    if (!removeButton) {
      return;
    }

    const location = removeButton.dataset.sourceRemove;

    if (!location || !state.bases[location]) {
      return;
    }

    delete state.bases[location];
    rebuildInventoryCache();
    syncLineOriginSelect();
    state.preview = findItem(el.codeInput.value, el.lineOrigin.value);
    updateConfigSummary();
    updateInventoryMeta();
    renderSourceList();
    renderInventory();
    renderMovement();
    renderPreview();
    updateStats();
    persistState();
    toast(`Base de ${loc(location).label} retirada.`, "ok");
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

  function display(value) {
    const cleanValue = String(value ?? "").trim();
    return cleanValue ? cleanValue.replace(/\.0+$/, "") : "-";
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function numberFmt(value) {
    return Number(value || 0).toLocaleString("es-CL");
  }

  function unitsFromProduct(product) {
    const match = String(product ?? "").match(/\/\s*(\d+(?:[.,]\d+)?)\s*(?=\/|$)/);
    return match ? parseInt(match[1].replace(/[^\d]/g, ""), 10) || 0 : 0;
  }

  function readCell(row, candidates) {
    for (const [key, value] of Object.entries(row)) {
      if (candidates.includes(normalizeText(key))) {
        return value;
      }
    }

    return "";
  }

  function parseRows(rows, location, sourceLabel) {
    return rows
      .map((row) => {
        const rawCode = readCell(row, HEADERS.code);
        const rawProduct = readCell(row, HEADERS.product);

        if (!rawCode || !rawProduct) {
          return null;
        }

        const code = cleanCode(rawCode);
        const product = String(rawProduct).trim();
        const stock = display(readCell(row, HEADERS.stock));
        const cost = display(readCell(row, HEADERS.cost));
        const sale = display(readCell(row, HEADERS.sale));
        const pcs = unitsFromProduct(product);

        if (!code || !product) {
          return null;
        }

        return {
          location,
          locationLabel: loc(location).label,
          sourceLabel,
          code,
          product,
          pcs,
          pcsValue: pcs,
          stock,
          stockValue: parseNumberValue(stock),
          cost,
          costValue: parseNumberValue(cost),
          sale,
          saleValue: parseNumberValue(sale),
          search: normalizeText(`${loc(location).label} ${code} ${product} ${pcs} ${stock} ${cost} ${sale}`),
        };
      })
      .filter(Boolean);
  }

  function rebuildInventoryCache() {
    const inventory = [];
    const mapsByLocation = new Map();

    loadedLocations().forEach((location) => {
      const base = state.bases[location];
      const map = new Map();

      (base?.items || []).forEach((item) => {
        inventory.push(item);
        map.set(item.code, item);
      });

      mapsByLocation.set(location, map);
    });

    state.inventory = inventory;
    state.mapsByLocation = mapsByLocation;
  }

  function findItem(code, origin) {
    const key = cleanCode(code);
    const map = state.mapsByLocation.get(origin);
    return key && map ? map.get(key) || null : null;
  }

  function parseNumberValue(value) {
    const raw = String(value ?? "").trim();

    if (!raw || raw === "-") {
      return null;
    }

    let normalized = raw.replace(/\s+/g, "");

    if (normalized.includes(",") && normalized.includes(".")) {
      normalized = normalized.lastIndexOf(",") > normalized.lastIndexOf(".")
        ? normalized.replace(/\./g, "").replace(",", ".")
        : normalized.replace(/,/g, "");
    } else if (normalized.includes(",")) {
      const parts = normalized.split(",");
      normalized = parts.length === 2 && parts[1].length <= 2
        ? `${parts[0].replace(/\./g, "")}.${parts[1]}`
        : normalized.replace(/,/g, "");
    } else if ((normalized.match(/\./g) || []).length > 1) {
      normalized = normalized.replace(/\./g, "");
    }

    const parsed = Number(normalized.replace(/[^\d.-]/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }

  function matchesTextFilter(value, filterValue) {
    const query = normalizeText(filterValue);
    return !query || normalizeText(value).includes(query);
  }

  function matchesNumericFilter(value, filterValue) {
    const query = String(filterValue || "").trim();

    if (!query) {
      return true;
    }

    const parsedValue = Number(value);

    if (!Number.isFinite(parsedValue)) {
      return false;
    }

    const match = query.match(/^(<=|>=|=|<|>){0,1}\s*(-?\d+(?:[.,]\d+)?)$/);

    if (!match) {
      return true;
    }

    const operator = match[1] || "=";
    const target = Number(match[2].replace(",", "."));

    if (!Number.isFinite(target)) {
      return true;
    }

    if (operator === "<") return parsedValue < target;
    if (operator === "<=") return parsedValue <= target;
    if (operator === ">") return parsedValue > target;
    if (operator === ">=") return parsedValue >= target;
    return parsedValue === target;
  }

  function getInventoryRows() {
    const rows = state.inventory.filter((item) => {
      if (!matchesTextFilter(item.locationLabel, el.inventoryLocationFilter.value)) return false;
      if (!matchesTextFilter(item.code, el.inventoryCodeFilter.value)) return false;
      if (!matchesTextFilter(item.product, el.inventoryProductFilter.value)) return false;
      if (!matchesNumericFilter(item.pcsValue, el.inventoryPcsFilter.value)) return false;
      if (!matchesNumericFilter(item.stockValue, el.inventoryStockFilter.value)) return false;
      if (!matchesNumericFilter(item.costValue, el.inventoryCostFilter.value)) return false;
      if (!matchesNumericFilter(item.saleValue, el.inventorySaleFilter.value)) return false;

      const searchQuery = normalizeText(el.inventorySearch.value);
      return !searchQuery || item.search.includes(searchQuery);
    });

    const { sortKey, sortDir } = state.inventoryView;
    const factor = sortDir === "desc" ? -1 : 1;

    return rows.sort((left, right) => {
      const leftValue = left[`${sortKey}Value`] ?? left[sortKey];
      const rightValue = right[`${sortKey}Value`] ?? right[sortKey];

      if (typeof leftValue === "number" || typeof rightValue === "number") {
        const leftHasValue = Number.isFinite(leftValue);
        const rightHasValue = Number.isFinite(rightValue);

        if (!leftHasValue && !rightHasValue) {
          return left.product.localeCompare(right.product, "es-CL") * factor;
        }

        if (!leftHasValue) return 1;
        if (!rightHasValue) return -1;
        if (leftValue === rightValue) return left.product.localeCompare(right.product, "es-CL") * factor;
        return (leftValue - rightValue) * factor;
      }

      return String(leftValue ?? "").localeCompare(String(rightValue ?? ""), "es-CL", { numeric: true }) * factor;
    });
  }

  function handleInventorySort(sortKey) {
    state.inventoryView.sortDir = state.inventoryView.sortKey === sortKey && state.inventoryView.sortDir === "asc" ? "desc" : "asc";
    state.inventoryView.sortKey = sortKey;
    renderInventory();
  }

  function updateInventorySortUI() {
    inventorySortButtons.forEach((button) => {
      button.classList.toggle("is-active", button.dataset.inventorySort === state.inventoryView.sortKey);
    });

    inventorySortIndicators.forEach((node, key) => {
      node.textContent = key === state.inventoryView.sortKey
        ? state.inventoryView.sortDir === "asc" ? "A-Z" : "Z-A"
        : "";
    });
  }

  function clearInventoryFilters() {
    el.inventorySearch.value = "";
    el.inventoryLocationFilter.value = "";
    el.inventoryCodeFilter.value = "";
    el.inventoryProductFilter.value = "";
    el.inventoryPcsFilter.value = "";
    el.inventoryStockFilter.value = ">0";
    el.inventoryCostFilter.value = "";
    el.inventorySaleFilter.value = "";
    renderInventory();
  }

  function renderInventory() {
    const rows = getInventoryRows();
    updateInventorySortUI();
    el.inventoryCount.textContent = `${rows.length} de ${state.inventory.length} resultado${rows.length === 1 ? "" : "s"}`;
    el.inventoryBody.innerHTML = "";

    if (!rows.length) {
      el.inventoryBody.innerHTML = `<tr><td colspan="7" class="log-empty">${state.inventory.length ? "No hay coincidencias para esa busqueda." : "Aun no hay bases cargadas."}</td></tr>`;
      return;
    }

    const fragment = document.createDocumentFragment();
    rows.forEach((item) => {
      const row = document.createElement("tr");
      row.innerHTML = `
        <td><span class="log-origin-inline">${escapeHtml(item.locationLabel)}</span></td>
        <td class="log-code">${escapeHtml(item.code)}</td>
        <td>${escapeHtml(item.product)}</td>
        <td>${numberFmt(item.pcs)}</td>
        <td>${escapeHtml(item.stock)}</td>
        <td>${escapeHtml(item.cost)}</td>
        <td>${escapeHtml(item.sale)}</td>`;
      fragment.appendChild(row);
    });

    el.inventoryBody.appendChild(fragment);
  }

  async function loadInventory(event) {
    const file = event.target.files[0];
    const location = el.inventoryLocation.value;

    if (!file) {
      return;
    }

    if (!isValidLocation(location)) {
      toast("Selecciona la bodega para esta base antes de cargar el archivo.", "warn");
      return;
    }

    if (!xlsxReady()) {
      return;
    }

    try {
      toast(`Procesando base de ${loc(location).label}...`, "warn");
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
      const inventory = parseRows(rows, location, file.name);

      if (!inventory.length) {
        throw new Error("No encontre filas validas con columnas de codigo y producto.");
      }

      state.bases[location] = {
        location,
        label: file.name,
        items: inventory,
      };
      rebuildInventoryCache();
      syncLineOriginSelect(location);
      state.preview = findItem(el.codeInput.value, el.lineOrigin.value);
      updateConfigSummary();
      updateInventoryMeta();
      renderSourceList();
      renderInventory();
      renderPreview();
      updateStats();
      persistState();
      toast(`Base cargada para ${loc(location).label}: ${inventory.length} productos listos.`, "ok");
    } catch (error) {
      updateInventoryMeta(error.message || "No se pudo cargar el archivo.");
      toast(error.message || "No se pudo cargar el archivo.", "err");
    } finally {
      el.fileInput.value = "";
    }
  }

  function validateMovementConfig(origin) {
    if (!loadedLocations().length) {
      toast("Carga al menos una base por bodega antes de armar la salida.", "warn");
      return false;
    }

    if (!origin || !isValidLocation(origin)) {
      toast("Selecciona el origen de esta fila.", "warn");
      return false;
    }

    if (!state.bases[origin]) {
      toast(`Primero carga la base de ${loc(origin).label} para usar ese origen.`, "warn");
      return false;
    }

    if (!isValidLocation(el.destination.value)) {
      toast("Selecciona un destino valido para la salida.", "warn");
      return false;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(el.movementDate.value || "").trim())) {
      toast("Selecciona una fecha valida para la salida.", "warn");
      return false;
    }

    return true;
  }

  function buildQuantities(item, packsValue, unitsValue, options = {}) {
    const silent = Boolean(options.silent);
    const packs = toSafeInteger(packsValue);
    const looseUnits = toSafeInteger(unitsValue);
    const pcs = toSafeInteger(item?.pcs);

    if (packs <= 0 && looseUnits <= 0) {
      if (!silent) {
        toast("Ingresa embalajes completos, unidades sueltas o ambos.", "warn");
      }
      return null;
    }

    if (packs > 0 && pcs <= 0) {
      if (!silent) {
        toast("Este producto no tiene PCS por embalaje. Usa solo unidades sueltas.", "warn");
      }
      return null;
    }

    return {
      packs,
      looseUnits,
      total: packs * pcs + looseUnits,
    };
  }

  function makeLineId() {
    return `line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function currentLineOrigin() {
    const selected = String(el.lineOrigin.value || "").trim();

    if (isValidLocation(selected)) {
      return selected;
    }

    return activeOrigins()[0] || "";
  }

  function addLine() {
    const origin = currentLineOrigin();

    if (!validateMovementConfig(origin)) {
      return;
    }

    const code = cleanCode(el.codeInput.value);

    if (!code) {
      toast("Ingresa un codigo para agregar una fila.", "warn");
      el.codeInput.focus();
      return;
    }

    const item = findItem(code, origin);

    if (!item) {
      toast(`No encontre el codigo ${code} en la base de ${loc(origin).label}.`, "warn");
      state.preview = null;
      renderPreview();
      el.codeInput.focus();
      return;
    }

    const quantities = buildQuantities(item, el.packsInput.value, el.unitsInput.value);

    if (!quantities) {
      return;
    }

    const nextLine = {
      id: state.editingLineId || makeLineId(),
      origin,
      originLabel: loc(origin).label,
      code: item.code,
      product: item.product,
      packs: quantities.packs,
      looseUnits: quantities.looseUnits,
      pcs: toSafeInteger(item.pcs),
      total: quantities.total,
    };

    if (state.editingLineId) {
      saveEditedLine(nextLine);
      return;
    }

    const duplicate = state.lines.find((line) => line.origin === nextLine.origin && line.code === nextLine.code);

    if (duplicate) {
      duplicate.packs += nextLine.packs;
      duplicate.looseUnits += nextLine.looseUnits;
      duplicate.total += nextLine.total;
      duplicate.pcs = nextLine.pcs;
      duplicate.product = nextLine.product;
      duplicate.originLabel = nextLine.originLabel;
      sortMovementLines();
      state.headerLocked = true;
      resetEditor({ keepOrigin: true });
      updateBand();
      renderMovement();
      renderPreview();
      updateStats();
      updateBuilderMode();
      updateHeaderLockUI();
      persistState();
      toast(`Cantidad sumada a ${nextLine.code} desde ${nextLine.originLabel}.`, "ok");
      return;
    }

    state.lines.push(nextLine);
    sortMovementLines();
    state.headerLocked = true;
    resetEditor({ keepOrigin: true });
    updateBand();
    renderMovement();
    renderPreview();
    updateStats();
    updateBuilderMode();
    updateHeaderLockUI();
    persistState();
    toast(`Fila agregada desde ${nextLine.originLabel}.`, "ok");
  }

  function saveEditedLine(nextLine) {
    const currentIndex = state.lines.findIndex((line) => line.id === state.editingLineId);

    if (currentIndex < 0) {
      state.editingLineId = null;
      addLine();
      return;
    }

    const duplicate = state.lines.find((line) => line.id !== state.editingLineId && line.origin === nextLine.origin && line.code === nextLine.code);

    if (duplicate) {
      duplicate.packs += nextLine.packs;
      duplicate.looseUnits += nextLine.looseUnits;
      duplicate.total += nextLine.total;
      duplicate.pcs = nextLine.pcs;
      duplicate.product = nextLine.product;
      duplicate.originLabel = nextLine.originLabel;
      state.lines.splice(currentIndex, 1);
      toast(`La fila editada se fusiono con ${nextLine.code} en ${nextLine.originLabel}.`, "ok");
    } else {
      state.lines.splice(currentIndex, 1, nextLine);
      toast("Fila actualizada.", "ok");
    }

    sortMovementLines();
    resetEditor({ keepOrigin: true });
    updateBand();
    renderMovement();
    renderPreview();
    updateStats();
    updateBuilderMode();
    updateHeaderLockUI();
    persistState();
  }

  function handleMovementActions(event) {
    const actionButton = event.target.closest("[data-line-action]");

    if (!actionButton) {
      return;
    }

    const lineId = String(actionButton.dataset.lineId || "");

    if (!lineId) {
      return;
    }

    if (actionButton.dataset.lineAction === "edit") {
      startEdit(lineId);
      return;
    }

    if (actionButton.dataset.lineAction === "delete") {
      deleteLine(lineId);
    }
  }

  function startEdit(lineId) {
    const line = state.lines.find((item) => item.id === lineId);

    if (!line) {
      return;
    }

    state.editingLineId = lineId;
    syncLineOriginSelect(line.origin);
    el.lineOrigin.value = line.origin;
    el.codeInput.value = line.code;
    el.packsInput.value = line.packs ? String(line.packs) : "";
    el.unitsInput.value = line.looseUnits ? String(line.looseUnits) : "";
    state.preview = findItem(line.code, line.origin);
    updateBuilderMode();
    renderPreview();
    el.builderCard.scrollIntoView({ behavior: "smooth", block: "center" });
    el.codeInput.focus();
  }

  function cancelEdit() {
    resetEditor({ keepOrigin: true });
    updateBuilderMode();
    renderPreview();
  }

  function resetEditor(options = {}) {
    const keepOrigin = options.keepOrigin !== false;
    const previousOrigin = keepOrigin ? currentLineOrigin() : "";

    state.editingLineId = null;
    syncLineOriginSelect(previousOrigin);
    if (keepOrigin && previousOrigin && !el.lineOrigin.disabled) {
      el.lineOrigin.value = previousOrigin;
    }
    el.codeInput.value = "";
    el.packsInput.value = "";
    el.unitsInput.value = "";
    state.preview = null;
  }

  function updateBuilderMode() {
    if (state.editingLineId) {
      el.builderMode.textContent = "Modo edicion";
      el.addLine.textContent = "Guardar cambios";
      el.cancelEdit.hidden = false;
      return;
    }

    if (!activeOrigins().length) {
      el.builderMode.textContent = "Carga bases para empezar";
    } else if (el.codeInput.value.trim()) {
      el.builderMode.textContent = `Agregar desde ${loc(currentLineOrigin()).label}`;
    } else {
      el.builderMode.textContent = "Modo agregar";
    }

    el.addLine.textContent = "Agregar a la tabla";
    el.cancelEdit.hidden = true;
  }

  function deleteLine(lineId) {
    const index = state.lines.findIndex((line) => line.id === lineId);

    if (index < 0) {
      return;
    }

    const [deleted] = state.lines.splice(index, 1);

    if (state.editingLineId === lineId) {
      resetEditor({ keepOrigin: true });
    }

    if (!state.lines.length) {
      state.headerLocked = false;
    }

    updateBand();
    renderMovement();
    renderPreview();
    updateStats();
    updateBuilderMode();
    updateHeaderLockUI();
    persistState();
    toast(`Fila eliminada de ${deleted.originLabel}.`, "ok");
  }

  function renderPreview() {
    const origin = currentLineOrigin();
    const code = cleanCode(el.codeInput.value);

    if (!activeOrigins().length) {
      el.preview.classList.add("log-preview-empty");
      el.preview.innerHTML = `
        <div>
          <div class="log-label">Vista rapida</div>
          <h3>Sin producto seleccionado</h3>
          <p class="log-copy">Carga una base para la bodega de origen y escribe un codigo para ver nombre, PCS y existencias.</p>
        </div>
      `;
      return;
    }

    if (!code) {
      el.preview.classList.add("log-preview-empty");
      el.preview.innerHTML = `
        <div>
          <div class="log-label">Vista rapida</div>
          <h3>Escribe un codigo</h3>
          <p class="log-copy">Cada fila ahora pide el origen del embalaje. Asi puedes combinar bodegas y unidades sueltas en una misma salida.</p>
        </div>
      `;
      return;
    }

    const item = state.preview || findItem(code, origin);

    if (!item) {
      el.preview.classList.remove("log-preview-empty");
      el.preview.innerHTML = `
        <div class="log-label">Vista rapida</div>
        <div class="log-pcode">${escapeHtml(code)}</div>
        <h3>Codigo no encontrado</h3>
        <p class="log-copy">No encontre este codigo dentro de la base de ${escapeHtml(loc(origin).label)}. Verifica el origen o carga la base correcta.</p>
      `;
      return;
    }

    const quantities = buildQuantities(item, el.packsInput.value, el.unitsInput.value, { silent: true });
    const totalPrepared = quantities ? quantities.total : 0;
    const looseUnits = quantities ? quantities.looseUnits : toSafeInteger(el.unitsInput.value);
    const packs = quantities ? quantities.packs : toSafeInteger(el.packsInput.value);
    const canPack = item.pcs > 0;

    el.preview.classList.remove("log-preview-empty");
    el.preview.innerHTML = `
      <div class="log-label">Vista rapida</div>
      <div class="log-pcode">${escapeHtml(item.code)}</div>
      <h3>${escapeHtml(item.product)}</h3>
      <p class="log-copy">Origen ${escapeHtml(item.locationLabel)} | Base ${escapeHtml(item.sourceLabel || "cargada")}.</p>
      <div class="log-metrics">
        <div class="log-metric">
          <span>PCS por embalaje</span>
          <strong>${canPack ? numberFmt(item.pcs) : "Sin dato"}</strong>
        </div>
        <div class="log-metric">
          <span>Existencia</span>
          <strong>${escapeHtml(item.stock)}</strong>
        </div>
        <div class="log-metric">
          <span>Embalajes</span>
          <strong>${numberFmt(packs)}</strong>
        </div>
        <div class="log-metric">
          <span>Unidades sueltas</span>
          <strong>${numberFmt(looseUnits)}</strong>
        </div>
      </div>
      <p class="log-copy" style="margin-top:14px">${totalPrepared ? `Total preparado: ${numberFmt(totalPrepared)} unidad${totalPrepared === 1 ? "" : "es"}.` : "Todavia no hay cantidades cargadas para esta fila."}${!canPack ? " Si necesitas enviar este codigo, usa solo unidades sueltas." : ""}</p>
    `;
  }

  function renderMovement() {
    const totalPacks = state.lines.reduce((acc, line) => acc + line.packs, 0);
    const totalLooseUnits = state.lines.reduce((acc, line) => acc + line.looseUnits, 0);
    const totalUnits = state.lines.reduce((acc, line) => acc + line.total, 0);
    const originCount = uniqueOriginsFromLines().length;

    el.totalLabelCell.textContent = "TOTAL";
    el.totalPacksCell.textContent = numberFmt(totalPacks);
    el.totalLooseUnitsCell.textContent = numberFmt(totalLooseUnits);
    el.totalUnitsCell.textContent = numberFmt(totalUnits);
    el.sheetTag.textContent = `${state.lines.length} fila${state.lines.length === 1 ? "" : "s"} | ${originCount} origen${originCount === 1 ? "" : "es"}`;
    el.exportXlsx.disabled = !state.lines.length;

    if (!state.lines.length) {
      el.emptySheet.hidden = false;
      el.sheetWrap.hidden = true;
      el.movementBody.innerHTML = "";
      return;
    }

    el.emptySheet.hidden = true;
    el.sheetWrap.hidden = false;
    el.movementBody.innerHTML = state.lines.map((line) => {
      const tone = getOriginToneIndex(line.origin);

      return `
        <tr class="log-row-tone-${tone}">
          <td class="log-code">${escapeHtml(line.code)}</td>
          <td class="log-origin-cell">
            <span class="log-origin-badge log-origin-badge--${tone}">${escapeHtml(line.originLabel)}</span>
          </td>
          <td class="log-product-cell">${escapeHtml(line.product)}</td>
          <td>${numberFmt(line.packs)}</td>
          <td>${numberFmt(line.looseUnits)}</td>
          <td>${line.pcs ? numberFmt(line.pcs) : "-"}</td>
          <td>${numberFmt(line.total)}</td>
          <td class="log-action-cell">
            <div class="log-table-actions">
              <button class="log-table-action" type="button" data-line-action="edit" data-line-id="${escapeHtml(line.id)}">Editar</button>
              <button class="log-table-action log-table-action--danger" type="button" data-line-action="delete" data-line-id="${escapeHtml(line.id)}">Quitar</button>
            </div>
          </td>
        </tr>
      `;
    }).join("");
  }

  function updateStats() {
    el.statProducts.textContent = numberFmt(state.inventory.length);
    el.statLines.textContent = numberFmt(state.lines.length);
    el.statPacks.textContent = numberFmt(state.lines.reduce((acc, line) => acc + line.packs, 0));
    el.statUnits.textContent = numberFmt(state.lines.reduce((acc, line) => acc + line.total, 0));
  }

  function handleHeaderLockToggle() {
    if (!state.lines.length) {
      return;
    }

    if (state.headerLocked) {
      openConfirmModal();
      return;
    }

    state.headerLocked = true;
    updateHeaderLockUI();
    persistState();
    toast("Encabezado fijado para seguir trabajando la tabla.", "ok");
  }

  function updateHeaderLockUI() {
    const hasLines = state.lines.length > 0;

    el.toggleHeaderLock.hidden = !hasLines;
    el.destination.disabled = hasLines && state.headerLocked;
    el.movementDate.disabled = hasLines && state.headerLocked;

    el.headerState.classList.remove("log-header-state--locked", "log-header-state--editing");

    if (!hasLines) {
      el.headerState.textContent = "Encabezado libre";
      return;
    }

    if (state.headerLocked) {
      el.headerState.textContent = "Encabezado fijado";
      el.headerState.classList.add("log-header-state--locked");
      el.toggleHeaderLock.textContent = "Editar encabezado";
      return;
    }

    el.headerState.textContent = "Encabezado en edicion";
    el.headerState.classList.add("log-header-state--editing");
    el.toggleHeaderLock.textContent = "Fijar encabezado";
  }

  function openConfirmModal() {
    setModalOpen(true);
  }

  function closeConfirmModal() {
    setModalOpen(false);
  }

  function confirmHeaderUnlock() {
    state.headerLocked = false;
    closeConfirmModal();
    updateHeaderLockUI();
    persistState();
    toast("Encabezado desbloqueado. Puedes corregir destino o fecha.", "ok");
  }

  function setModalOpen(isOpen) {
    el.confirmModal.hidden = !isOpen;
    document.body.style.overflow = isOpen ? "hidden" : "";
  }

  function clearMovement() {
    state.lines = [];
    state.headerLocked = false;
    resetEditor({ keepOrigin: true });
    updateBand();
    renderMovement();
    renderPreview();
    updateStats();
    updateBuilderMode();
    updateHeaderLockUI();
    persistState();
    toast("Tabla limpia. Las bases cargadas se mantienen.", "ok");
  }

  function xlsxReady() {
    if (typeof XLSX !== "undefined") {
      return true;
    }

    toast("No pude cargar la libreria de Excel en esta ventana.", "err");
    return false;
  }

  function buildWorksheetRows(lines, title) {
    const totalPacks = lines.reduce((acc, line) => acc + line.packs, 0);
    const totalLooseUnits = lines.reduce((acc, line) => acc + line.looseUnits, 0);
    const totalUnits = lines.reduce((acc, line) => acc + line.total, 0);
    const rows = [
      [title],
      [],
      ["CODIGO", "PRODUCTO", "EMB", "UNID", "PCS", "TOTAL PCS"],
      ...lines.map((line) => [
        line.code,
        line.product,
        line.packs,
        line.looseUnits,
        line.pcs || "",
        line.total,
      ]),
      ["TOTAL", "", totalPacks, totalLooseUnits, "", totalUnits],
    ];

    return rows;
  }

  function buildWorksheet(lines, title) {
    const rows = buildWorksheetRows(lines, title);
    const worksheet = XLSX.utils.aoa_to_sheet(rows);
    const lastRow = rows.length;

    worksheet["!merges"] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 5 } },
      { s: { r: lastRow - 1, c: 0 }, e: { r: lastRow - 1, c: 1 } },
    ];
    worksheet["!cols"] = [
      { wch: 16 },
      { wch: 52 },
      { wch: 10 },
      { wch: 10 },
      { wch: 10 },
      { wch: 14 },
    ];
    worksheet["!autofilter"] = { ref: `A3:F${Math.max(3, lastRow - 1)}` };

    return worksheet;
  }

  function buildHistorySheets() {
    const groups = new Map();

    state.lines.forEach((line) => {
      if (!groups.has(line.origin)) {
        groups.set(line.origin, []);
      }

      groups.get(line.origin).push({
        code: line.code,
        product: line.product,
        packs: line.packs,
        looseUnits: line.looseUnits,
        pcs: line.pcs,
        total: line.total,
        origin: line.origin,
        originValue: line.origin,
        originLabel: line.originLabel,
      });
    });

    return Array.from(groups.entries()).map(([origin, lines]) => ({
      sheetName: sheetNameForOrigin(origin),
      title: bandTitleForOrigin(origin),
      originValue: origin,
      originLabel: loc(origin).label,
      destinationValue: el.destination.value,
      destinationLabel: loc(el.destination.value).label,
      lines,
    }));
  }

  function buildHistoryExportPayload(fileName, filePath) {
    const sheets = buildHistorySheets();
    const origins = sheets.map((sheet) => sheet.originValue).filter(Boolean);

    return {
      movementDate: el.movementDate.value,
      title: bandTitle(),
      destinationValue: el.destination.value,
      destinationLabel: loc(el.destination.value).label,
      originValue: origins[0] || null,
      originLabel: origins[0] ? loc(origins[0]).label : null,
      secondaryOriginValue: origins[1] || null,
      secondaryOriginLabel: origins[1] ? loc(origins[1]).label : null,
      isMixed: origins.length > 1,
      fileName,
      filePath,
      sheets,
    };
  }

  async function downloadXlsx() {
    if (!state.lines.length) {
      toast("Agrega al menos una fila antes de descargar el Excel.", "warn");
      return;
    }

    if (!xlsxReady()) {
      return;
    }

    if (!fileApi?.saveWorkbook) {
      toast("No tengo acceso al guardado de archivos en esta ventana.", "err");
      return;
    }

    try {
      toast("Generando Excel por origen...", "warn");
      const workbook = XLSX.utils.book_new();
      const sheets = buildHistorySheets();

      sheets.forEach((sheet) => {
        const worksheet = buildWorksheet(sheet.lines, sheet.title);
        XLSX.utils.book_append_sheet(workbook, worksheet, sheet.sheetName);
      });

      const workbookData = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
      const suggestedName = buildSuggestedFileName();
      const saveResult = await fileApi.saveWorkbook(suggestedName, workbookData);

      if (saveResult?.canceled) {
        toast("Guardado cancelado.", "warn");
        return;
      }

      const filePath = String(saveResult?.filePath || "").trim();
      const fileName = filePath.split(/[\\/]/).pop() || suggestedName;

      if (historyApi?.saveExport) {
        await historyApi.saveExport(buildHistoryExportPayload(fileName, filePath));
      }

      toast(`Excel guardado con ${sheets.length} hoja${sheets.length === 1 ? "" : "s"}.`, "ok");
      persistState();
    } catch (error) {
      toast(error?.message || "No pude generar el Excel.", "err");
    }
  }

  function normalizeSavedInventoryItem(item, location, sourceLabel) {
    const code = cleanCode(item?.code);
    const product = String(item?.product || "").trim();
    const pcs = toSafeInteger(item?.pcs || unitsFromProduct(product));
    const stock = display(item?.stock);
    const cost = display(item?.cost);
    const sale = display(item?.sale);

    if (!code || !product || !isValidLocation(location)) {
      return null;
    }

    return {
      location,
      locationLabel: loc(location).label,
      sourceLabel: String(sourceLabel || item?.sourceLabel || "").trim(),
      code,
      product,
      pcs,
      pcsValue: pcs,
      stock,
      stockValue: parseNumberValue(item?.stockValue ?? stock),
      cost,
      costValue: parseNumberValue(item?.costValue ?? cost),
      sale,
      saleValue: parseNumberValue(item?.saleValue ?? sale),
      search: normalizeText(`${loc(location).label} ${code} ${product} ${pcs} ${stock} ${cost} ${sale}`),
    };
  }

  async function restoreSession() {
    if (!api?.loadState) {
      return false;
    }

    try {
      const saved = await api.loadState();

      if (!saved) {
        return false;
      }

      const config = saved?.config || {};
      const inventory = saved?.inventory || {};
      const rawBases = Array.isArray(inventory?.bases)
        ? inventory.bases
        : inventory?.bases && typeof inventory.bases === "object"
          ? Object.values(inventory.bases)
          : [];

      if (isValidLocation(config.destination)) {
        el.destination.value = config.destination;
      }

      if (/^\d{4}-\d{2}-\d{2}$/.test(String(config.movementDate || "").trim())) {
        el.movementDate.value = config.movementDate;
      }

      state.headerLocked = Boolean(config.headerLocked);

      rawBases.forEach((base) => {
        const location = String(base?.location || "").trim();

        if (!isValidLocation(location)) {
          return;
        }

        const items = Array.isArray(base?.items)
          ? base.items
            .map((item) => normalizeSavedInventoryItem(item, location, base?.label || item?.sourceLabel || "Base restaurada"))
            .filter(Boolean)
          : [];

        if (!items.length) {
          return;
        }

        state.bases[location] = {
          location,
          label: String(base?.label || "Base restaurada").trim(),
          items,
        };
      });

      if (!rawBases.length && Array.isArray(inventory?.items) && inventory.items.length) {
        const legacyItems = inventory.items
          .map((item) => normalizeSavedInventoryItem(item, "KM90-1", inventory?.label || "Base restaurada"))
          .filter(Boolean);

        if (legacyItems.length) {
          state.bases["KM90-1"] = {
            location: "KM90-1",
            label: String(inventory?.label || "Base restaurada").trim(),
            items: legacyItems,
          };
        }
      }

      rebuildInventoryCache();

      if (Array.isArray(saved?.lines)) {
        state.lines = saved.lines
          .map((line) => {
            const origin = isValidLocation(line?.origin) ? line.origin : "KM90-1";
            const code = cleanCode(line?.code);
            const product = String(line?.product || "").trim();
            const packs = toSafeInteger(line?.packs);
            const pcs = toSafeInteger(line?.pcs);
            const total = toSafeInteger(line?.total || packs * pcs);
            const looseUnits = toSafeInteger(line?.looseUnits ?? Math.max(0, total - packs * pcs));

            if (!code || !product) {
              return null;
            }

            return {
              id: String(line?.id || makeLineId()),
              origin,
              originLabel: loc(origin).label,
              code,
              product,
              packs,
              looseUnits,
              pcs,
              total,
            };
          })
          .filter(Boolean);
      }

      sortMovementLines();
      return Boolean(state.lines.length || loadedLocations().length);
    } catch (error) {
      return false;
    }
  }

  function persistState(immediate = false) {
    if (!api?.saveState && !api?.clearState) {
      return;
    }

    const task = async () => {
      persistTimer = null;

      if (shouldClearPersistedState()) {
        await clearPersistedState();
        return;
      }

      const payload = {
        config: {
          destination: el.destination.value,
          movementDate: el.movementDate.value,
          headerLocked: state.headerLocked,
        },
        lines: state.lines.map((line) => ({
          id: line.id,
          origin: line.origin,
          originLabel: line.originLabel,
          code: line.code,
          product: line.product,
          packs: line.packs,
          looseUnits: line.looseUnits,
          pcs: line.pcs,
          total: line.total,
        })),
        inventory: {
          bases: loadedLocations().map((location) => ({
            location,
            label: state.bases[location]?.label || "Base cargada",
            items: (state.bases[location]?.items || []).map((item) => ({
              location: item.location,
              sourceLabel: item.sourceLabel,
              code: item.code,
              product: item.product,
              pcs: item.pcs,
              stock: item.stock,
              stockValue: item.stockValue,
              cost: item.cost,
              costValue: item.costValue,
              sale: item.sale,
              saleValue: item.saleValue,
            })),
          })),
        },
      };

      try {
        await api.saveState(payload);
      } catch (error) {
        // Ignore persistence errors in the UI.
      }
    };

    if (immediate) {
      clearTimeout(persistTimer);
      void task();
      return;
    }

    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      void task();
    }, 260);
  }

  function shouldClearPersistedState() {
    return !loadedLocations().length
      && !state.lines.length
      && !state.headerLocked
      && el.destination.value === "ALMARZA"
      && el.movementDate.value === todayISO();
  }

  async function clearPersistedState() {
    if (!api?.clearState) {
      return;
    }

    try {
      await api.clearState();
    } catch (error) {
      // Ignore persistence errors in the UI.
    }
  }

  function todayISO() {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }

  function toast(message, type = "") {
    if (!el.toast) {
      return;
    }

    clearTimeout(toastTimer);
    el.toast.textContent = String(message || "");
    el.toast.className = ["log-toast", "show", type].filter(Boolean).join(" ");
    toastTimer = setTimeout(() => {
      el.toast.className = "log-toast";
    }, 2800);
  }

  function toSafeInteger(value) {
    const parsed = Number.parseInt(String(value ?? "").trim(), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  function uniqueOriginsFromLines() {
    return state.lines
      .map((line) => line.origin)
      .filter((origin, index, collection) => collection.indexOf(origin) === index);
  }

  function sortMovementLines() {
    const order = new Map(LOCATIONS.map((location, index) => [location.value, index]));

    state.lines.sort((left, right) => {
      const originDiff = (order.get(left.origin) ?? 99) - (order.get(right.origin) ?? 99);

      if (originDiff !== 0) {
        return originDiff;
      }

      return left.code.localeCompare(right.code, "es-CL", { numeric: true });
    });
  }

  function buildSuggestedFileName() {
    const destination = loc(el.destination.value).label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

    return `salida-${destination || "logistica"}-${el.movementDate.value || todayISO()}.xlsx`;
  }
})();
