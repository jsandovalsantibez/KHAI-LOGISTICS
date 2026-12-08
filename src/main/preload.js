const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("khai", {
  app: {
    getInfo: () => ipcRenderer.invoke("app:get-info"),
    getCatalog: () => ipcRenderer.invoke("app:get-catalog"),
  },
  window: {
    setMode: (mode) => ipcRenderer.invoke("window:set-mode", mode),
  },
  auth: {
    getSession: () => ipcRenderer.invoke("auth:get-session"),
    login: (credentials) => ipcRenderer.invoke("auth:login", credentials),
    logout: () => ipcRenderer.invoke("auth:logout"),
  },
  dashboard: {
    loadState: () => ipcRenderer.invoke("dashboard:get-state"),
    saveState: (state) => ipcRenderer.invoke("dashboard:save-state", state),
    clearState: () => ipcRenderer.invoke("dashboard:clear-state"),
  },
  admin: {
    listUsers: () => ipcRenderer.invoke("admin:list-users"),
    createUser: (payload) => ipcRenderer.invoke("admin:create-user", payload),
    updateUser: (payload) => ipcRenderer.invoke("admin:update-user", payload),
    resetUserPassword: (payload) => ipcRenderer.invoke("admin:reset-password", payload),
  },
  history: {
    saveExport: (payload) => ipcRenderer.invoke("history:save-export", payload),
    listMonth: (payload) => ipcRenderer.invoke("history:list-month", payload),
    getExport: (payload) => ipcRenderer.invoke("history:get-export", payload),
    getRecord: (payload) => ipcRenderer.invoke("history:get-record", payload),
  },
  orders: {
    getInventory: (payload) => ipcRenderer.invoke("orders:get-inventory", payload),
    saveInventory: (payload) => ipcRenderer.invoke("orders:save-inventory", payload),
    updateThreshold: (payload) => ipcRenderer.invoke("orders:update-threshold", payload),
    createOrder: (payload) => ipcRenderer.invoke("orders:create-order", payload),
    list: (payload) => ipcRenderer.invoke("orders:list", payload),
    get: (payload) => ipcRenderer.invoke("orders:get", payload),
    updateStatus: (payload) => ipcRenderer.invoke("orders:update-status", payload),
  },
  notifications: {
    list: () => ipcRenderer.invoke("notifications:list"),
    markRead: (payload) => ipcRenderer.invoke("notifications:read", payload),
    markAllRead: () => ipcRenderer.invoke("notifications:read-all"),
  },
  files: {
    saveWorkbook: (suggestedName, workbookData) => {
      const normalized = workbookData instanceof Uint8Array ? workbookData : new Uint8Array(workbookData);
      return ipcRenderer.invoke("files:save-workbook", {
        suggestedName,
        buffer: Buffer.from(normalized),
      });
    },
  },
});
