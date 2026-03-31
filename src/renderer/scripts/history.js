(() => {
  const root = document.querySelector(".history-app");
  const historyApi = window.khai?.history || null;

  if (!root || !historyApi) {
    return;
  }

  const state = {
    month: todayMonthKey(),
    items: [],
    recordsByDate: new Map(),
    selectedDate: "",
    selectedExportId: null,
    selectedSheetId: null,
    exportCache: new Map(),
    totalExports: 0,
    minMonth: null,
    maxMonth: null,
  };

  const el = {
    currentMonthLabel: gid("historyCurrentMonthLabel"),
    totalExports: gid("historyTotalExports"),
    selectedDateLabel: gid("historySelectedDateLabel"),
    monthTitle: gid("historyMonthTitle"),
    prevMonth: gid("historyPrevMonth"),
    nextMonth: gid("historyNextMonth"),
    calendarGrid: gid("historyCalendarGrid"),
    calendarNote: gid("historyCalendarNote"),
    previewPopover: gid("historyPreviewPopover"),
    previewTitle: gid("historyPreviewTitle"),
    previewMeta: gid("historyPreviewMeta"),
    previewBand: gid("historyPreviewBand"),
    previewBody: gid("historyPreviewBody"),
    dayTitle: gid("historyDayTitle"),
    dayCopy: gid("historyDayCopy"),
    dayList: gid("historyDayList"),
    detailTitle: gid("historyDetailTitle"),
    detailCopy: gid("historyDetailCopy"),
    detailMeta: gid("historyDetailMeta"),
    sheetTabs: gid("historySheetTabs"),
    sheetEmpty: gid("historySheetEmpty"),
    sheetPanel: gid("historySheetPanel"),
    sheetBand: gid("historySheetBand"),
    sheetSummary: gid("historySheetSummary"),
    sheetBody: gid("historySheetBody"),
    totalPacks: gid("historyTotalPacks"),
    totalLooseUnits: gid("historyTotalLooseUnits"),
    totalUnits: gid("historyTotalUnits"),
  };

  bind();
  void loadMonth(state.month);

  function gid(id) {
    return document.getElementById(id);
  }

  function bind() {
    el.prevMonth.addEventListener("click", () => {
      hidePreview();
      void loadMonth(shiftMonth(state.month, -1));
    });

    el.nextMonth.addEventListener("click", () => {
      hidePreview();
      void loadMonth(shiftMonth(state.month, 1));
    });

    el.dayList.addEventListener("click", (event) => {
      const button = event.target.closest("[data-history-export]");

      if (!button) {
        return;
      }

      hidePreview();
      void selectExport(Number(button.dataset.historyExport));
    });

    el.sheetTabs.addEventListener("click", (event) => {
      const button = event.target.closest("[data-history-sheet]");

      if (!button) {
        return;
      }

      state.selectedSheetId = Number(button.dataset.historySheet);
      renderDetail();
    });

    window.addEventListener("scroll", hidePreview, true);
    window.addEventListener("resize", hidePreview);
  }

  async function loadMonth(monthKey) {
    el.calendarNote.textContent = "Cargando historial del mes...";

    try {
      const result = await historyApi.listMonth({ month: monthKey });

      state.month = result?.month || monthKey;
      state.items = Array.isArray(result?.items) ? result.items : [];
      state.recordsByDate = groupRecordsByDate(state.items);
      state.totalExports = Number(result?.totalExports || 0);
      state.minMonth = result?.minMonth || null;
      state.maxMonth = result?.maxMonth || null;

      renderHeaderStats();
      renderCalendar();
      updateMonthNavigation();
      el.calendarNote.textContent = state.items.length
        ? "Pasa el mouse sobre una fecha con actividad para ver una mini vista previa."
        : "Todavia no hay salidas guardadas en este mes.";

      const preferredDate = resolvePreferredDate();

      if (preferredDate) {
        await selectDate(preferredDate);
      } else {
        state.selectedDate = "";
        state.selectedExportId = null;
        state.selectedSheetId = null;
        renderHeaderStats();
        renderDayList();
        renderDetail();
      }
    } catch (error) {
      state.items = [];
      state.recordsByDate = new Map();
      state.selectedDate = "";
      state.selectedExportId = null;
      state.selectedSheetId = null;
      renderHeaderStats();
      renderCalendar();
      renderDayList();
      renderDetail();
      el.calendarNote.textContent = "No pude cargar el historial por ahora.";
    }
  }

  function resolvePreferredDate() {
    if (state.selectedDate && state.recordsByDate.has(state.selectedDate)) {
      return state.selectedDate;
    }

    const today = todayISO();

    if (state.recordsByDate.has(today)) {
      return today;
    }

    return state.items[0]?.movementDate || "";
  }

  async function selectDate(dateKey) {
    state.selectedDate = dateKey || "";
    renderHeaderStats();
    renderCalendar();
    renderDayList();

    const records = state.selectedDate ? state.recordsByDate.get(state.selectedDate) || [] : [];

    if (!records.length) {
      state.selectedExportId = null;
      state.selectedSheetId = null;
      renderDetail();
      return;
    }

    const preferred = records.find((item) => item.id === state.selectedExportId) || records[0];
    await selectExport(preferred.id);
  }

  async function selectExport(exportId) {
    if (!Number.isInteger(exportId) || exportId <= 0) {
      state.selectedExportId = null;
      state.selectedSheetId = null;
      renderDayList();
      renderDetail();
      return;
    }

    state.selectedExportId = exportId;
    renderDayList();

    try {
      let detail = state.exportCache.get(exportId);

      if (!detail) {
        detail = await historyApi.getExport({ exportId });
        state.exportCache.set(exportId, detail);
      }

      const hasCurrentSheet = detail.sheets.some((sheet) => sheet.id === state.selectedSheetId);
      state.selectedSheetId = hasCurrentSheet ? state.selectedSheetId : detail.sheets[0]?.id || null;
      renderDetail();
    } catch (error) {
      state.selectedSheetId = null;
      el.detailTitle.textContent = "No pude abrir esta tabla";
      el.detailCopy.textContent = error?.message || "Intenta otra vez en unos segundos.";
      el.detailMeta.innerHTML = "";
      el.sheetTabs.innerHTML = "";
      el.sheetPanel.hidden = true;
      el.sheetEmpty.hidden = false;
      el.sheetEmpty.textContent = "No pude cargar el detalle de esta salida.";
    }
  }

  function renderHeaderStats() {
    el.currentMonthLabel.textContent = formatMonthTitle(state.month);
    el.totalExports.textContent = numberFmt(state.totalExports);
    el.selectedDateLabel.textContent = state.selectedDate ? formatShortDate(state.selectedDate) : "Sin fecha";
    el.monthTitle.textContent = formatMonthTitle(state.month);
  }

  function renderCalendar() {
    el.calendarGrid.innerHTML = "";

    buildCalendarCells(state.month).forEach((cell) => {
      const button = document.createElement("button");
      const records = state.recordsByDate.get(cell.dateKey) || [];
      const latestRecord = records[0] || null;
      const count = records.length;

      button.type = "button";
      button.className = [
        "history-day-cell",
        cell.inMonth ? "" : "history-day-cell--muted",
        count ? "history-day-cell--has-records" : "",
        cell.dateKey === state.selectedDate ? "history-day-cell--active" : "",
        cell.dateKey === todayISO() ? "history-day-cell--today" : "",
      ].filter(Boolean).join(" ");
      button.dataset.dateKey = cell.dateKey;
      button.innerHTML = `
        <div class="history-day-cell__top">
          <span class="history-day-cell__number">${cell.day}</span>
          ${count ? `<span class="history-day-cell__count">${count}</span>` : ""}
        </div>
        <div class="history-day-cell__meta">
          <span class="history-day-cell__label">${cell.inMonth ? shortWeekday(cell.dateKey) : "Otro mes"}</span>
          ${latestRecord ? `<span class="history-day-cell__label">${escapeHtml(latestRecord.destinationLabel || "Salida")}</span>` : ""}
        </div>
      `;

      button.addEventListener("click", () => {
        hidePreview();
        void selectDate(cell.dateKey);
      });

      button.addEventListener("mouseenter", () => {
        if (!records.length) {
          hidePreview();
          return;
        }

        showPreview(cell.dateKey, button);
      });

      button.addEventListener("mouseleave", hidePreview);

      el.calendarGrid.appendChild(button);
    });
  }

  function renderDayList() {
    const records = state.selectedDate ? state.recordsByDate.get(state.selectedDate) || [] : [];

    if (!records.length) {
      el.dayTitle.textContent = state.selectedDate ? formatLongDate(state.selectedDate) : "Sin fecha";
      el.dayCopy.textContent = state.selectedDate
        ? "No hay tablas guardadas para esta fecha."
        : "Haz clic en una fecha para abrir sus tablas guardadas.";
      el.dayList.innerHTML = "";
      return;
    }

    el.dayTitle.textContent = formatLongDate(state.selectedDate);
    el.dayCopy.textContent = `${records.length} tabla${records.length === 1 ? "" : "s"} guardada${records.length === 1 ? "" : "s"} para esta fecha.`;
    el.dayList.innerHTML = records.map((record) => `
      <button
        class="history-day-entry ${record.id === state.selectedExportId ? "is-active" : ""}"
        type="button"
        data-history-export="${record.id}"
      >
        <div class="history-day-entry__top">
          <strong>${escapeHtml(record.title)}</strong>
          <span>${escapeHtml(formatTime(record.createdAt))}</span>
        </div>
        <div class="history-day-entry__meta">
          <span>${escapeHtml(record.userDisplayName)}</span>
          <span>${numberFmt(record.sheetCount)} hoja${record.sheetCount === 1 ? "" : "s"} | ${numberFmt(record.lineCount)} fila${record.lineCount === 1 ? "" : "s"}</span>
        </div>
      </button>
    `).join("");
  }

  function renderDetail() {
    const detail = state.exportCache.get(state.selectedExportId);

    if (!detail) {
      el.detailTitle.textContent = "Selecciona una tabla del historial";
      el.detailCopy.textContent = "Al hacer clic en una fecha se abrira aqui la salida completa.";
      el.detailMeta.innerHTML = "";
      el.sheetTabs.innerHTML = "";
      el.sheetPanel.hidden = true;
      el.sheetEmpty.hidden = false;
      el.sheetEmpty.textContent = "Aun no has abierto una tabla del historial.";
      return;
    }

    const sheet = detail.sheets.find((item) => item.id === state.selectedSheetId) || detail.sheets[0];

    if (!sheet) {
      el.sheetTabs.innerHTML = "";
      el.sheetPanel.hidden = true;
      el.sheetEmpty.hidden = false;
      el.sheetEmpty.textContent = "Esta salida no tiene hojas guardadas.";
      return;
    }

    el.detailTitle.textContent = detail.title;
    el.detailCopy.textContent = `${formatLongDate(detail.movementDate)} | guardada por ${detail.userDisplayName}`;
    el.detailMeta.innerHTML = [
      detail.destinationLabel ? `<span class="history-meta-chip">${escapeHtml(detail.destinationLabel)}</span>` : "",
      detail.fileName ? `<span class="history-meta-chip">${escapeHtml(detail.fileName)}</span>` : "",
      `<span class="history-meta-chip">${numberFmt(detail.lineCount)} fila${detail.lineCount === 1 ? "" : "s"}</span>`,
    ].filter(Boolean).join("");

    el.sheetTabs.innerHTML = detail.sheets.map((item) => `
      <button
        class="history-sheet-tab ${item.id === sheet.id ? "is-active" : ""}"
        type="button"
        data-history-sheet="${item.id}"
      >
        ${escapeHtml(item.sheetName)}
      </button>
    `).join("");

    el.sheetBand.textContent = sheet.title;
    const totalLooseUnits = sheet.lines.reduce((acc, line) => acc + lineLooseUnits(line), 0);
    el.sheetSummary.innerHTML = [
      sheet.originLabel ? `<span>Origen ${escapeHtml(sheet.originLabel)}</span>` : "",
      sheet.destinationLabel ? `<span>Destino ${escapeHtml(sheet.destinationLabel)}</span>` : "",
      `<span>${numberFmt(sheet.lineCount)} fila${sheet.lineCount === 1 ? "" : "s"}</span>`,
      `<span>${numberFmt(sheet.totalPacks)} embalaje${sheet.totalPacks === 1 ? "" : "s"}</span>`,
      `<span>${numberFmt(totalLooseUnits)} unidad${totalLooseUnits === 1 ? "" : "es"} suelta${totalLooseUnits === 1 ? "" : "s"}</span>`,
    ].filter(Boolean).join("");
    el.sheetBody.innerHTML = sheet.lines.map((line) => `
      <tr>
        <td>${escapeHtml(line.code)}</td>
        <td>${escapeHtml(line.product)}</td>
        <td>${numberFmt(line.packs)}</td>
        <td>${numberFmt(lineLooseUnits(line))}</td>
        <td>${numberFmt(line.pcs)}</td>
        <td>${numberFmt(line.total)}</td>
      </tr>
    `).join("");
    el.totalPacks.textContent = numberFmt(sheet.totalPacks);
    el.totalLooseUnits.textContent = numberFmt(totalLooseUnits);
    el.totalUnits.textContent = numberFmt(sheet.totalUnits);
    el.sheetEmpty.hidden = true;
    el.sheetPanel.hidden = false;
  }

  function showPreview(dateKey, anchor) {
    const records = state.recordsByDate.get(dateKey) || [];
    const record = records[0];
    const sheet = record?.sheets?.[0];

    if (!record || !sheet) {
      hidePreview();
      return;
    }

    el.previewTitle.textContent = record.title;
    el.previewMeta.textContent = records.length > 1
      ? `${records.length} tablas en ${formatShortDate(dateKey)}`
      : `${formatShortDate(dateKey)} | ${record.userDisplayName}`;
    el.previewBand.textContent = sheet.title;
    el.previewBody.innerHTML = (sheet.previewRows || []).map((line) => `
      <tr>
        <td>${escapeHtml(line.code)}</td>
        <td>${escapeHtml(line.product)}</td>
        <td>${numberFmt(line.total)}</td>
      </tr>
    `).join("") || `<tr><td colspan="3">Sin filas para vista previa.</td></tr>`;
    el.previewPopover.hidden = false;
    positionPreview(anchor);
  }

  function lineLooseUnits(line) {
    return Math.max(0, Number(line?.total || 0) - Number(line?.packs || 0) * Number(line?.pcs || 0));
  }

  function positionPreview(anchor) {
    const rect = anchor.getBoundingClientRect();
    const previewRect = el.previewPopover.getBoundingClientRect();
    let left = rect.right + 12;
    let top = rect.top;

    if (left + previewRect.width > window.innerWidth - 12) {
      left = rect.left - previewRect.width - 12;
    }

    if (left < 12) {
      left = 12;
    }

    if (top + previewRect.height > window.innerHeight - 12) {
      top = window.innerHeight - previewRect.height - 12;
    }

    if (top < 12) {
      top = 12;
    }

    el.previewPopover.style.left = `${left}px`;
    el.previewPopover.style.top = `${top}px`;
  }

  function hidePreview() {
    el.previewPopover.hidden = true;
  }

  function updateMonthNavigation() {
    el.prevMonth.disabled = Boolean(state.minMonth && state.month <= state.minMonth);
    el.nextMonth.disabled = Boolean(state.maxMonth && state.month >= state.maxMonth);
  }

  function groupRecordsByDate(records) {
    return records.reduce((acc, record) => {
      const key = String(record.movementDate || "");

      if (!acc.has(key)) {
        acc.set(key, []);
      }

      acc.get(key).push(record);
      return acc;
    }, new Map());
  }

  function buildCalendarCells(monthKey) {
    const [year, month] = monthKey.split("-").map(Number);
    const firstDay = new Date(year, month - 1, 1);
    const offset = (firstDay.getDay() + 6) % 7;
    const start = new Date(year, month - 1, 1 - offset);
    const cells = [];

    for (let index = 0; index < 42; index += 1) {
      const current = new Date(start);
      current.setDate(start.getDate() + index);
      cells.push({
        dateKey: formatDateKey(current),
        day: current.getDate(),
        inMonth: current.getMonth() === month - 1,
      });
    }

    return cells;
  }

  function shiftMonth(monthKey, delta) {
    const [year, month] = monthKey.split("-").map(Number);
    const date = new Date(year, month - 1 + delta, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  }

  function todayMonthKey() {
    return todayISO().slice(0, 7);
  }

  function todayISO() {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }

  function formatDateKey(date) {
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  }

  function formatMonthTitle(monthKey) {
    const [year, month] = monthKey.split("-").map(Number);
    return new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" }).format(new Date(year, month - 1, 1));
  }

  function formatLongDate(dateKey) {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "long", year: "numeric" }).format(new Date(year, month - 1, day));
  }

  function formatShortDate(dateKey) {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(year, month - 1, day));
  }

  function shortWeekday(dateKey) {
    const [year, month, day] = dateKey.split("-").map(Number);
    return new Intl.DateTimeFormat("es-CL", { weekday: "short" }).format(new Date(year, month - 1, day));
  }

  function formatTime(value) {
    const raw = String(value || "").trim();
    const timePart = raw.includes(" ") ? raw.split(" ")[1] : "";
    return timePart ? timePart.slice(0, 5) : "--:--";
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
})();
