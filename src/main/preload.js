const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("khai", {
  app: {
    getInfo: () => ipcRenderer.invoke("app:get-info"),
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
