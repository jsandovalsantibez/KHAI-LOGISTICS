const fs = require("fs/promises");
const path = require("path");

const { app, BrowserWindow, dialog, ipcMain, screen, shell } = require("electron");

const {
  bootstrapDatabase,
  clearDashboardState,
  createUser,
  createOrderRequest,
  getAppCatalog,
  getAppInfo,
  getCurrentSession,
  getDashboardState,
  getInventoryOverview,
  getMovementHistoryExport,
  getHistoryRecord,
  getOrderRequest,
  listUsers,
  listMovementHistoryMonth,
  listNotifications,
  listOrders,
  login,
  logout,
  markAllNotificationsRead,
  markNotificationRead,
  resetUserPassword,
  saveInventoryUpload,
  saveMovementExport,
  saveDashboardState,
  updateInventoryThreshold,
  updateOrderStatus,
  updateUser,
} = require("./database");

let mainWindow;

const WINDOW_PRESETS = {
  login: {
    width: 1180,
    height: 760,
    minWidth: 1040,
    minHeight: 680,
  },
  app: {
    width: 1540,
    height: 980,
    minWidth: 1180,
    minHeight: 760,
  },
};

function resolveWindowBounds(mode) {
  const preset = WINDOW_PRESETS[mode] || WINDOW_PRESETS.app;
  const fallbackDisplay = screen.getPrimaryDisplay();
  const targetDisplay = mainWindow
    ? screen.getDisplayMatching(mainWindow.getBounds())
    : fallbackDisplay;
  const workArea = targetDisplay.workArea;
  const width = Math.min(preset.width, workArea.width);
  const height = Math.min(preset.height, workArea.height);

  return {
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 2),
    width,
    height,
  };
}

function applyWindowMode(mode) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return { applied: false };
  }

  const preset = WINDOW_PRESETS[mode] || WINDOW_PRESETS.app;
  const bounds = resolveWindowBounds(mode);

  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  }

  mainWindow.setMinimumSize(preset.minWidth, preset.minHeight);
  mainWindow.setBounds(bounds, true);
  mainWindow.center();

  return { applied: true, mode };
}

function createMainWindow() {
  const windowIcon = path.join(__dirname, "..", "renderer", "assets", "ragnar-logo.png");
  const loginBounds = resolveWindowBounds("login");

  mainWindow = new BrowserWindow({
    x: loginBounds.x,
    y: loginBounds.y,
    width: loginBounds.width,
    height: loginBounds.height,
    minWidth: WINDOW_PRESETS.login.minWidth,
    minHeight: WINDOW_PRESETS.login.minHeight,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#050506",
    icon: windowIcon,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.loadFile(path.join(__dirname, "..", "renderer", "login.html"));
}

function registerIpcHandlers() {
  ipcMain.handle("app:get-info", () => getAppInfo());
  ipcMain.handle("app:get-catalog", () => getAppCatalog());
  ipcMain.handle("window:set-mode", (_, mode) => applyWindowMode(mode));
  ipcMain.handle("auth:get-session", () => getCurrentSession());
  ipcMain.handle("auth:login", (_, credentials) => login(credentials));
  ipcMain.handle("auth:logout", () => logout());
  ipcMain.handle("dashboard:get-state", () => getDashboardState());
  ipcMain.handle("dashboard:save-state", (_, payload) => saveDashboardState(payload));
  ipcMain.handle("dashboard:clear-state", () => clearDashboardState());
  ipcMain.handle("admin:list-users", () => listUsers());
  ipcMain.handle("admin:create-user", (_, payload) => createUser(payload));
  ipcMain.handle("admin:update-user", (_, payload) => updateUser(payload));
  ipcMain.handle("admin:reset-password", (_, payload) => resetUserPassword(payload));
  ipcMain.handle("history:save-export", (_, payload) => saveMovementExport(payload));
  ipcMain.handle("history:list-month", (_, payload) => listMovementHistoryMonth(payload));
  ipcMain.handle("history:get-export", (_, payload) => getMovementHistoryExport(payload));
  ipcMain.handle("history:get-record", (_, payload) => getHistoryRecord(payload));
  ipcMain.handle("orders:get-inventory", (_, payload) => getInventoryOverview(payload));
  ipcMain.handle("orders:save-inventory", (_, payload) => saveInventoryUpload(payload));
  ipcMain.handle("orders:update-threshold", (_, payload) => updateInventoryThreshold(payload));
  ipcMain.handle("orders:create-order", (_, payload) => createOrderRequest(payload));
  ipcMain.handle("orders:list", (_, payload) => listOrders(payload));
  ipcMain.handle("orders:get", (_, payload) => getOrderRequest(payload));
  ipcMain.handle("orders:update-status", (_, payload) => updateOrderStatus(payload));
  ipcMain.handle("notifications:list", () => listNotifications());
  ipcMain.handle("notifications:read", (_, payload) => markNotificationRead(payload));
  ipcMain.handle("notifications:read-all", () => markAllNotificationsRead());
  ipcMain.handle("files:save-workbook", async (_, payload) => {
    const suggestedName = String(payload?.suggestedName || "movimiento.xlsx").trim() || "movimiento.xlsx";
    const buffer = Buffer.isBuffer(payload?.buffer) ? payload.buffer : Buffer.from(payload?.buffer || []);
    const saveResult = await dialog.showSaveDialog(mainWindow, {
      title: "Guardar planilla",
      defaultPath: path.join(app.getPath("documents"), suggestedName),
      filters: [{ name: "Excel", extensions: ["xlsx"] }],
    });

    if (saveResult.canceled || !saveResult.filePath) {
      return { canceled: true };
    }

    await fs.writeFile(saveResult.filePath, buffer);
    return { canceled: false, filePath: saveResult.filePath };
  });
}

app.whenReady().then(() => {
  bootstrapDatabase();
  registerIpcHandlers();
  createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
